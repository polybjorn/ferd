"""Static-file MIME types and the content-derived service-worker/app versions."""

from __future__ import annotations

import hashlib
import re
import threading
import time
from collections.abc import Callable
from pathlib import Path


# sw.js source carries this placeholder; the static handler swaps it for a
# content-derived version on every serve so we never bump CACHE_VERSION by
# hand. Hash covers sw.js itself + every file listed in its SHELL_ASSETS,
# so any shell change (frontend, vendor, manifest) yields a new version.
SW_VERSION_PLACEHOLDER = "__FERD_CACHE_VERSION__"

# Substituted into index.html on serve so the frontend knows its own version
# without /api/state (e.g. in local-only mode); see get_app_version below.
APP_VERSION_PLACEHOLDER = "__FERD_APP_VERSION__"

# Up to the first age a version is reused as it is. Up to the second it is still
# served, while a thread works out the next one: on a busy disk the reads behind
# it can take longer than a client waits. Past the second the request waits, so
# a quiet server does not answer the first visit after an update with the old one.
_VERSION_FRESH_SEC = 5
_VERSION_STALE_SEC = 300


class _CachedVersion:
  def __init__(self, compute: Callable[[], str]):
    self._compute = compute
    self._lock = threading.Lock()
    self._value: str | None = None
    self._computed_at = 0.0
    self._refreshing = False

  def get(self) -> str:
    with self._lock:
      value = self._value
      age = time.monotonic() - self._computed_at
      if value is not None and age <= _VERSION_FRESH_SEC:
        return value
      serve_stale = value is not None and age <= _VERSION_STALE_SEC
      start = serve_stale and not self._refreshing
      if start:
        self._refreshing = True
    if value is None or not serve_stale:
      return self._store()
    if start:
      try:
        threading.Thread(target=self._refresh, name="ferd-version", daemon=True).start()
      except RuntimeError:
        with self._lock:
          self._refreshing = False
    return value

  def _refresh(self) -> None:
    try:
      self._store()
    finally:
      with self._lock:
        self._refreshing = False

  def _store(self) -> str:
    # Dated from before the reads, so a file changed during them is seen next time.
    started = time.monotonic()
    value = self._compute()
    with self._lock:
      if self._value is None or started >= self._computed_at:
        self._value = value
        self._computed_at = started
    return value


def _read_app_version() -> str:
  """Read the human-readable app version from the VERSION file at the repo
  root. Falls back to 'unknown' if the file is missing (older deployments,
  bare source layouts)."""
  for candidate in (Path(__file__).resolve().parent.parent.parent / "VERSION",
                    Path(__file__).resolve().parent.parent / "VERSION"):
    try:
      return candidate.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
      continue
  return "unknown"


_APP_VERSION = _CachedVersion(_read_app_version)


def get_app_version() -> str:
  """The VERSION file, re-read as it ages instead of cached for the process
  lifetime, so a `git pull` that bumps it shows without restarting the API."""
  return _APP_VERSION.get()


def _compute_sw_version(static_dir: Path) -> str:
  sw_path = static_dir / "sw.js"
  try:
    sw_text = sw_path.read_text(encoding="utf-8")
  except OSError:
    return "ferd-unknown"
  h = hashlib.sha256()
  h.update(sw_text.encode("utf-8"))
  m = re.search(r"const\s+SHELL_ASSETS\s*=\s*\[(.*?)\];", sw_text, re.DOTALL)
  if m:
    for rel in re.findall(r"'([^']+)'", m.group(1)):
      rel = rel.strip()
      if not rel or rel == "/":
        continue
      f = static_dir / rel.lstrip("/")
      if f.is_file():
        try:
          h.update(f.read_bytes())
        except OSError:
          pass
  return "ferd-" + h.hexdigest()[:10]


_SW_VERSIONS: dict[Path, _CachedVersion] = {}


def get_sw_version(static_dir: Path) -> str:
  cached = _SW_VERSIONS.get(static_dir)
  if cached is None:
    cached = _SW_VERSIONS.setdefault(
      static_dir, _CachedVersion(lambda: _compute_sw_version(static_dir)))
  return cached.get()


STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".gpx": "application/gpx+xml",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".webmanifest": "application/manifest+json",
}
