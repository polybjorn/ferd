# Contributing

Thanks for considering a contribution. This is a small project; the bar for changes is "fits the existing shape and doesn't break the smoke tests".

## Run it locally

Follow the [Install](docs/python.md#install) section in python.md, with two dev tweaks: bind `127.0.0.1:8090` (loopback only - do not expose the dev server) and skip the seeded admin so you can exercise the register flow. Env-var one-liner if you'd rather not edit `tools/config.json`:

```sh
cp site-config.example.json site-config.json
FERD_DATA_DIR="$PWD" FERD_STATIC_DIR="$PWD" \
FERD_MANIFEST_CMD="$PWD/scripts/gpx-manifest.sh" \
FERD_SECURE_COOKIES=false FERD_BIND=127.0.0.1:8090 \
  python3 tools/api.py
```

To start completely fresh, delete `tools/app.db*` and `users/` (both gitignored).

Edits to `index.html` and `app/` show up on reload.

The browser tests start their own throwaway server with the demo dataset, so they need none of the above. They need Node 20 or newer and one install of Playwright and its browsers:

```sh
npm ci
npx playwright install
npx playwright test
```

They run in Firefox and Chromium at 1280px, Chromium with Pixel emulation and WebKit with iPhone emulation (`playwright.config.js`), with tiles stubbed so nothing leaves the machine. `npx playwright test --project=chromium` runs one. Playwright is pinned to the release the CI image carries, so bump `package.json` and that image together.

With podman or docker, `scripts/e2e-container.sh` runs them in that image instead, with nothing to install and its scratch files in memory. It takes the same arguments, and needs `SITE_AUDIT` or the site-audit clone described below.

They cover the flows a test plan used to check by hand: signing in and out, adding a place and finding it in the list and on the map, editing and deleting it, importing a GPX route and its elevation graph, the map's filter panel and a list's "Clear filters", a settings radio and the theme surviving a reload, picking a place's position on the map from the Add and Edit dialogs, changing the password, revoking one session or all the others, making, using and revoking an API token, naming, recolouring, reordering, hiding and removing categories, an admin's actions on another member, exporting the on-device map and restoring or merging the zip, moving a map from a server to the device and back, Esc closing a modal and handing focus back, and on the phone projects the bottom bar and a modal's phone layout at 320px and 412px. Four more hold the platform targets: `a11y.spec.js` runs axe-core (`@axe-core/playwright`) on the map, Places, Routes, Settings and a place's edit form in every theme and mode, and fails if axe could not judge the contrast on the map or a list, `offline.spec.js` loads the shell with the network off and syncs an offline edit on reconnect, `layout.spec.js` opens every screen and dialog in all five languages on desktop and iPhone and fails on sideways overflow, half-empty boxes, small tap targets, cut-off tabs, overlapping text and a dialog button scrolled out of view, and `budget.spec.js` measures the JS, CSS and HTML of the first load against a cap at its current size, which a PR that grows the load raises in the same change. The layout rules come from site-audit: clone it beside this repo or point `SITE_AUDIT` at its `site-audit.mjs`, or the spec is skipped outside CI. A test that only reads signs in as the demo account; one that writes signs up an empty account of its own (`tests/e2e/helpers.js`), because the projects run at once against one server. The helper refuses a write as the demo account and fails the test that made it, since what one test saves there breaks every later one. Before pushing, run the tests for what you changed; CI runs the rest. How much it runs follows what the result decides (`scripts/e2e-scope.js`): a pull request runs Chromium and iPhone in English and the default theme, a beta tag adds Firefox and Android, and a release commit (one that changes `VERSION`) runs every browser, language and theme before the stable tag exists. A change to the layout or accessibility test, the test helpers or server, Playwright or `vendor/` also runs everything, catalog data runs the catalog tests only, and a commit that passed on its pull request is not run again on `main`. Tag a test `@release` when only a stable release needs its answer. A change to one of these flows updates its test in the same PR.

CI also holds the sign-in page and a published map (`/u/demo`) at 100 on Lighthouse accessibility, best practices and SEO, on phone and desktop. `bash scripts/lighthouse-ci.sh` runs the same check locally against the same throwaway server: it needs `SITE_AUDIT` set to the path of `site-audit.mjs` from [site-audit](https://codefloe.com/polybjorn/site-audit), and prints the audit's other findings without failing on them. Performance has no floor. `site-audit.json` holds the audit's exceptions for ferd: the OpenStreetMap and OpenTopoMap tile hosts the map loads from, and `crawl.private`, since a default instance answers robots.txt with `Disallow: /` and serves no sitemap. The Lighthouse run serves the opt-in robots.txt (`FERD_SEARCH_INDEXING=1`), so the script audits it from a copy without that key.

## Where to look

This page covers the workflow (run, test, submit). The deeper material lives in topic-specific docs:

- [docs/architecture.md](docs/architecture.md) - repo layout, data flow, stack rules, platform targets, and code style.
- [docs/themes.md](docs/themes.md) - "For contributors" half covers the CSS variable contract and how to add a theme.
- [docs/api.md](docs/api.md) - every `/api/*` endpoint, plus smoke sequences for manually verifying auth and write changes.
- [docs/catalog.md](docs/catalog.md) - the site catalog, including how to add a place to the shipped baseline.

## Tests

Tests live in `tests/`. Run from the repo root:

```sh
python3 -m unittest discover -s tests
```

The frontend has its own tests, among them the on-device store and its sync queue in `app/store.js`, run with Node 20 or newer and no install step:

```sh
node --test tests/js/*.test.js
```

CI also type-checks `app/` with TypeScript reading the JSDoc, in full strict mode plus `noFallthroughCasesInSwitch`, `noImplicitOverride`, `noImplicitReturns` and `exactOptionalPropertyTypes` (`tsconfig.json`). Nothing ships compiled; TypeScript is fetched in CI only. Errors are held to `types/tsc-baseline.txt`, which is empty, and CI fails when the list changes either way. A TypeScript bump that adds a flag to `strict` records the errors it raises there in the same commit, and a fix lowers it the same way. To run it locally:

```sh
npx -p typescript@5.9.3 tsc -p . --pretty false > /tmp/tsc.out
python3 scripts/typecheck.py /tmp/tsc.out            # add --update after fixing errors
```

Ruff lints the Python code and Biome the JavaScript, in the versions `.forgejo/workflows/ci.yml` pins. Any finding fails CI:

```sh
ruff check .
npx -p @biomejs/biome biome lint --diagnostic-level=warn --error-on-warnings .
```

Type API responses and shared state with JSDoc `@typedef` where they are defined (`AuthState` in `app/core.js` is the pattern). Globals from the classic scripts and the Android bridge are declared in `types/globals.d.ts`. `tests/test_api_contract.py` holds each JSON response to the typedef the client reads it as, so a new endpoint whose body the client reads adds a row to `ENDPOINTS` in `tests/api_contract.py` (one it ignores goes in `NOT_READ`), and a handler key added or renamed fails until its typedef follows.

Stdlib only, no deps. Two layers: unit tests for pure helpers and file utilities in `tools/ferd_api/`, and integration tests that launch the API in a subprocess and hit endpoints over HTTP. Run before opening a PR. If your change touches the API surface or one of the helpers, add a case.

### Shared UI files

`ui.css` and `ui.js` are copied from another project, and CI fails when they differ from it. [Shared UI files](docs/architecture.md#shared-ui-files) says how to change them. CI compares them, and checks contrast and spacing, with ui-foundation's `tools/app_check.py`. To run that yourself, clone the [ui-foundation](https://codefloe.com/polybjorn/ui-foundation) tag named on the first line of `ui.css` and use the command in `.forgejo/workflows/ci.yml`, with the public address as `--repo`.

### Modal review sheet

`.site-sheet/states.json` lists every modal and the clicks that open it, for `site-sheet`, a tool of the maintainer's that is not public. It shoots each one in light and dark at phone and desktop width with an axe run, and a pull request does not need it. `.site-sheet/serve.py` starts the API on loopback with a demo admin (`demo` / `demo-password-1`) and the places, area, route and catalog update the states open. With the tool, the sheet is:

```sh
python3 .site-sheet/serve.py 8097 &
site-sheet capture "" / /tmp/ferd-sheet --states .site-sheet/states.json --origin http://127.0.0.1:8097
```

A new modal needs a state here; `tests/test_site_sheet.py` fails on a modal title no state waits for.

The browser tests stand in for the old by-hand walk through the app, so a PR's test plan names them rather than repeating it. It keeps a "works on the preview" check only for a visual change, where a passing test does not show that it looks right.

## What must keep working

The tests above start from a fresh database and the current frontend, so they do not show that an upgrade keeps working. A change that touches one of these says in its PR how it kept it:

- **A database from the last release.** `db_migrate` in `tools/ferd_api/db.py` brings an older `app.db` forward on start. A new column or table goes there, never into a manual step for the operator: a minor release is additive ([releasing.md](docs/releasing.md)).
- **An installed Android app from the last release.** The APK bundles its own copy of the frontend and updates when its user gets to it, so the server keeps answering that older frontend: the bearer path, `session_token` on `{"token": true}`, CORS for the app's origin, and every field it reads.
- **An offline edit queued before the update.** A queue the previous frontend wrote still syncs through `POST /api/sync/batch` once the server or the page has updated.
- **Links and files people keep.** Published maps at `/u/<username>/`, signed-in sessions and API tokens (no forced re-login), and the file names in the export zip.

## Review

The maintainer reads the whole diff of every change before it lands on `main`, their own included. With one maintainer, nobody else reviews the maintainer's own changes yet. A change is acceptable when:

- CI is green
- every commit is [signed off](#sign-off)
- new behaviour has a test that fails without it
- it keeps [what must keep working](#what-must-keep-working)
- input from outside is checked before use, and nothing new is reachable without an account unless the change says why
- no password, token or private place is logged or sent anywhere
- it adds no build step, server package or outside service, and any new dependency follows [the rules in architecture.md](docs/architecture.md#why-no-build-step)
- a change users notice has a [changelog entry](#changelog-entries), and the docs say what the code now does
- the reviewer can explain what it does and why

Otherwise the answer says what to fix. [GOVERNANCE.md](GOVERNANCE.md) says who decides and how.

## Sign-off

Every commit is signed off under the [Developer Certificate of Origin](https://developercertificate.org), a `Signed-off-by:` line with the author's name and email that `git commit -s` adds. It says you wrote the change, or have the right to send it, under the project's license. CI refuses a commit without one. To add it to commits you already made, run `git rebase --signoff main`.

## Dependencies and scan findings

These rules hold for every change and release.

**Known vulnerabilities.** CI checks `package-lock.json`, which holds the test tools, against the OSV database on every pull request and release tag, on every push to `main` and once a day. A pull request that adds a vulnerable package fails, and so does a tag while any finding stands. The scan does not see the libraries in `vendor/`, the AndroidX libraries in `android/app/build.gradle.kts` or the Python base image in `Dockerfile`, so the maintainer checks those for advisories before each release.

A finding is first checked for whether Ferd uses the vulnerable code. If it does, a release with the fix comes within 30 days of the vulnerability being published, the most serious first. No release goes out with a known vulnerability in it, unless the vulnerable code cannot be reached in Ferd. The changelog then says so, and an exception in `osv-scanner.toml` has a reason and an expiry date at most 180 days ahead.

**Licenses.** A dependency that ships with Ferd must have a license compatible with GPL-3.0-or-later, and is listed in `vendor/NOTICES.md` when it is vendored. One that turns out not to be compatible is replaced or removed before the next release.

**Code scanning.** A Semgrep finding that a change adds, or any ShellCheck, Ruff or Biome finding, fails CI. The change then does not reach the public hosts and cannot be released. The finding is fixed or, when it is wrong, suppressed on that line with a comment saying why. CodeQL runs on the GitHub copy after a change lands, and a real finding there is fixed before the next release.

## Translating

A language is one file, `app/i18n-<tag>.js`, where `<tag>` is a BCP 47 tag: `pl`, or `pt-BR` when a region reads differently from the bare language. Copy `app/i18n-nb.js` and change two things: the `NAME` line, which is the language's name in itself, and the strings. Keep the English keys and their `{slot}` names. A key you leave out reads English, so a table can be partial and grow, except Norwegian, which must stay complete.

A plural key takes the forms the language needs, each with `.other` and no others: `Intl.PluralRules('pl').resolvedOptions().pluralCategories` lists them (`one`, `few`, `many` and `other` for Polish). Then run `node scripts/gen-languages.js`, which rewrites `app/languages.js` from the table files. Nothing else needs an edit: the language appears in Settings, the typos check skips the table by its name, and the service worker keeps only the table in use. `node --test tests/js/*.test.js` fails on an unknown key, a wrong slot or plural form, or a stale `app/languages.js`.

Swedish, Danish, German, Spanish, French and Brazilian Portuguese are machine translated and have not been checked by someone who reads them. A correction to a single line is as welcome as a full review: edit the text in the language file, such as `app/i18n-de.js`, or open an issue that quotes the text as it stands and how it should read.

The app picks a language by the exact tag first (`pt-BR`), then the bare language (`pt`), going through the browser's list in the order it ranks them.

## Changelog entries

A user-visible change (behaviour, features, install or config changes, security fixes, deprecations, fixes to documented commands or values) adds one file, `changelog.d/<issue>.<category>.md`, for example `changelog.d/498.fixed.md`. The category is one of `added`, `changed`, `deprecated`, `removed`, `fixed` or `security`, and the content is the entry text, stating the impact rather than the file. Do not edit `CHANGELOG.md`: separate files are what keep open pull requests from conflicting. `scripts/changelog-release.py` folds them into a dated section at release.

## Reporting issues

Open an issue on [CodeFloe](https://codefloe.com/polybjorn/ferd/issues), the preferred home, or on GitHub, which is fine too, with: what you did, what happened, what you expected, and the API server log if relevant. If it's a security issue, do not file it publicly: follow [SECURITY.md](SECURITY.md), which goes by email.

## Where issues and pull requests go

CodeFloe is Ferd's home and the preferred place for both; GitHub is fine too. A GitHub issue is answered where it was opened and tracked on the maintainer's own forge. A pull request from either host is applied there with its author kept, reaches both hosts through the sync, and is then closed with a link to the commit. The forge's `main` takes a change only through a pull request that passed CI, the maintainer's own included. Nothing is merged on GitHub or CodeFloe, since a merge there would stop the sync, so expect your pull request to close rather than merge.
