# Assurance case

Why Ferd meets its security requirements. The requirements and the threat model are in [SECURITY.md](../SECURITY.md): the admin controls the server and the network in front of it, and Ferd keeps each user's data from everyone else unless that user publishes it. This page adds the trust boundaries, the design principles behind the defences, and how the common kinds of weakness are kept out.

## Trust boundaries

1. **The network and the API.** Every request is untrusted, headers included. Registering, logging in, the published maps and a few read-only endpoints work without an account. Everything else needs a session or a token. `X-Forwarded-For` counts only from a proxy the admin has listed.
2. **One user and another.** A signed-in user is untrusted outside their own data. The API picks the data folder from the session, not from the request, and the admin gets no access to other users' places through the app.
3. **Imported data and the server.** GPX files, zip imports and answers from Overpass are checked and size-limited before anything is saved.
4. **The server and the browser.** Text from users, catalogs and map services is untrusted when the page shows it.
5. **The process and the host.** The container drops to an unprivileged user, and the shipped systemd unit runs Ferd as its own user with write access to its data folder only.
6. **The Android app and the server.** The app talks to the server its user names. A self-signed certificate is accepted only after the user confirms it, and is then pinned for that host.
7. **The hosts and the installer.** CodeFloe, GitHub and the image registries could serve something else than what was released. [Verifying a release](verify.md) says what can be checked: the tags, the Android app and the Docker images are signed.

## Secure design principles

- **Least privilege:** the systemd unit has no capabilities and sees most of the system read-only, the container runs as `ferd`, and an API token can be read-only.
- **Fail-safe defaults:** the server listens on `127.0.0.1` until told otherwise, registration closes after the first user, a map is private until its owner publishes it, and unknown fields in a place are refused.
- **Complete mediation:** each handler that needs an account checks the session or token on every request, and a file path is checked again after it is resolved.
- **Economy of mechanism:** the server is Python's standard library alone, and the page is plain JavaScript with a few vendored libraries and no build step.
- **Open design:** the code and the threat model are public, and nothing depends on them staying secret.
- **Separation of privilege:** a release tag is signed with a key CI does not have, and CI publishes it only when its checks pass.
- **Least common mechanism:** each user's GPX files are in a folder of their own, and each instance is separate, with no shared service behind it.
- **Psychological acceptability:** the safe settings are the defaults, and sessions and tokens can be seen and revoked in Settings.

## Common weaknesses

- **Injection:** values reach SQLite as query parameters, and the one command the server runs is started from a list with no shell and a time limit.
- **Cross-site scripting:** a test fails if the app's code uses `innerHTML` or similar. Source links must be `http` or `https`. A Content Security Policy with Trusted Types is enforced in the Android app and report-only on the web by default; `FERD_CSP_MODE=enforce` turns it on there.
- **Cross-site requests:** the session cookie is `HttpOnly` and `SameSite=Lax`, and tokens are sent in a header that browsers never add by themselves.
- **Path traversal:** usernames, regions and file names are held to a strict character set, and the resolved path must stay inside the user's folder.
- **XML attacks:** a GPX file with a DTD or entity declarations, or nested deeper than 64 elements, is refused.
- **Resource exhaustion:** GPX uploads, zip imports (packed and unpacked) and Overpass answers all have size limits.
- **Password guessing:** ten failed logins from one address within 15 minutes block it for a while, and an unknown username takes as long to refuse as a wrong password.
- **Stolen database:** passwords are hashed with PBKDF2-SHA256 at 600,000 iterations and a salt each, and sessions and tokens are stored only as SHA-256 hashes.
- **Tools:** Semgrep, ShellCheck, Ruff, Biome, a secret scan, a dependency scan and the tests run in CI, and CodeQL on the GitHub copy. [CONTRIBUTING.md](../CONTRIBUTING.md#dependencies-and-scan-findings) says what happens to a finding.

## What is left

SECURITY.md lists [what the app does not protect against](../SECURITY.md#what-the-app-does-not-protect-against). The main ones are an attacker who already controls the server, and a site run without HTTPS.
