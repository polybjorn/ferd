# Architecture

A one-page tour of what the app is made of and how the pieces fit. If you just want to deploy it, see [python.md](python.md) or [docker.md](docker.md); if you want to change it, start here.

## Pieces

Two things glued together at one HTTP origin:

1. **A static SPA frontend.** `index.html` holds the markup and `app/` the stylesheet and vanilla JavaScript, as native ES modules the browser loads directly, with `app/main.js` as the entry. Leaflet and its plugins are vendored under `vendor/` and served from the same origin, so the only external host at runtime is the map tile provider. Everything else (`site-config.json`, places, routes, GPX) comes from the API. Dialogs converted to components use Preact with htm templates, vendored and mapped by an import map in `index.html`, so there is still no build step and no bundler.
2. **The Python API.** `tools/api.py` starts a stdlib-only HTTP server (`http.server` + `sqlite3`), implemented in the `tools/ferd_api/` package, that handles auth, per-user reads and writes, and serves the static files so the app runs from one origin.

The frontend talks to the API via `fetch`; the API stores users, sessions, and per-user publish state in SQLite keeps each user's places, areas, route metadata and preferences there too, and writes GPX files under their own folder on disk.

## Data on disk

Two stores: SQLite (`tools/app.db`) and files on disk. SQLite holds auth and runtime state (users + `published` flag, sessions, audit log capped at 5000 rows, site settings; login rate-limit counters are in-memory) and each user's items: places, areas, route metadata, preferences, category labels, hand-marked countries, and one row per route. GPX files stay under `users/<username>/gpx/`, and site-wide config sits at the data-dir root.

