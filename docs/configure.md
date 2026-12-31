# Configuration

Two config files. Both are gitignored; copy the `.example` versions to start.

- `site-config.json`: read by the browser. Brand, default map view, API base path, map overlays.
- `tools/config.json`: read by the API server. Listen address, paths, password/cookie/body-size policy, optional pre-seeded admin credentials.

Every key in `tools/config.json` can also be set via an `FERD_<UPPER>` environment variable. Env wins over the file.

## `site-config.json`

| Field | Default | Notes |
|---|---|---|
| `brand` | `"Ferd"` | Page title and the brand text in the nav. Any other name hides the Ferd logo on the sign-in page. |
| `features` | `{ "places": true, "routes": true }` | Hard switch. Turning a feature off hides its tab, skips its data fetch, and drops its layer/panel from the unified map. With only `routes` on, the unified map opens at `default_view_routes`. Signed-in users can additionally hide an available feature per-browser from Settings (data is still fetched in that case). |
| `default_view` | `{ "center": [20, 0], "zoom": 2 }` | Map center and zoom for the unified view when there is nothing on the map yet. The default shows the world. |
| `default_view_routes` | `{ "center": [20, 0], "zoom": 2 }` | Initial center/zoom used by the route detail view before the GPX bounds are known. |
| `api_base` | `"/api"` | Path prefix the frontend calls. The server itself always answers on `/api/*`, so change this only when a reverse proxy rewrites the prefix back. |
| `overlays` | `[]` | Map layers drawn over the base map, such as topo, hillshade or protected areas. See [Overlays](#overlays). |

### Overlays

Each entry in `overlays` adds an opacity slider to the map's layer picker, where 0 is off. Every slider starts at 0 on each page load, because turning an overlay on sends tile requests to its host.

```json
"overlays": [
  {
    "name": "Topo (Kartverket)",
    "url": "https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png",
    "attribution": "&copy; Kartverket"
  },
  {
    "name": "Grey topo (Kartverket)",
    "url": "https://cache.kartverket.no/v1/wmts/1.0.0/topograatone/default/webmercator/{z}/{y}/{x}.png",
    "attribution": "&copy; Kartverket"
  },
  {
    "name": "Hillshade",
    "type": "wms",
    "url": "https://wms.geonorge.no/skwms1/wms.terrengmodell",
    "layers": "relieff",
    "attribution": "&copy; Kartverket"
  },
  {
    "name": "CyclOSM",
    "url": "https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
    "max_zoom": 20,
    "attribution": "<a href=\"https://www.cyclosm.org\">CyclOSM</a> &middot; &copy; <a href=\"https://osm.org/copyright\">OpenStreetMap</a> contributors"
  },
  {
    "name": "Sentinel-2 (EOX)",
    "url": "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg",
    "attribution": "<a href=\"https://cloudless.eox.at\">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)"
  },
  {
    "name": "Hiking routes",
    "url": "https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png",
    "max_zoom": 18,
    "attribution": "<a href=\"https://waymarkedtrails.org\">Waymarked Trails</a> (<a href=\"https://creativecommons.org/licenses/by-sa/3.0/de/deed.en\">CC-BY-SA</a>)"
  },
  {
    "name": "Cycling routes",
    "url": "https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png",
    "max_zoom": 18,
    "attribution": "<a href=\"https://waymarkedtrails.org\">Waymarked Trails</a> (<a href=\"https://creativecommons.org/licenses/by-sa/3.0/de/deed.en\">CC-BY-SA</a>)"
  },
  {
    "name": "Sea chart (Kartverket)",
    "url": "https://cache.kartverket.no/v1/wmts/1.0.0/sjokartraster/default/webmercator/{z}/{y}/{x}.png",
    "attribution": "&copy; Kartverket"
  },
  {
    "name": "Seamarks",
    "url": "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
    "max_zoom": 18,
    "attribution": "<a href=\"https://www.openseamap.org\">OpenSeaMap</a> (<a href=\"https://creativecommons.org/licenses/by-sa/2.0/\">CC-BY-SA</a>)"
  },
  {
    "name": "Protected areas",
    "type": "wms",
    "url": "https://kart.miljodirektoratet.no/arcgis/services/vern/MapServer/WMSServer",
    "layers": "naturvern_omrade",
    "attribution": "&copy; Milj&oslash;direktoratet (<a href=\"https://data.norge.no/nlod/en\">NLOD</a>)"
  }
]
```

Both Kartverket layers cover Norway only. From zoom 12 to 20 they hold Geovekst data, which needs Kartverket's permission to copy, so these examples leave `offline` off.

CyclOSM is hosted by OSM France, whose [usage conditions](https://www.openstreetmap.fr/usage/) cover public, non-profit sites with moderate traffic. Check that your install fits them before adding it, and leave `offline` off: [cyclosm.org](https://www.cyclosm.org/) allows caching its tiles for a few hours at most.

EOX's Sentinel-2 cloudless mosaic is free for non-commercial use; commercial use needs a licence from [EOX](https://cloudless.eox.at). Leave `offline` off for it too, since its terms do not cover caching tiles.

Waymarked Trails draws hiking and cycling routes worldwide on a transparent layer. Its [usage policy](https://hiking.waymarkedtrails.org/#help?page=legal) covers open-source, non-commercial sites with moderate traffic, which rules out a site earning from ads or affiliate links, so check that your install fits. Ferd's source is open, but the income and traffic conditions are yours to answer for. Leave `offline` off.

Kartverket's sea chart covers Norway only, on the same terms as its topo layers above. OpenSeaMap's seamarks are worldwide, CC BY-SA 2.0 with data under ODbL, and its terms don't mention caching tiles, so leave `offline` off for both.

Miljødirektoratet's protected areas cover Norway only, under the [NLOD](https://data.norge.no/nlod/en) licence.

The Waymarked Trails and OpenSeaMap credits leave out OpenStreetMap because every base map already names it.

| Field | Default | Notes |
|---|---|---|
| `name` | required | Label in the layer picker. Must be unique. |
| `url` | required | `http(s)` tile URL. For `xyz`, a template with `{z}`, `{x}`, `{y}` and optionally `{s}`. For `wms`, the service endpoint without a query string. |
| `type` | `"xyz"` | `"xyz"` or `"wms"`. |
| `attribution` | `""` | Credit shown in the map corner while the overlay is on, and always in About. HTML is allowed. |
| `max_zoom` | none | Highest zoom the host serves. |
| `subdomains` | `"abc"` | `xyz` only: the letters `{s}` expands to. |
| `layers` | required for `wms` | Comma-separated WMS layer names. |
| `format`, `styles`, `version`, `transparent` | `"image/png"`, `""`, `"1.1.1"`, `true` | `wms` only: passed through to the WMS request. |
| `offline` | `false` | `true` keeps this host's tiles in the service worker's tile cache for offline use. Set it only when the provider's terms allow keeping tiles. Caching is per host, so one entry with `offline: true` covers every overlay on that host. |

An entry with no name, a repeated name, a non-http URL, an unknown type, or a WMS entry without `layers` is skipped. The picker shows only when "Tile layer picker" is on in Settings.

The service worker reads the same list and keeps tiles offline only from hosts of entries with `offline: true`. Tiles from the others go through the browser's normal HTTP cache, which follows the host's cache headers, and do not show offline. The app's own [Content-Security-Policy](#content-security-policy) already allows images from any `https:` host, so overlays need no change there. A stricter policy set with `FERD_CSP` has to list each overlay host in `img-src`.

## `tools/config.json`

| Field | Env | Default | Notes |
|---|---|---|---|
| `bind` | `FERD_BIND` | `"127.0.0.1:8091"` | Host and port to listen on. Loopback by default; expose externally only through a reverse proxy. |
| `db_path` | `FERD_DB_PATH` | `"tools/app.db"` | SQLite file for users, sessions and every user's places, areas, route metadata and preferences. Created mode 0600. Back it up with SQLite's `.backup`, not a plain copy (see [python.md](python.md#backups)). |
| `data_dir` | `FERD_DATA_DIR` | `"."` | Where `users/<username>/` per-user folders are rooted and where `site-config.json` lives. |
| `manifest_cmd` | `FERD_MANIFEST_CMD` | `null` | Command to run after a successful GPX upload to regenerate that user's `routes.json`. Invoked with `shell=False`, 60s timeout, `cwd=users/<username>/`, with the user's folder passed as `$1`. Relative paths are resolved against `data_dir`. |
| `secure_cookies` | `FERD_SECURE_COOKIES` | `true` | Sets the `Secure` flag on the session cookie. Disable only for plain-HTTP local dev. |
| `max_body_bytes` | `FERD_MAX_BODY_BYTES` | `1048576` | Cap on JSON request bodies. GPX uploads have a separate hard cap of 10 MiB. |
| `static_dir` | `FERD_STATIC_DIR` | `null` | If set, the API also serves static files from this directory for any non-`/api/*` GET. Behind a proxy, let the proxy serve the other files, but send `/`, `/u/`, `index.html`, `sw.js`, `robots.txt` and `sitemap.xml` through the API so the page carries the [Content-Security-Policy](#content-security-policy) and its [link-preview tags](#search-engines-and-link-previews). |
| `idle_exit_seconds` | `FERD_IDLE_EXIT_SECONDS` | `0` | If > 0, the process exits after this many seconds with no requests. Pair with systemd socket activation for zero-idle RAM. |
| `require_setup_token` | `FERD_REQUIRE_SETUP_TOKEN` | `false` | If true and no users exist, generate a one-time token printed to stderr; the first registration must supply it. A user table that empties while the API runs gets a fresh token at the next registration attempt. See [SECURITY](../SECURITY.md). |
| `cors_origins` | `FERD_CORS_ORIGINS` | `"*"` | Allowed origins for cross-origin clients (native/WebView shells that bundle the frontend and point at this server). `"*"` allows any origin; set to a JSON list of exact origins (`["https://app.example.com"]`) to restrict, or `[]` to disable CORS. The env var sets a single origin or `"*"`; use the file for a list. Cross-origin requests authenticate with bearer tokens and no cookies, so credentials are never allowed and `"*"` exposes nothing an unauthenticated HTTP client couldn't already reach. |
| `trusted_proxies` | `FERD_TRUSTED_PROXIES` | `[]` | Reverse-proxy addresses whose forwarded headers are trusted for the client IP: the last `X-Forwarded-For` entry, or `X-Real-IP` when there is none. The proxy must append the client's address to `X-Forwarded-For` or overwrite it, as the nginx and Caddy examples do; one that passes the header through unchanged lets clients spoof their IP. Behind a proxy the socket peer is always the proxy, so without this every client shares one login rate-limit bucket and session/audit records show the proxy's address. Set to `["127.0.0.1"]` when nginx or Caddy proxies from the same host. Leave empty when clients connect directly - a trusted header from an untrusted peer would let clients spoof their IP. The env var takes a comma-separated list. |
| `search_indexing` | `FERD_SEARCH_INDEXING` | `false` | Lets search engines index published maps. Off, `/robots.txt` answers `Disallow: /` and there is no sitemap. On, `/robots.txt` allows `/` and `/u/` and names `/sitemap.xml`, which lists the front page and every published map. See [Search engines and link previews](#search-engines-and-link-previews). |
| `overpass_url` | `FERD_OVERPASS_URL` | `"https://overpass-api.de/api/interpreter"` | The Overpass API the server fetches a route or area catalog entry's OpenStreetMap relation from when a user imports it. Only the server contacts it, one import at a time. Empty turns route and area import off, and Browse routes and Browse areas then list the entries without an import action. See [catalog.md](catalog.md#route-catalog). |
| `public_url` | `FERD_PUBLIC_URL` | `null` | The address the site is published at, such as `"https://ferd.example.com"`. Set, the canonical link, `og:url`, `og:image`, `/robots.txt` and `/sitemap.xml` use it instead of the request's `Host` header. It must be an `http` or `https` origin with no path; anything else stops the API at startup. See [Search engines and link previews](#search-engines-and-link-previews). |
| `initial_user` | `FERD_INITIAL_USER` | `null` | If set with `initial_password`, the admin account is created on first start. Both fields are ignored on later starts once any user exists. |
| `initial_password` | `FERD_INITIAL_PASSWORD` | `null` | See `initial_user`. Must be at least 12 characters. |

## Content-Security-Policy

The API sends a Content-Security-Policy on `index.html` (and the `/u/<username>/` pages that serve it) and on `sw.js`, plus `X-Content-Type-Options: nosniff` on every static file. Two environment variables control it; they have no `tools/config.json` key.

- `FERD_CSP_MODE`: `report-only` (the default) sends it as `Content-Security-Policy-Report-Only`, so the browser reports what the policy would block and blocks nothing. `enforce` sends `Content-Security-Policy`.
- `FERD_CSP`: replaces the policy, for example to allow only your own tile hosts. Write `{importmap}` where `script-src` needs the hash of the import map inline in `index.html`; the server fills it in. The default is `DEFAULT_POLICY` in [`tools/ferd_api/csp.py`](../tools/ferd_api/csp.py).

A second header asks for Trusted Types: `require-trusted-types-for 'script'; trusted-types ferd default`. It goes under the same name as the first, so `FERD_CSP_MODE` enforces or reports both. Under `enforce`, a browser that supports Trusted Types refuses every markup string or script URL that reaches the page without going through the app's `ferd` policy; under `report-only` it reports them and blocks nothing. The `default` policy passes only the markup Leaflet and the map plugins under `/vendor/` write themselves, so any report is a bug. `FERD_CSP` does not change this header.

Unless the policy names its own `report-uri` or `report-to`, the browser posts violations to `POST /api/csp-report`, and the API logs one `csp-violation` line per report to stderr (the journal under systemd). Nothing is stored.

A reverse proxy that serves `index.html` and `sw.js` from disk drops the header. Proxy those two paths to the API, as the examples in `deploy/` say, and do not set a second Content-Security-Policy in the proxy: a browser applies both, so the stricter of the two wins in every directive.

## Error reporting

The API can send its unhandled exceptions to Sentry or a Sentry-compatible service such as GlitchTip. It is optional and off by default: install the `sentry-sdk` package into the Python that runs `tools/api.py` and set `SENTRY_DSN` to the project's DSN. Without the package the API runs as before, and with the package but no `SENTRY_DSN` it sends nothing. The SDK reads its other `SENTRY_*` variables itself, such as `SENTRY_ENVIRONMENT`; there is no `tools/config.json` key.

Each report carries the traceback, the release (`ferd@<VERSION>`) and the host's Python and module versions. It never carries local variables, a request body, cookies, a query string, a user, or the `Cookie`, `Authorization`, `X-Forwarded-For` and `X-Real-IP` headers. The traceback still goes to stderr as well. A client that disconnects mid-request is not reported; it leaves one line on stderr.

## Search engines and link previews

A shared link to any page gets a preview: the API writes a canonical link, `og:url` and `og:image` into `index.html` as it serves it, built from the origin the request reached. A published map's canonical URL is `/u/<username>/`; every other page's is `/`. The scheme is `X-Forwarded-Proto` when one of `trusted_proxies` sends it, and otherwise `https` unless `secure_cookies` is off. A request whose `Host` is not a plain hostname or address gets no tags.

`Host` comes from the client, so a request naming another host gets tags pointing at it. That response goes back only to its sender, unless a shared cache in front, such as a CDN, keys pages without `Host` and hands it to others. Set `public_url` to the site's address and every tag, `/robots.txt` and `/sitemap.xml` use it whatever `Host` a request sends. Either way, have the proxy answer only the configured `server_name`; the examples in `deploy/` say how.

Indexing is separate and off by default, so no instance turns up in a search engine unless its operator asks for it with `search_indexing`. Behind a proxy, send `/`, `/u/`, `/robots.txt` and `/sitemap.xml` to the API along with `index.html` and `sw.js`, as the examples in `deploy/` do; a proxy that serves the page from disk drops the tags.

## Data files

These are not config but the API and frontend assume they exist at these paths. Per-user content lives under `data_dir/users/<username>/`; site-wide config lives at the `data_dir` root.

| Path (relative to `data_dir`) | Used by | Notes |
|---|---|---|
| `users/<u>/places.json`, `areas.json`, `metadata.json`, `prefs.json`, `category-labels.json` | Not read | Left by Ferd 1.x. Places, areas, route metadata, preferences and category labels live in `app.db`; 1.x data comes over by exporting a zip from 1.x and importing it. |
| `users/<u>/gpx/<Region>/<Route>.gpx` | API read+write (`/api/gpx/...`, `/api/u/<u>/gpx/...`) | Per-region directory of GPX files. `<Route>.planned.gpx` siblings are rendered as dashed overlays. Region is optional: a GPX at `users/<u>/gpx/<Route>.gpx` (no region subdir) is served at `/api/gpx/<Route>.gpx` and listed under the "No region" group. |
| `users/<u>/routes.json` | Written by `gpx-manifest.sh`, read back by the API | Generated after each GPX upload/delete and copied into `app.db`. Never edit by hand. |
| Route metadata (`/api/metadata`, in `app.db`) | API read; written through `/api/sync/batch` | Per-route overrides keyed by `Region/Route name` (or just `Route name` for no-region routes). Each entry may include `source` (URL), `date_completed` (YYYY-MM-DD), `rating` (1-5), `notes`, `tags` (array), `difficulty` (easy / moderate / hard / expert), `local_name` (native form of the route name). Edited from the route Edit modal in the UI. |
| Preferences (`/api/me/prefs`, in `app.db`) | API | Per-user UI preferences that should follow the account across browsers. |
| Category labels (`/api/me/category-labels`, `/api/u/<u>/category-labels`, in `app.db`) | API | Per-user category map, `{slug: {label, color?, order?}}`: display label, palette index, and position in Manage categories. Edited from Settings -> Lists -> Categories. |
| `catalog.local.json` | API (`/api/catalog`, `/api/admin/catalog/*`) | This instance's own catalog additions, merged with the shipped `catalog.json` at read time. Admin-managed from Manage catalog; see [catalog.md](catalog.md). |
| `catalog-routes.local.json`, `catalog-areas.local.json` | API (`/api/catalog/routes`, `/api/catalog/areas` and their imports) | This instance's own routes and areas for the catalog, merged with the shipped files at read time. Written by hand; see [catalog.md](catalog.md#local-additions). |
| `site-config.json` | Browser (fetched at boot) | Site-wide config: brand, feature flags, default view. |

For the place object and route metadata schemas (what fields are valid in a place and in route metadata), see [api.md > Common shapes](api.md#common-shapes).

## Per-user publish

Each user has a `published` flag (default off) stored in SQLite. With it on, anyone can read that user's map at `/u/<username>/` without signing in; the server returns 404 for unpublished users. The flag is exposed through `POST /api/me/publish`; the toggle is in Settings -> Account.
