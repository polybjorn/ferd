"""CatalogMixin: the site catalogs and the admin catalog endpoints."""

from __future__ import annotations

import sys
import threading
from http import HTTPStatus
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from ..common import ValidationError, load_json_file, with_file_lock, write_json_file
from ..db import log_event
from ..osm import area_query, fetch_overpass, import_area, import_route, validate_area_entry, validate_route_entry
from ..places import validate_place
from ..users import catalog_baseline_hidden, catalog_baseline_open, catalog_baseline_set_hidden


# One Overpass fetch at a time per process, routes and areas together: the
# public instance allows a couple of slots per client IP, and an import holds
# one for up to a minute.
_IMPORT_LOCK = threading.Lock()


class CatalogMixin:
  def _h_catalog_get(self):
    """Site-level catalog of curated places.

    Two sources are merged at read time:
      - Shipped baseline: `<static_dir>/catalog.json`, tracked in the repo and
        community-contributable via PRs. Included unless admin has flipped the
        `catalog_baseline` setting to 'closed'.
      - Local additions: `<data_dir>/catalog.local.json`, gitignored,
        admin-managed via the catalog admin endpoints.

    Local entries override shipped ones with the same name (so admins can edit
    a shipped entry by re-adding it locally). Each returned entry carries a
    `_source` field of "shipped" or "local" so the UI can label them and gate
    the Remove action."""
    user = self._require_user()
    if user is None:
      return
    # `?include_hidden=1` is an admin-only flag for the Manage catalog UI -
    # it returns hidden shipped entries with `_hidden: true` so admins can see
    # what they've suppressed and toggle it back. Anyone else gets a clean
    # filtered list.
    qs = parse_qs(urlparse(self.path).query)
    include_hidden = qs.get("include_hidden", ["0"])[0] in ("1", "true")
    if include_hidden and not user["is_admin"]:
      include_hidden = False

    data_dir = Path(self.cfg["data_dir"]).resolve()
    static_dir = Path(self.cfg["static_dir"]).resolve()
    local_path = data_dir / "catalog.local.json"
    shipped_path = static_dir / "catalog.json"

    try:
      local = load_json_file(local_path, expected_type=list, required=False, label="catalog.local.json")
    except ValidationError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, str(e))

    shipped = []
    if catalog_baseline_open(self.conn):
      try:
        shipped = load_json_file(shipped_path, expected_type=list, required=False, label="catalog.json") or []
      except ValidationError as e:
        return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, str(e))

    hidden = catalog_baseline_hidden(self.conn)

    # Build the merged list. Local entries win by name; we walk locals first so
    # the order is "local additions, then shipped" minus any shadowed shipped.
    seen: set = set()
    merged: list = []
    for entry in (local or []):
      if not isinstance(entry, dict):
        continue
      name = entry.get("name")
      if not isinstance(name, str):
        continue
      tagged = dict(entry)
      tagged["_source"] = "local"
      merged.append(tagged)
      seen.add(name)
    for entry in shipped:
      if not isinstance(entry, dict):
        continue
      name = entry.get("name")
      if not isinstance(name, str) or name in seen:
        continue
      is_hidden = name in hidden
      if is_hidden and not include_hidden:
        continue
      tagged = dict(entry)
      tagged["_source"] = "shipped"
      if is_hidden:
        tagged["_hidden"] = True
      merged.append(tagged)
      seen.add(name)
    self._send_json(HTTPStatus.OK, merged)

  def _h_admin_catalog_add(self):
    ctx = self._admin_body()
    if ctx is None:
      return
    admin, body = ctx
    entries = body.get("entries")
    if not isinstance(entries, list) or not entries:
      return self._error(HTTPStatus.BAD_REQUEST, "entries: non-empty list required")
    cleaned = []
    for i, raw in enumerate(entries):
      try:
        p = validate_place(raw)
      except ValidationError as e:
        return self._error(HTTPStatus.BAD_REQUEST, f"entry #{i}: {e}")
      # Catalog entries describe a place, not a personal visit; drop visit-only fields.
      for k in ("visited", "date_visited", "rating"):
        p.pop(k, None)
      cleaned.append(p)

    catalog_path = Path(self.cfg["data_dir"]).resolve() / "catalog.local.json"
    lock_path = catalog_path.parent / ".catalog.lock"
    state = {"added": 0, "skipped": 0, "total": 0}

    def primary_source(e):
      s = e.get("sources") if isinstance(e, dict) else None
      return s[0] if isinstance(s, list) and s and isinstance(s[0], str) else None

    def wikidata_id(e):
      v = e.get("wikidata") if isinstance(e, dict) else None
      return v if isinstance(v, str) else None

    def do_add():
      existing = load_json_file(catalog_path, expected_type=list, required=False, label="catalog.local.json")
      names = {e["name"] for e in existing if isinstance(e, dict) and isinstance(e.get("name"), str)}
      ids = {wikidata_id(e) for e in existing} - {None}
      # Two entries sharing a primary source are the same place even under
      # different display names, unless their Wikidata IDs differ: one article
      # can cover two sites. Maps each source to the IDs that use it.
      sources = {}
      for e in existing:
        sources.setdefault(primary_source(e), set()).add(wikidata_id(e))
      sources.pop(None, None)
      for e in cleaned:
        psrc = primary_source(e)
        wid = wikidata_id(e)
        same_source = psrc in sources and (wid is None or None in sources[psrc])
        if e["name"] in names or wid in ids or same_source:
          state["skipped"] += 1
          continue
        existing.append(e)
        names.add(e["name"])
        if wid is not None:
          ids.add(wid)
        if psrc is not None:
          sources.setdefault(psrc, set()).add(wid)
        state["added"] += 1
      write_json_file(catalog_path, existing)
      state["total"] = len(existing)

    try:
      with_file_lock(lock_path, do_add)
    except OSError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"failed to write catalog.local.json: {e}")

    log_event(self.conn, actor=admin["username"], action="admin.catalog_add",
              details={"added": state["added"], "skipped": state["skipped"]})
    self._send_json(HTTPStatus.OK, {"ok": True, **state})

  def _h_admin_catalog_delete(self):
    ctx = self._admin_body()
    if ctx is None:
      return
    admin, body = ctx
    names_in = body.get("names")
    if not isinstance(names_in, list) or not names_in or not all(isinstance(n, str) for n in names_in):
      return self._error(HTTPStatus.BAD_REQUEST, "names: non-empty list of strings required")
    drop = set(names_in)

    catalog_path = Path(self.cfg["data_dir"]).resolve() / "catalog.local.json"
    lock_path = catalog_path.parent / ".catalog.lock"
    state = {"removed": 0, "total": 0}

    def do_delete():
      existing = load_json_file(catalog_path, expected_type=list, required=False, label="catalog.local.json")
      kept = [e for e in existing if not (isinstance(e, dict) and e.get("name") in drop)]
      state["removed"] = len(existing) - len(kept)
      write_json_file(catalog_path, kept)
      state["total"] = len(kept)

    try:
      with_file_lock(lock_path, do_delete)
    except OSError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"failed to write catalog.local.json: {e}")

    log_event(self.conn, actor=admin["username"], action="admin.catalog_delete",
              details={"removed": state["removed"]})
    self._send_json(HTTPStatus.OK, {"ok": True, **state})

  def _h_admin_catalog_clear(self):
    admin = self._require_admin()
    if admin is None:
      return
    catalog_path = Path(self.cfg["data_dir"]).resolve() / "catalog.local.json"
    lock_path = catalog_path.parent / ".catalog.lock"
    state = {"removed": 0}

    def do_clear():
      existing = load_json_file(catalog_path, expected_type=list, required=False, label="catalog.local.json")
      state["removed"] = len(existing)
      write_json_file(catalog_path, [])

    try:
      with_file_lock(lock_path, do_clear)
    except OSError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"failed to write catalog.local.json: {e}")

    log_event(self.conn, actor=admin["username"], action="admin.catalog_clear",
              details={"removed": state["removed"]})
    self._send_json(HTTPStatus.OK, {"ok": True, "removed": state["removed"], "total": 0})

  def _h_admin_catalog_hide(self):
    """Toggle visibility of a single shipped catalog entry. Hidden names are
    suppressed from /api/catalog responses for everyone; admin Manage UI sees
    them via `?include_hidden=1`. Body: `{name: str, hidden: bool}`."""
    ctx = self._admin_body()
    if ctx is None:
      return
    admin, body = ctx
    name = body.get("name")
    if not isinstance(name, str) or not name.strip():
      return self._error(HTTPStatus.BAD_REQUEST, "name required")
    if "hidden" not in body or not isinstance(body["hidden"], bool):
      return self._error(HTTPStatus.BAD_REQUEST, "hidden (bool) required")
    name = name.strip()
    with self.write_lock:
      hidden = catalog_baseline_hidden(self.conn)
      if body["hidden"]:
        hidden.add(name)
      else:
        hidden.discard(name)
      catalog_baseline_set_hidden(self.conn, hidden)
    log_event(self.conn, actor=admin["username"], action="admin.catalog_hide",
              target=name, details={"hidden": body["hidden"]})
    self._send_json(HTTPStatus.OK, {"ok": True, "name": name, "hidden": body["hidden"]})

  def _osm_catalog(self, fname: str, validate) -> list:
    """An OSM relation catalog, routes or areas, merged like the places one:
    the server's own `<data_dir>/<stem>.local.json`, then the shipped `fname`
    (`catalog-routes.json` or `catalog-areas.json`) unless the
    `catalog_baseline` setting is closed. Local entries win by name. Every
    entry is validated, and a bad one fails the request rather than being
    skipped."""
    def read(directory: str, name: str) -> list:
      path = Path(directory).resolve() / name
      entries = load_json_file(path, expected_type=list, required=False, label=name)
      try:
        return [validate(e) for e in entries]
      except ValidationError as e:
        raise ValidationError(f"{name}: {e}")

    local = read(self.cfg["data_dir"], fname.replace(".json", ".local.json"))
    if not catalog_baseline_open(self.conn):
      return local
    names = {e["name"] for e in local}
    shipped = read(self.cfg["static_dir"] or ".", fname)
    return local + [e for e in shipped if e["name"] not in names]

  def _osm_catalog_get(self, fname: str, validate):
    """List an OSM relation catalog. `importable` is false when the instance
    has no Overpass endpoint configured, so the client lists the entries
    without an import action."""
    if self._require_user() is None:
      return
    try:
      entries = self._osm_catalog(fname, validate)
    except ValidationError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, str(e))
    self._send_json(HTTPStatus.OK, {"entries": entries, "importable": bool(self.cfg.get("overpass_url"))})

  def _osm_catalog_import(self, fname: str, validate, kind: str, run):
    """Fetch one catalog entry's relation from Overpass and answer what
    `run(entry, url)` makes of it. Nothing is stored here: the client saves the
    answer through its ordinary write, so the offline store and the server see
    the same change. Body: {relation}. Only relations the catalog lists are
    fetched, and one at a time per process, so a client cannot point this
    server at arbitrary OSM data or queue up Overpass requests."""
    user = self._require_user()
    if user is None:
      return
    url = self.cfg.get("overpass_url")
    if not url:
      return self._error(HTTPStatus.NOT_FOUND, f"{kind} import is off on this server")
    body = self._read_body_or_400()
    if body is None:
      return
    try:
      entry = next((e for e in self._osm_catalog(fname, validate) if e["relation"] == body.get("relation")), None)
    except ValidationError as e:
      return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, str(e))
    if entry is None:
      return self._error(HTTPStatus.NOT_FOUND, f"relation is not in the {kind} catalog")
    if not _IMPORT_LOCK.acquire(blocking=False):
      return self._error(HTTPStatus.TOO_MANY_REQUESTS, "another import is running, try again shortly")
    try:
      result = run(entry, url)
    except ValidationError as e:
      return self._error(HTTPStatus.BAD_GATEWAY, str(e))
    finally:
      _IMPORT_LOCK.release()
    print(f"[api] {kind} import: {user['username']} {entry['name']} ({result['points']} points)", file=sys.stderr)
    self._send_json(HTTPStatus.OK, result)

  def _h_catalog_routes_get(self):
    """Routes that can be imported from OpenStreetMap."""
    self._osm_catalog_get("catalog-routes.json", validate_route_entry)

  def _h_catalog_routes_gpx(self):
    """One catalog route's relation as GPX text, which the client saves with
    the ordinary GPX upload."""
    self._osm_catalog_import("catalog-routes.json", validate_route_entry, "route",
                             lambda entry, url: import_route(entry, fetch=lambda rel: fetch_overpass(rel, url)))

  def _h_catalog_areas_get(self):
    """Areas that can be imported from OpenStreetMap."""
    self._osm_catalog_get("catalog-areas.json", validate_area_entry)

  def _h_catalog_areas_geometry(self):
    """One catalog area's relation as a GeoJSON geometry, which the client
    saves as an ordinary area."""
    self._osm_catalog_import("catalog-areas.json", validate_area_entry, "area",
                             lambda entry, url: import_area(entry, fetch=lambda rel: fetch_overpass(rel, url, area_query)))