Items live in one table, `store_items(user_id, kind, id, pos, data, rev, updated_at, deleted)`, one row per item. Each user has a revision counter (`store_revs`) that goes up by one for every item written, and the item takes that number as its `rev`. A delete keeps the row as a tombstone (`deleted=1`, no data) so a client that was offline learns about it; tombstones are not purged. `pos` keeps list order. The sync endpoints read this table (see [api.md](api.md#sync)), so a local-first client can ask for everything after a revision. Route rows hold only what the server derives from the GPX files (`routes.json` from `gpx-manifest.sh` is ingested after each regeneration); the metadata rows are laid over them when the manifest is served.

Ferd 1.x kept these items in per-user JSON files, which 2.0 does not read: 1.x data comes over through a zip export and import. The zip export still writes the same JSON file names, built from rows.

See [configure.md](configure.md#data-files) for the full file-by-file table.

## Request flow

- **Owner view (signed in at `/`).** Browser fetches `index.html`, `site-config.json` (static), then `/api/state`, `/api/sync/changes`, `/api/routes`. Edits go through `POST /api/sync/batch` and `/api/gpx`; each write validates the input and commits in one SQLite transaction (GPX writes also take a file lock under the user's folder and write atomically), and the manifest script re-runs for that user when GPX changes.
- **Public view (`/u/<username>/`).** The static handler rewrites the path to `index.html`. The SPA detects the URL prefix and fetches `/api/u/<username>/{places,routes,metadata,gpx/...}` instead. The server returns 404 on any of those unless the named user has `published=1`. No write endpoints are reachable through the public path.
- **Auth.** Cookie-based sessions (`HttpOnly`, `SameSite=Lax`) for browsers, or bearer API tokens (`Authorization: Bearer`) for non-browser clients. Session and token values are stored SHA-256-hashed. PBKDF2-SHA256 password hashing. Per-IP rate limit on login. First user to register becomes admin; further registrations require the admin to flip the site-wide registration toggle. See [SECURITY.md](../SECURITY.md) for the full account model.

## Repository layout

Three groups: directories, repo-meta files, then the rest. Alphabetical (case-insensitive) within each.

```
.github/
  ISSUE_TEMPLATE/          # bug report + feature request forms
  workflows/               # CodeQL on the GitHub copy; the other CI is in .forgejo/workflows/
  pull_request_template.md
android/                   # Android client: WebView wrapper around the frontend
deploy/
  Caddyfile.example        # Caddy server block
  docker-entrypoint.sh     # Docker entrypoint (UID/GID handling)
  ferd-api.plist           # macOS launchd template
  ferd-api.service         # systemd service unit
  ferd-api.socket          # systemd socket unit
  install.sh               # guided installer
  nginx.example.conf       # nginx server block
  uninstall.sh             # guided uninstaller
docs/
  screenshots/             # how to take screenshots with demo data
  README.md                # index of this folder
  api.md                   # /api/* endpoint reference + smoke recipes
  architecture.md          # this file
  assurance.md             # why the security requirements hold
  catalog.md               # site catalog (shipped baseline + local additions)
  configure.md             # config field reference
  docker.md                # running with Docker
  pwa.md                   # PWA install + service-worker maintenance
  python.md                # running with Python
  themes.md                # theme system + how to add one
  troubleshooting.md       # console messages you can safely ignore
  verify.md                # checking a release's signatures
icons/                     # favicon, PWA icons, web app manifest
scripts/
  build-countries.py       # builds vendor/natural-earth/ from Natural Earth
  check-refactor.sh        # jscpd + radon pass, run weekly in CI
  gpx-manifest.sh          # generates routes.json from gpx/<Region>/<Route>.gpx
  vendor-versions.json     # pinned versions, read by Renovate and check-refactor.sh
tests/
  test_api_helpers.py      # unit tests for pure helpers
  test_api_integration.py  # subprocess + HTTP integration tests
  test_shipped_catalog.py  # CI-enforced catalog conventions
  test_ui_css.py           # how ui.css loads and the cascade layer order
tools/
  api.py                   # entry point: python3 tools/api.py --config ...
  ferd_api/                # the stdlib-only API server, split by concern
    config.py              # defaults and config-file/env loading
    db.py                  # SQLite schema, migrations, audit log, site settings
    auth.py                # password hashing, sessions, API tokens, login rate limit
    users.py               # accounts, per-user data dirs, publish flags
    common.py              # exceptions, path-safety and atomic file helpers
    places.py, areas.py    # place and area validation, country codes
    routes.py, gpx.py      # route metadata validation; GPX parsing, moves, GeoJSON
    transfer.py, labels.py # account import; category-label validation
    static.py              # MIME types, content-derived sw.js/app versions
    handler.py             # routing tables and the Handler class
    handlers/              # one mixin per endpoint group, composed into Handler
    server.py              # startup wiring and the listen loop
  config.example.json      # API config template
vendor/                    # vendored third-party libs (see vendor/NOTICES.md)

CHANGELOG.md               # release notes
changelog.d/               # one file per unreleased entry, folded into CHANGELOG.md at release
CODE_OF_CONDUCT.md         # contributor conduct policy
CONTRIBUTING.md            # how to run, test, and submit changes
GOVERNANCE.md              # who decides, roles and access
LICENSE
README.md
SECURITY.md                # account model, setup token, threat notes
VERSION                    # app version (surfaced in /api/state)

app/                       # the frontend: app.css and ES modules, entered at main.js
.dockerignore              # files excluded from image build context
.env.example               # Docker env-var template
catalog.json               # shipped baseline site catalog
compose.yml                # Docker Compose service definition
Dockerfile                 # container image
index.html                 # the page: markup and script tags
site-config.example.json   # branding, feature flags, default view, API base
sw.js                      # PWA service worker (cache shell, tiles, GPX)
theme-init.js              # puts the saved theme on before first paint
ui.css                     # shared form and modal building blocks, copied from ui-foundation (see Shared UI files)
ui.js                      # the menu block's behaviour, copied from the same ui-foundation tag
webview-check.js           # shows the update notice on browsers too old to start the app
webview-notice.css         # styles that notice, unlayered so those browsers apply it
```

## Why no build step

Two-person threshold: the project is small enough that a build step would cost more than it buys. As long as that holds, the rule is:

- Plain JS for the frontend, with Preact and htm for views (see below). The map stays plain Leaflet.
- Stdlib only for the API. No `pip install` to run the server.
- No dependency for something that fits in fifty lines.
- The browser tests (`package.json`, `playwright.config.js`, `tests/e2e/`) are a dev-only dependency. Playwright drives the app as it is served; nothing it installs ships, and the Docker image leaves it out.

If you're proposing a change that breaks one of these, lead the PR with the why.

## Views

Settings and the dialogs it opens (catalog, categories, regions, logs), the place, area and route edit forms and the Add dialog run on Preact components written as htm tagged templates, which the browser loads as plain ES modules. The pilot weighed this against Vite with TypeScript and Svelte or Preact; the no-build option covered everything these screens needed, so the toolchain stays out.

- Text is escaped by default, so a component has no `escapeHtml` and no `innerHTML`.
- Each checkbox, radio and text field keeps its own state, because Preact compares `checked` and `value` with the live element on every render. A save that fails puts the control back through that state.
- `openViewModal(view, opts)` in `app/view.js` renders a component into a dialog and unmounts it on close. The view renders its own `.ui-dialog-head` and `.ui-dialog-body`. `app/view.js` also holds the shared pieces: field, toggle, radio pills, error box, copy button and `useFetch`.
- Selects stay uncontrolled (`selected` on the initial option), since `enhanceSelectsIn` drives the native element.
- The import map sits above the module preloads in `index.html`, because Firefox ignores one that comes after a preload has started.
- The modules live in `app/settings/`, `app/places/`, `app/areas/`, `app/routes/` and `app/add/`. The shared form controls (star rating, select-or-new, collapsible, country input, file pick) are in `app/form-fields.js`. A form keeps its values in state and reads the store's signals, and its payload rules sit in a `*-payload.js` beside it, pure so `tests/js/form-payloads.test.js` runs them without a DOM. Writes go through `dataLayer`. The dialogs and forms take their user-visible text from `t(key, vars)` in `app/i18n.js`, one flat table per language with `{name}` slots, keys grouped by view and `.one`/`.other` variants picked by a numeric `count`. English holds every key, and a key another language's table lacks falls back to it. `tx` returns the pieces instead of a string, for text that wraps a slot in an element. `tests/js/i18n.test.js` fails on a key a view asks for that the table lacks, and on a key nothing uses. The list pages (Places, Routes, Areas, History, You) and the list controls do too. So do the map popups, the banners and the imperative map code. `tests/js/hardcoded-strings.test.js` counts what English is left per module, in three ratchets that each hold a count to a ceiling that only goes down: text in html`...` templates (text nodes starting with a capital, literal `title`, `aria-label`, `placeholder` and `alt`), English string literals written to `textContent`, `title`, `placeholder` or `ariaLabel` or through `setAttribute`, and `innerHTML` writes. What remains sits in the modules still built from strings (sign-in, the catalog-update modal and the home map's panels).
- The place, area and route popups are components too (`PlacePopup`, `AreaPopup` and `RoutePopup` in `app/map/popups.js`). Leaflet takes a popup's content as an element, so `popupElement` renders the view into a fresh div and hands that over. These three come from `cardElement`, which measures the card before it paints and puts what does not fit behind More. On a phone the card docks at the bottom of the map in a pane of its own (`L.Popup.include` in `app/map/map-layers.js`), unless the device's `place-cards` setting is `pin`. The rest of the map code stays plain strings and DOM, since Leaflet takes those directly.

The Places and Routes pages (`app/places/places-page.js`, `app/routes/routes-page.js`, with the shared controls in `app/list-controls.js`) are components too. They read the store's signals (`places`, `routes`, `labels`, `catalogCache`, `auth`), so a write, a pull or a catalogue refresh redraws the list, counts, group headers and filter options with no hand-placed re-render. `mountPage` in `app/view.js` mounts a page into `#app` and the router's `unmountPage` tears it down. The filter objects stay on `state` so a page remembers them. The router loads these pages, History and You through `import()` the first time each opens (about 60 KB off the first load), so their modules stay out of `index.html`'s `modulepreload` lines but stay in `sw.js`'s `SHELL_ASSETS`, which keeps them available offline. Nothing the map or `main.js` needs may import from them. The place, area and route Edit dialogs and the map's right-click menu load the same way, through the openers in `app/lazy-open.js` (about 48 KB), which drop a second call while the first import is in flight. `app/map/pick-coords.js` stays eager because it also registers the map's keyboard shortcuts. Their rules load with them too: `app/lists.css` with the list pages and `app/dialogs.css` with every lazy page, dialog and the route page, through `withStyles` in `app/lazy-open.js`, which waits for module and sheet together so a view never renders unstyled. Each sheet is one `@layer app { }` block, so it keeps its place in the order `app.css` declares. A rule moves out of `app.css` only when no module on the first load uses its selectors, and only when no later rule it used to lose to stays behind. A card's route picture (`app/routes/route-picture.js`) is an SVG line over a few OpenTopoMap tiles, placed in percent so a view switch only resizes it. The tiles load once the card has stayed near the screen for a moment, and always come from OpenTopoMap, whose terms allow it where OpenStreetMap's would count it as prefetching. The `route-pictures` setting picks the color map, a muted one, or the line alone, which requests no tiles. On a list select that holds a value the data no longer offers, `withCurrent` keeps it as an option.

The map itself waits for the sign-in check. `app/map/load.js` adds Leaflet and its plugins as script tags and imports `app/map/index.js` and the router once a viewer is signed in or opens a published map, with a `modulepreload` for each module it reaches so they arrive together rather than one level at a time (`MAP_MODULES`, held to the import graph by `tests/test_ui_css.py`). So the sign-in page fetches none of it, and nothing on the first load may import a map module or the router statically. Code with something to tell a map that may not be up yet, such as `applyTheme` refreshing the category colours, calls it through `loadedMap()`, which is null until then.

The route detail module and the elevation plugin load on the first route page (`import()` and a script tag added from `app/map/index.js`), so the first load leaves them out; both stay precached and the stylesheet goes through `app/map/elevation.css` to keep its place in the vendor layer. The page's own rules come with them in `app/map/route-detail.css`. The route detail keeps the map, the GPX parse and the elevation graphs imperative, built once per route. Its markup is Preact, rendered once around them: the page layout, the loading and not-found states, the elevation titles and segment list (`MultiElevation`, rendered as a same-height shell and again once the GPX parses), the stats strips and the expand-map icons. The canvas and click handlers then mutate that markup in place, so none of it reads the store. Only the meta panel and crumb (`RouteMeta` in `app/map/route-detail.js`) and the Edit button on the map follow the `routes` signal. If the route disappears it hands back to the router, unless it is mid-move (`routeIsMoving`), when the edit form redirects to the new key. On the home map, `state._syncRoutesOnMap` restyles a loaded line in place on a metadata-only change and reloads it only when its file or region changed.

History is a page component as well (`HistoryPage` in `app/history.js`, mounted through `mountPage`). It reads the `places` and `routes` signals, so a write, local or pulled, redraws it like the other pages.

## Shared UI files

`ui.css` and `ui.js` are copies from [ui-foundation](https://codefloe.com/polybjorn/ui-foundation), a small MIT-licensed library of menus, dialogs and form controls that Ferd shares with other projects. Its [docs/blocks.md](https://codefloe.com/polybjorn/ui-foundation/src/branch/main/docs/blocks.md) describes every block.

- **`ui.css`** is cut to the blocks Ferd uses. Its first line records the version and those blocks. To use another block, run `tools/cut.py` from the same ui-foundation tag with the new name added.
- **`ui.js`** is the whole file from the same tag. It opens and closes menus, moves focus and handles the arrow keys from the markup alone, so a menu such as the account menu needs no script of its own.
- **Changing them:** Ferd's CI compares both files with the tag, so a change goes into ui-foundation first and is copied from its next tag. If you find a problem in one, open a Ferd issue and it is passed on. App-specific styling belongs in `app/app.css`.
- **In a fork,** edit them directly if you like: the license allows it, and nothing at runtime depends on ui-foundation.

## Platform targets

Minimums for any change to the frontend. Don't drop below them without a real reason.

- **Browsers:** Baseline Widely Available (caniuse.com / web-platform-dx), with Chrome 99 as the WebView floor and Safari 16.4 as the iPhone one, since the app loads through an import map. The map layout already needs Chrome 105 for `:has()`. Below either, the page shows an update-your-browser notice instead of the app: without cascade layers a browser drops every layered rule, and without import maps the app never starts.
- **Viewport:** desktop first (>=1024 px). Mobile portrait works down to 320 px. Installable as a PWA (own home-screen icon, standalone window), no native wrapper.
- **CSS:** baseline only. In: `:has()`, `:is()`, `:where()`, grid, flex, custom properties, logical properties, `aspect-ratio`, `prefers-*`, cascade layers, container queries, `color-mix()`. Wait for baseline: subgrid, anchor positioning.
- **CSS layers:** `app/app.css` declares `@layer ui-tokens, reset, vendor, app, ui;`. The element resets sit in `reset`, below vendor CSS so they leave Leaflet's margins and link colours alone. Vendor CSS is imported into `vendor`, the app's own rules sit in `app`, and the building blocks in `ui.css` (field, toggle row, choice list, section, hint) sit in `ui`, so a general rule cannot beat a component. Keep new rules in a layer: unlayered CSS and `style=` attributes beat every layer. `ui.css` documents its markup contract at the top. Where it comes from is under [Shared UI files](#shared-ui-files).
- **Scales:** sizes come from the `ui.css` tokens: `--ui-text-*`, `--ui-space-*`, `--ui-radius-*`, `--ui-duration-*` and `--ui-z-*`. Text never goes below 0.75rem, which `tests/test_ui_css.py` holds. A literal is for what the scale can't say, such as a hairline offset or px paired with a fixed box, and the audit step in CI holds how many there are per group, a limit that only goes down.
- **One-off styling:** don't add any. Inline `style=` attributes, `!important` and hard-coded colours outside the theme blocks only go down: `tests/test_one_off_styles.py` holds each count in `index.html` and fails when one rises, and also when one falls until its ceiling there is lowered to match. Reach for a `ui.css` block, a class in `@layer app` or a theme token instead.
- **Accessibility:** required. Semantic HTML, labels on every input, Esc closes modals, `prefers-reduced-motion` is respected, WCAG AA contrast on every theme. Coloured text (`--text`, `--muted`, `--accent`, `--danger`, `--green`) reaches 4.5:1 on `--bg`, `--surface` and `--surface2`, and so does text on an accent fill. A control's edge reaches 3:1 against those surfaces through `--control-border` or its fill; `--border` is for panels and dividers. Route status dots and lines (`--status-planned`, `--status-completed`) reach 3:1 and never colour text. Place status is filled or hollow in `--text`, since colour on a place means its category. A category's colour sits in a dot beside its name, and the name itself uses `--muted`. Text on a tint of its own colour uses `--text`. Every target is at least 24px each way, and every focusable element shows a 2px `:focus-visible` ring, drawn inside fields, buttons and the map because panels clip what sticks out. `tests/test_ui_css.py` holds these in every theme.
- **Network:** edits work offline. They apply on-device immediately and sync to the server on reconnect; server-only actions (publishing, sessions, account management) still need network and fail loudly. Reads are offline-capable through a hand-rolled service worker (`sw.js`) that precaches the app shell and vendored deps, runs `stale-while-revalidate` on JSON data, and cache-firsts map tiles with an LRU cap. See [pwa.md](pwa.md).
- **Performance:** soft target under 1s first paint on a 5-year-old laptop, and a first load of JS+CSS+HTML (tiles and GPX excluded) kept as small as the no-build design allows. Views opened on demand load through `import()`, and `tests/e2e/budget.spec.js` caps the first load at its current size, so growth is a decision a PR states.
- **i18n:** Settings > General > Language picks the UI language, kept in the synced `lang` pref and defaulting to the browser's language list, else English. English is the table in `app/i18n.js`. Any other language is one file, `app/i18n-<tag>.js`, that exports its own `NAME` and `TABLE`; `scripts/gen-languages.js` writes the registry `app/languages.js` from those files, and a test fails when it is stale. A table may lack keys, which read English, but may not have unknown keys, wrong slots or wrong plural forms; Norwegian stays complete. The tables are not in the service worker's precache: it fetches the one in use and keeps it in the unversioned `ferd-lang` cache, so it still reads offline after an app update, and dropping the others when another is loaded. The default is the first of `navigator.languages` that a table fits, by the exact tag and then the primary language. The active language is also the locale for number grouping (`grpNum` in `app/core.js`) and for sorting names (`nameCollator` in `app/places-list.js`), and `<html lang>` follows it. Picking one redraws the Settings dialog, the chrome and the page behind it without a reload. Data round-trips arbitrary Unicode.
- **Privacy:** no third-party at runtime except map tile providers, which the route pictures in the lists also use unless set to Line only, and the boundary search in Add > Area, which calls OpenStreetMap's Nominatim only when you press Search. No analytics, no third-party fonts, no other external APIs from the page.

## Code style

- 2-space indentation in new files, JavaScript and Python alike. Some scripts and tests use 4 spaces; keep what the file has.
- Python follows [PEP 8](https://peps.python.org/pep-0008/) apart from the indentation and line length, and passes [Ruff](https://docs.astral.sh/ruff/)'s default rules. `ruff.toml` lists the exceptions and why.
- JavaScript passes [Biome](https://biomejs.dev/linter/)'s recommended rules, apart from those `biome.json` turns off. Neither tool formats the code.
- Comments only where the why is non-obvious. Don't document what the next line literally does.
- Match the existing nesting and naming. The frontend uses lowercase camelCase functions; the API uses `_h_` prefixed handler methods and snake_case helpers.
