# Documentation

## Install and run

- [Python](python.md) - bare Python 3.11+, no build step. Covers local use, LAN, and service install (systemd, launchd).
- [Docker](docker.md) - tag tracks, `compose.yml`, reverse proxy, updates.
- [Verifying a release](verify.md) - check the signature on a tag, the Android app and the Docker image.
- [PWA](pwa.md) - install on phone, what works offline, cache and update behavior.

## Use and customize

- [Configuration](configure.md) - the two config files (`site-config.json`, `tools/config.json`) and what each setting does.
- [Themes](themes.md) - bundled themes, light/dark/system mode, and how to add your own.
- [Catalog](catalog.md) - the shared list of places users can browse and import; how the shipped baseline merges with admin additions.

## Troubleshooting

- [Troubleshooting](troubleshooting.md) - console messages you can safely ignore, and other things you might notice.

## Develop

- [API](api.md) - reference for every `/api/*` endpoint, for scripts and integrations.
- [Architecture](architecture.md) - one-page tour of the codebase: what the pieces are, where data lives, how requests flow.
- [Assurance case](assurance.md) - trust boundaries, design principles and how common weaknesses are kept out.
- [Releasing](releasing.md) - versioning policy, stable and beta release steps, and the checks a tag must pass before anything ships.
- [Roadmap](roadmap.md) - what is planned through 2027, and what is not.
