# AGENTS.md

## Threat model

- **Untrusted inputs:** any HTTP client that reaches the API (`tools/ferd_api/handler.py`, `tools/ferd_api/handlers/`), unauthenticated for register, login and the published read path `/api/u/<username>/...`, and a signed-in user's bodies for places, routes, GPX uploads (`tools/ferd_api/gpx.py`) and zip imports (`tools/ferd_api/transfer.py`). Request headers (`Host`, `X-Forwarded-*`) count too, trusted only from `trusted_proxies`.
- **Privileges:** one Python process, stdlib only, bound to loopback by default. It reads and writes the SQLite database and each user's `users/<username>/` folder, serves `static_dir` in dev mode (`tools/ferd_api/static.py`), and makes one outbound call, to Overpass for catalog import (`tools/ferd_api/osm.py`). Bearer tokens act as their owner; a read-only token is limited to `GET`.
- **What it guards:** every user's places, routes and password hashes on a single self-hosted instance. A compromise exposes other users' private data and, for the admin account, site config; there is no cloud tenant behind it. The model assumes the admin controls the host and the network gate, as `SECURITY.md` states.

## Browser tests

Outside CI, run them in a container with `scripts/e2e-container.sh [playwright args]`, never a hand-written `podman run`: it keeps the copy, caches and logs off the disk, where a day of runs otherwise writes tens of GB.
