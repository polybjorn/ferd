<h1><img src="icons/favicon.svg" alt="" width="48" align="absmiddle"> Ferd</h1>

[![OpenSSF Best Practices: passing](docs/images/openssf-best-practices.svg)](https://www.bestpractices.dev/projects/18742)
[![OpenSSF Baseline: level 1](docs/images/openssf-baseline.svg)](https://www.bestpractices.dev/projects/18742/baseline-1)

Your own map of where you've been, where you want to go, and the journeys between them. Self-hosted or fully on-device, with no tracking.

*Ferd is Norwegian for "journey".*

## What it does

- Places as pins, with a category, tags, and whether you have been there or want to go
- Routes from GPX files, with an elevation profile and stats
- Areas such as national parks and counties, found by name or imported from GeoJSON
- A history page of the places you have visited and the routes you have completed
- A catalog of places, long-distance trails and national parks to add from, which you can extend with your own
- Filters by category, country, region, visit status and route completion
- Your map as a read-only public page, if you choose to publish it

## Why Ferd

Many travel maps are an account on someone else's service, which decides what happens to your history. Ferd keeps that record with you.

- **Yours alone.** Your map stays on your server or your device, private until you publish it. There are no analytics.
- **Works without a signal.** Your map opens offline, and edits made there sync when the connection returns.
- **Small to run.** One Python process and one SQLite file, with no build step and no database server.
- **Easy to leave.** Export everything as a zip, or your places, areas and routes as GeoJSON.
- **Room for others.** Each account on a server has its own separate map.

## What you need

- For a server: Python 3.11 or later, or Docker, on a computer that stays on
- To use it: a modern browser, or the Android app
- For a phone without a server: the Android app alone
- To install it from the browser on a phone: an HTTPS address, see [PWA](docs/pwa.md#serving-over-https)

## Install

### Python

```sh
git clone https://codefloe.com/polybjorn/ferd.git
cd ferd
cp tools/config.example.json tools/config.json
python3 tools/api.py
```

Open http://localhost:8091 and register the first account. See [python.md](docs/python.md) for systemd/launchd setup, first-run hardening, and backups.

### Docker

Quickstart against [`compose.yml`](compose.yml):

```sh
git clone https://codefloe.com/polybjorn/ferd.git
cd ferd
mkdir -p data
cp site-config.example.json data/site-config.json
cp .env.example .env
docker compose up -d
```

Open http://localhost:8090 and register the first account. See [docker.md](docs/docker.md) for tag tracks, FERD_* env vars, and data folder permissions.

### Android

The app connects to your server or keeps the map on the phone. Install it through Obtainium, which also updates it, or download the APK from the [latest release](https://codefloe.com/polybjorn/ferd/releases/latest). Beta versions are a separate app, see [Ferd for Android](android/README.md#beta-versions).

[<img src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" alt="Get it on Obtainium" height="54">](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/polybjorn/ferd)

## Docs

- [Python](docs/python.md): running it as a service, securing the first start, updating and backups
- [Docker](docs/docker.md): which tag to pick, the compose file, reverse proxies, updating and backups
- [Verifying a release](docs/verify.md): checking that a download comes from the maintainer
- [PWA](docs/pwa.md): installing it on a phone from the browser, and what works offline
- [Configuration](docs/configure.md): every setting in the two config files
- [Catalog](docs/catalog.md): the places, routes and areas it ships with, and adding your own
- [Themes](docs/themes.md): the bundled themes, and making one
- [Troubleshooting](docs/troubleshooting.md): console messages you can ignore
- [All documentation](docs/README.md): also the API, the architecture and releasing
- [Contributing](CONTRIBUTING.md) (bug reports and ideas go to the [issue tracker](https://codefloe.com/polybjorn/ferd/issues)), [Security](SECURITY.md), [Governance](GOVERNANCE.md) and the [roadmap](docs/roadmap.md)

## Limits

- Only the OpenTopoMap base map works offline, for the parts you have already viewed.
- Signing in, publishing and admin tools need a connection.
- Trails and national parks from the catalog can only be added through a server, which fetches their shape from OpenStreetMap.
- The interface is in English, Norwegian, Swedish, Danish, German, Spanish, French and Brazilian Portuguese. All but English and Norwegian are machine translated and no native reader has checked them yet. [Corrections](CONTRIBUTING.md#translating) are welcome.

## License

GPL-3.0-or-later, see [LICENSE](LICENSE).
