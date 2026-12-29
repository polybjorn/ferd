# API reference

Every endpoint exposed by `tools/api.py`. Useful if you want to script against Ferd (backups, exports, integrations) instead of using the in-browser UI.

## Conventions

- Base path is `api_base` from `site-config.json` (default `/api`). All paths below are written relative to it. Note that `api_base` only tells the frontend where to call; the server always answers on `/api/*`, so a non-default value needs a reverse proxy that rewrites the prefix back.
- Request and response bodies are JSON unless noted (GPX endpoints take/return XML; export returns a zip).
- Auth is either a session cookie (`HttpOnly`, `SameSite=Lax`, set by `POST /login` and `POST /register`) or a bearer token in the `Authorization: Bearer <token>` header. A bearer token is either a login session (request one with `{"token": true}` on login/register; behaves like a cookie session, listed in `/sessions`, full scope) or an API token minted under `/me/tokens` (see API tokens below). A read-only API token may only make `GET` requests; any other method returns `403`.
- CORS: cross-origin requests are allowed per the server's `cors_origins` config (default `*`). Credentials are never allowed, so cross-origin clients must authenticate with a bearer token, not the cookie. A bundled/native client gets its token via `{"token": true}` login.
- JSON request bodies are capped at `max_body_bytes` (default 1 MiB). GPX uploads have their own cap (10 MiB). Zip imports cap at 50 MiB compressed, 200 MiB uncompressed, counted on the decompressed bytes rather than the sizes the archive declares. GPX nested deeper than 64 elements is rejected.
- Errors are `{"error": "<message>"}` with a non-2xx status. The message is English and unchanged for API clients. Errors a user can meet in normal use also carry `"code"`, a stable identifier the web app translates (an unknown code, or none, shows the message): `auth.invalid_credentials`, `auth.current_password_wrong`, `auth.too_many_attempts`, `auth.registration_closed`, `auth.username_taken`, `import.invalid_zip`, `import.too_large` and `body_too_large`. Validation failures are `400`; auth failures are `401`; permission failures are `403`; missing rows are `404`; conflicts (name taken, last admin, etc.) are `409`; oversize is `413`; rate-limited login is `429`.
- "Owner" endpoints require authentication, a session cookie or a bearer token. "Admin" endpoints additionally require `is_admin=1` (a bearer token inherits its owner's admin rights). "Public" endpoints under `/u/<username>/` work without auth but return `404` unless the named user has `published=1`.

## Auth and session

| Method | Path | Auth | Body | Notes |
|---|---|---|---|---|
| `GET` | `/health` | none | - | Returns `{status: "ok", version}`. Cheap liveness probe for monitoring and reverse-proxy health checks. |
| `GET` | `/state` | none | - | Returns `{authenticated, username, is_admin, published, registration_open, publishing_open, catalog_baseline_open, has_users, requires_setup_token, version}`. Drives the SPA's boot decisions. |
| `GET` | `/public-maps` | none | - | Returns `{usernames: [...]}` for every user with `published=1`, sorted. Backs the list of public maps on the signed-out landing page. |
| `POST` | `/register` | none | `{username, password, setup_token?, token?}` | First-run only by default (creates admin); requires `setup_token` if `require_setup_token=true` and no users exist. After that, requires the admin to flip the registration gate open. Sets a session cookie, or with `token: true` returns `{session_token, token_type: "Bearer", ...}` in the body and no cookie. |
| `POST` | `/login` | none | `{username, password, token?}` | Per-IP rate-limited (10 fails / 15 min). Sets a session cookie, or with `token: true` returns `{session_token, token_type: "Bearer", ...}` in the body and no cookie (for cross-origin/native clients). |
| `POST` | `/logout` | owner | - | Deletes the session that authenticated the request (cookie or bearer) and clears the cookie. |
| `POST` | `/change-password` | owner | `{current_password, new_password}` | Invalidates every other session for this user. |
| `GET` | `/sessions` | owner | - | Lists this user's sessions. Each has a 12-char `id` (prefix) for revoking. |
| `POST` | `/sessions/revoke` | owner | `{id}` | Revokes one session by 12-char id. Cannot target the current session. |
| `POST` | `/sessions/revoke-others` | owner | - | Revokes every session except the current one. |
| `GET` | `/me/tokens` | owner | - | Lists this user's API tokens: `id` (12-char prefix), `name`, `scope`, `created_at`, `last_used_at`, `expires_at`. Never returns the secret. |
| `POST` | `/me/tokens` | owner | `{name, scope?, expires_in_days?}` | Mints a token. `scope` is `full` (default) or `readonly`; `expires_in_days` is 1-3650 (omit for no expiry). Returns `{token, name, scope, expires_at}`; the `token` value is shown only in this response. |
| `POST` | `/me/tokens/revoke` | owner | `{id}` | Revokes one token by 12-char id. |

## Per-user content (owner)

All paths read and write the signed-in user's own folder (`users/<self>/`). Places, areas, preferences, category labels and hand-marked countries are written through [`POST /sync/batch`](#sync); their paths here only read.

| Method | Path | Body | Notes |
|---|---|---|---|
| `GET` | `/places` | - | Array of place objects, each carrying its `id`. See [Common shapes](#common-shapes) for the schema. |
| `GET` | `/areas` | - | Array of area objects, each carrying its `id`. See [Common shapes](#common-shapes). |
| `GET` | `/routes` | - | Manifest object (`{regions: [...]}`). Generated by `manifest_cmd`; never edit by hand. |
| `GET` | `/metadata` | - | Per-route overrides keyed by `Region/Route` (or just `Route` for no-region). |
| `GET` | `/gpx/<region>/<file>.gpx` | - | Raw GPX. `region` is optional: `/gpx/<file>.gpx` serves a root-level (no region) file. |
| `POST` | `/gpx?name=<n>&region=<r>&strip_pii=<bool>` | raw GPX XML | Upload. `region` optional. Names are stored in composed Unicode (NFC), as are new names given to a move, a region rename, a metadata key and the routes of an imported zip. `strip_pii=true` removes timestamps, author, creator. Triggers manifest regen. |
| `DELETE` | `/gpx` | `{name, region?}` | Delete a route (and its `.planned.gpx` sibling if present). Prunes empty region dir and the metadata of every route with no GPX file left. Triggers manifest regen. |
| `POST` | `/gpx/move` | `{key, new_region, new_name?}` | Move/rename a route. `new_region: ""` moves to root. Re-keys the route's metadata. `409` on target conflict. |
| `POST` | `/gpx/set-completed` | `{key, completed}` | Flip between `.gpx` and `.planned.gpx` by renaming. No-op if already in that state. `409` if the rename would collide with the existing sibling. |
| `POST` | `/regions/rename` | `{from, to}` | Rename a region directory and re-key matching route metadata. |
| `POST` | `/regions/clear` | `{name}` | Move every GPX in `gpx/<name>/` up to `gpx/`, re-key route metadata, delete the now-empty dir. `409` if any filename collides at root. |
| `POST` | `/regions/delete` | `{name}` | Delete an empty region directory. `409` if it's not empty. |
| `GET` | `/me/prefs` | - | UI prefs that should follow the account across browsers. |
| `GET` | `/me/category-labels` | - | `{category_labels: {slug: {label, color?, order?}, ...}}`. `color` is an int index into the frontend palette (assigned on first use to keep per-category colors stable across edits). `order` sets the position in Manage categories; slugs without one sort to the end alphabetically. A `label` put through `/sync/batch` replaces the whole entry: `color` is an int 0-99, `order` an int 0-999, and any other key is rejected. |
| `POST` | `/me/publish` | `{published: bool}` | Flip the public-read gate. Non-admins can always unpublish but can only publish when the site-wide publishing gate is open. |
| `GET` | `/me/export` | - | Returns a zip in the layout the import reads: the JSON files are built from the user's stored items and `gpx/...` comes from the user's folder (`places.json`, `areas.json`, `routes.json`, `metadata.json`, `prefs.json`, `category-labels.json`, `visited-countries.json`, `gpx/...`). `visited-countries.json` is an array of country codes. Excludes dotfiles, backup files (`*.bak`, `*~`), and OS metadata (`.DS_Store`, `Thumbs.db`). |
| `GET` | `/me/export.geojson` | - | Places, areas and routes as one GeoJSON `FeatureCollection` (`application/geo+json`) for QGIS and similar tools. Places are `Point`s and areas keep their stored geometry; every feature has `kind` (`place`, `area` or `route`) and `name`, plus the stored fields. Routes are the full track (`LineString`, or `MultiLineString` for several segments) with elevation where the GPX has it, and carry `region`, `completed` and the route metadata fields; GPX timestamps, author and creator are left out. |
| `POST` | `/me/import?mode=replace\|merge\|prefs` | zip body | `Content-Type: application/zip`. `replace` deletes existing top-level files and the `gpx/` tree before writing; `merge` appends places by unique name, updates metadata/prefs/labels by key and adds the archive's visited countries to the stored ones; `prefs` only merges `prefs.json` + `category-labels.json` and skips places/routes/metadata/countries/GPX even if they're in the archive. `visited-countries.json` is refused with `400` when it holds anything but known country codes. GPX files always have PII stripped on import. Triggers manifest regen. |
| `GET` | `/catalog/routes` | - | The route catalog, `{entries, importable}`. `entries` merges `catalog-routes.local.json` with the shipped `catalog-routes.json`, which is left out while the baseline is closed (see [catalog.md](catalog.md#route-catalog)); `importable` is false when `overpass_url` is empty. |
| `POST` | `/catalog/routes/gpx` | `{relation: int}` | Fetch one route catalog entry's OpenStreetMap relation from Overpass and answer it as GPX: `{gpx, points, segments, tolerance_m, source, credit}`. Stores nothing; the client saves the GPX with `POST /gpx`. 404 for a relation not in the catalog or with import off, 429 while another import runs, 502 when Overpass fails. |
| `GET` | `/catalog/areas` | - | The area catalog, `{entries, importable}`. `entries` merges `catalog-areas.local.json` with the shipped `catalog-areas.json`, which is left out while the baseline is closed (see [catalog.md](catalog.md#area-catalog)); `importable` is false when `overpass_url` is empty. |
| `POST` | `/catalog/areas/geometry` | `{relation: int}` | Fetch one area catalog entry's OpenStreetMap relation from Overpass and answer its outline: `{geometry, points, polygons, tolerance_m, source, credit, relation}`, `geometry` a GeoJSON `Polygon` or `MultiPolygon`. Stores nothing; the client saves it as an area with `source: "osm"` and the `relation`. Errors as for `/catalog/routes/gpx`, and the two share one import at a time. |
| `GET` | `/catalog?include_hidden=<bool>` | - | Site-wide catalog (array of place objects). Merge of shipped baseline + local additions; see [catalog.md](catalog.md). Each entry carries `_source: "shipped"\|"local"`. Hidden shipped entries are filtered out; `?include_hidden=1` (admin only) returns them with `_hidden: true`. |

## Sync

For a client that keeps its own copy of the data instead of asking for the lists each time. Both endpoints are owner-only and act on the signed-in user's items. Every item has a stable `id` and a `rev`: a per-user counter that goes up by one for each item written, so `rev` order is write order. A delete leaves a tombstone, so a client that was offline hears about it. Tombstones are not purged.

| `kind` | `id` | `data` |
|---|---|---|
| `place` | the place's 8-hex `id` | the [place object](#common-shapes) |
| `area` | the area's 8-hex `id` | the area object |
| `metadata` | route key, `Region/Route` or `Route` | route metadata fields |
| `pref` | the preference key | any JSON value |
| `label` | the category slug | `{label, color?, order?}` |
| `country` | an ISO 3166-1 alpha-2 code from the country list (`vendor/natural-earth/country-list.json`) | `{}`. A country the user marked visited by hand, whether or not a visited place lies in it. |
| `route` | route key | route manifest facts the server derives from GPX files; read only |

`GET /sync/changes?since=<rev>&limit=<n>&epoch=<epoch>` returns every item whose `rev` is above `since`, oldest first, tombstones included:

```json
{"rev": 42, "epoch": "9f2c41d07a3b6e58", "reset": false, "more": false, "next": 42,
 "changes": [
   {"kind": "place", "id": "a1b2c3d4", "pos": 1, "rev": 41, "updated_at": 1790000000, "deleted": false, "data": {"...": "..."}},
   {"kind": "place", "id": "e5f6a7b8", "pos": 2, "rev": 42, "updated_at": 1790000100, "deleted": true}
 ]}
```

`rev` is the user's current revision. Keep `next` and send it as `since` next time. `limit` defaults to 500 and is capped at 5000; while `more` is true, call again with `since=next`. `pos` is the item's place in its list; moving an item changes `pos` and gives it a new `rev`.

`epoch` names this history of revisions. Store the `epoch` from every response and send it back. If it is missing or is not the current one, or `since` is above the current `rev`, the response has `reset: true` and returns every item from the start: drop the local copy, rebuild from the response and keep the new `epoch`. A restored database brings back the epoch it was backed up with, so after a restore rotate it, or a client that is behind the restored `rev` would never learn its copy is stale:

```sh
sqlite3 app.db "UPDATE store_revs SET epoch = lower(hex(randomblob(8)))"
```

`400` for a non-integer `since` or `limit`, or a `since` outside 0 to 2^63-1.

`POST /sync/batch` applies client changes in the order given, in one transaction:

```json
{"changes": [
  {"kind": "place", "op": "put", "id": "a1b2c3d4", "data": {"name": "Cabin", "lat": 60.1, "lon": 5.2}},
  {"kind": "pref", "op": "put", "id": "theme", "data": "dark"},
  {"kind": "place", "op": "delete", "id": "e5f6a7b8"}
]}
```

The response is `{"ok": true, "rev": <current>, "epoch": <epoch>, "results": [{"kind", "id", "rev", "status"}, ...]}`, one result per change in the same order. `status` is `applied`, or `noop` when the stored item already equals the put (or was already deleted), in which case `rev` is the item's existing revision. Conflicts are last-writer-wins per item in arrival order: a later change to the same `kind` and `id` replaces an earlier one, with no check of which revision the client last saw. A put to a deleted id brings the item back.

Each `data` is validated against its shape in [Common shapes](#common-shapes) (a `label` as in `GET /me/category-labels`; a `country` must be a code from the country list with `{}` or no data), and the client picks the place or area `id` (8 hex characters), so items can be created offline. Metadata that validates to empty deletes the entry. If any change is invalid the whole batch is refused with `400` (`changes[i]: <reason>`) and nothing is written; a database error rolls back all of it. At most 500 changes per batch. Limits on the whole set hold across batches: at most 200 category labels, 250 hand-marked countries and 1 MiB of preferences in total, otherwise the batch is refused with `409` and rolled back. Metadata ids are trimmed. `route` changes are refused: routes follow the GPX files, so use `/gpx`. A read-only API token may call `/sync/changes` but not `/sync/batch`.

## Admin

All require `is_admin=1`. Audited.

| Method | Path | Body | Notes |
|---|---|---|---|
| `GET` | `/admin/users` | - | List every user with stats (`places`, `routes`, active `sessions`, `published`, `is_admin`). |
| `GET` | `/admin/stats` | - | Site-wide counters: `users`, `published_users`, `places`, `routes`, `db_bytes`, `data_bytes`. |
| `GET` | `/admin/logs?limit=<n>&before_id=<id>` | - | Audit log, newest first. `limit` 1-1000 (default 200). Pagination via `next_before_id`. |
| `DELETE` | `/admin/logs` | - | Wipe the audit log (the wipe itself is logged). |
| `POST` | `/admin/users/<uid>/role` | `{is_admin: bool}` | Promote/demote. Refuses to demote the last admin. |
| `POST` | `/admin/users/<uid>/unpublish` | - | Force a user's `published` flag off. |
| `POST` | `/admin/users/<uid>/revoke-sessions` | - | Delete every session row for that user. |
| `DELETE` | `/admin/users/<uid>` | - | Delete the user; sessions cascade. Data dir is removed best-effort; response includes `cleanup_warning` if anything was left behind. Refuses to delete yourself or the last admin. |
| `POST` | `/settings/registration` | `{mode: "open"\|"closed"}` | Site-wide registration gate. |
| `POST` | `/admin/settings/publishing` | `{mode: "open"\|"closed"}` | Site-wide publishing gate. Closing it does *not* auto-unpublish existing users; use the next endpoint. |
| `POST` | `/admin/settings/catalog-baseline` | `{mode: "open"\|"closed"}` | Whether the shipped catalog is merged into `/api/catalog`, `/api/catalog/routes` and `/api/catalog/areas`. Closed = only local additions served. Defaults to open. |
| `POST` | `/admin/unpublish-all` | - | Force every user's `published` off. Returns `{affected}`. |
| `POST` | `/admin/catalog/add` | `{entries: [place, ...]}` | Append places to the local catalog (see [catalog.md](catalog.md)). An entry is skipped when its `name` or `wikidata` is already there, or its first source is, unless both entries have a `wikidata` ID and the two differ. Returns `{added, skipped, total}`. |
| `POST` | `/admin/catalog/delete` | `{names: ["...", ...]}` | Remove catalog entries by name. Returns `{removed, total}`. |
| `POST` | `/admin/catalog/clear` | - | Empty the local catalog. Returns `{removed, total: 0}`. |
| `POST` | `/admin/catalog/hide` | `{name: str, hidden: bool}` | Hide (or restore) one shipped catalog entry. Hidden entries are filtered from `/api/catalog` for everyone. |

## Public read

Anyone can call these for a user with `published=1`. Other users return `404`. No write endpoints exist on this prefix.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/u/<username>/places` | Array of place objects. |
| `GET` | `/u/<username>/areas` | Array of area objects. |
| `GET` | `/u/<username>/routes` | Route manifest. |
| `GET` | `/u/<username>/metadata` | Per-route overrides. |
| `GET` | `/u/<username>/category-labels` | `{category_labels: {...}}`. |
| `GET` | `/u/<username>/visited-countries` | `{countries: ["IT", "NO", ...]}`, the countries the owner marked visited by hand, sorted. The map adds the countries of visited places itself. |
| `GET` | `/u/<username>/gpx/<region>/<file>.gpx` | Raw GPX. `region` segment is optional. |
| `GET` | `/u/<username>/export.geojson` | The same GeoJSON as `/me/export.geojson`, which holds nothing the public page does not show. Load it in QGIS as a vector layer from this URL. |

The browser-facing public URL is `/u/<username>/` (no `/api` prefix); the static handler serves `index.html` for any such path and the SPA fetches from `/api/u/<username>/...`.

## Crawlers

These sit at the site root, not under `/api`.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/robots.txt` | `Disallow: /` unless `search_indexing` is on; then it allows `/` and `/u/` and names the sitemap. See [configure.md](configure.md#search-engines-and-link-previews). |
| `GET` | `/sitemap.xml` | The front page and the published maps' `/u/<username>/` URLs. `404` unless `search_indexing` is on. |

## Browser reports

| Method | Path | Notes |
|---|---|---|
| `POST` | `/csp-report` | Content-Security-Policy violation reports, as `application/csp-report` or `application/reports+json`. No auth. Logs one line per violation and returns `204`; bodies over 8 KiB get `413`, other content types `400`, and more than 30 reports a minute from one IP `429`. |

## Common shapes

**Place object** (as returned by `/places` and sent as a `place` change to `/sync/batch`):

```json
{ "id": "9f2c41ab", "name": "Rome", "lat": 41.89, "lon": 12.49,
  "category": "ruins", "country": "Italy", "visited": true,
  "note": "...", "sources": ["https://..."], "image": "https://...",
  "image_focus": "top", "local_name": "Roma", "tags": ["unesco"],
  "date_visited": "2024-07-15", "rating": 4,
  "from_catalog": "Colosseum", "catalog_skip": { "note": "..." } }
```

Required: `name`, `lat`, `lon`. Optional: `category`, `country`, `visited`, `note`, `sources` (array of `http(s)` URLs, max 20, each max 500 chars), `image` (single `http(s)` URL, max 1000 chars), `local_name`, `tags` (array of free-form labels, same format as route tags: `[a-zA-Z0-9][a-zA-Z0-9-]{0,31}`, max 10, deduped case-insensitively), `date_visited` (YYYY-MM-DD), `rating` (1-5). `country_code` is set by the server from `country` (its ISO 3166-1 alpha-2 code, or left out when the name does not match the table in `vendor/natural-earth/country-names.json`); a client value is accepted and replaced. A missing or empty `category` is stored as "uncategorized" (the field is stripped). Anything else is rejected.

Six more optional fields are managed by the server or the catalog flow rather than typed in by hand:

- `id` - 8-char hex, picked by the client that creates the place and stable for its life. The server sets it from the change's `id`.
- `image_focus` - crop anchor for the popup image (`top`/`bottom`/`left`/`right`/`center` or `"X% Y%"`). The app drops it when `image` changes; the server stores what it is sent.
- `image_credit` - author and licence of the image, such as `"Jane Doe, CC BY-SA 4.0"` (max 300 chars), shown under the popup image. Catalog entries carry it; the app drops it when `image` changes.
- `from_catalog` - name of the catalog entry this place was imported from (max 200 chars). Drives the imported-already indicator in Browse.
- `wikidata` - Wikidata item ID of the place, such as `"Q1584841"`. `null` or an empty string drops it.
- `catalog_skip` - object (max 20 keys) recording catalog fields the user dismissed, mapped to the catalog value at dismiss time, so the same diff doesn't resurface. Values are JSON scalars or lists (max 50 items).

**Area object** (as returned by `/areas` and sent as an `area` change to `/sync/batch`):

```json
{ "id": "4be01c7d", "name": "Jotunheimen", "local_name": "Jotunheimen", "category": "park", "visited": true,
  "note": "...", "geometry": { "type": "Polygon", "coordinates": [[[8.1, 61.4], [8.6, 61.4], [8.6, 61.7], [8.1, 61.4]]] } }
```

Required: `name`, `geometry`. Optional: `category`, `visited`, `note`, `local_name`, `source`, `relation`. `relation` is the number of the OpenStreetMap relation the boundary came from, a positive integer. `source` is `"osm"` for a boundary from OpenStreetMap, and the map then credits OpenStreetMap while the area shows. `visited` is the manual tick; the app also shows an area as visited when a place inside is visited or a route inside is completed. `geometry` is a GeoJSON `Polygon` or `MultiPolygon` in WGS84 with closed rings and at most 20,000 positions. The app simplifies an imported file to about 5,000 before it sends it.

**Route metadata entry** (one value in `metadata.json`, keyed by `Region/Route` or `Route`):

```json
{ "source": "https://...", "date_completed": "2024-07-15", "rating": 4,
  "notes": "...", "tags": ["loop", "viewpoint"],
  "difficulty": "moderate", "local_name": "..." }
```

All fields optional. `tags` entries match `[a-zA-Z0-9][a-zA-Z0-9-]{0,31}` (deduped case-insensitively, casing preserved); `difficulty` is one of `easy`, `moderate`, `hard`, `expert`.

**Manifest response** for GPX writes:

```json
{ "ran": true, "exit_code": 0, "stderr_tail": "..." }
```

`ran: false` with a `reason` string when `manifest_cmd` isn't configured, can't be found, or times out (60s).

## Examples

Examples use port 8091 (Python default). If you run Docker, swap in 8090 (or whatever `FERD_HOST_PORT` is set to).

Sign in and call an owner endpoint:

```sh
curl -c jar -X POST http://localhost:8091/api/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"ferd-dev-password"}'

curl -b jar http://localhost:8091/api/state
curl -b jar http://localhost:8091/api/places
```

Upload a GPX with PII stripped, into a region:

```sh
curl -b jar -X POST \
  'http://localhost:8091/api/gpx?name=My%20Route&region=Alps&strip_pii=true' \
  --data-binary @my-route.gpx
```

Export everything as a zip:

```sh
curl -b jar -o export.zip http://localhost:8091/api/me/export
```

Export as GeoJSON, or a published user's map without signing in:

```sh
curl -b jar -o ferd.geojson http://localhost:8091/api/me/export.geojson
curl -o ferd.geojson http://localhost:8091/api/u/admin/export.geojson
```

Read a published user's places without signing in:

```sh
curl http://localhost:8091/api/u/admin/places
```

### Smoke sequences

End-to-end sequences for manually verifying auth and writes against a local dev server.

Auth (fresh server, register, login):

```sh
curl -s http://127.0.0.1:8091/api/state
# expect: {"authenticated": false, "registration_open": true, "has_users": false, ...}

curl -s -c /tmp/c -H 'Content-Type: application/json' \
  -d '{"username":"alice","password":"correcthorsebattery"}' \
  http://127.0.0.1:8091/api/register

# 2nd register denied (auto-closed)
curl -s -H 'Content-Type: application/json' \
  -d '{"username":"other","password":"correcthorsebattery"}' \
  http://127.0.0.1:8091/api/register
# expect: {"error":"registration is closed"}

curl -s -b /tmp/c -X POST http://127.0.0.1:8091/api/logout
curl -s -H 'Content-Type: application/json' -d '{"username":"alice","password":"wrong"}' http://127.0.0.1:8091/api/login
curl -s -c /tmp/c -H 'Content-Type: application/json' -d '{"username":"alice","password":"correcthorsebattery"}' http://127.0.0.1:8091/api/login
```

Writes (a place through the sync batch, then GPX upload/delete):

```sh
curl -s -b /tmp/c -H 'Content-Type: application/json' \
  -d '{"changes":[{"kind":"place","op":"put","id":"5a0e0001","data":{"name":"Smoke","lat":1,"lon":2,"category":"nature"}}]}' \
  http://127.0.0.1:8091/api/sync/batch
# -> {"ok": true, "rev": ..., "epoch": ..., "results": [{"kind": "place", "id": "5a0e0001", "rev": ..., "status": "applied"}]}

curl -s -b /tmp/c http://127.0.0.1:8091/api/places
# -> [{"name": "Smoke", ..., "id": "5a0e0001"}]

curl -s -b /tmp/c -H 'Content-Type: application/json' \
  -d '{"changes":[{"kind":"place","op":"delete","id":"5a0e0001"}]}' \
  http://127.0.0.1:8091/api/sync/batch

cat > /tmp/t.gpx <<'X'
<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
  <trk><name>T</name><trkseg><trkpt lat="1" lon="1"/><trkpt lat="2" lon="2"/></trkseg></trk>
</gpx>
X
curl -s -b /tmp/c -X POST --data-binary @/tmp/t.gpx \
  'http://127.0.0.1:8091/api/gpx?region=SmokeTest&name=T'

curl -s -b /tmp/c -H 'Content-Type: application/json' \
  -d '{"region":"SmokeTest","name":"T"}' -X DELETE http://127.0.0.1:8091/api/gpx
```
