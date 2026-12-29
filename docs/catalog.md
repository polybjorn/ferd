# Site catalog

The catalog is a shared list of places, routes and areas users can browse and import into their own map. Each kind comes from two sources, merged at read time:

- **Shipped baseline** - `catalog.json`, `catalog-routes.json` and `catalog-areas.json` at the repo root, community-curated via PRs, ship with every Ferd instance.
- **Local additions** - `catalog.local.json`, `catalog-routes.local.json` and `catalog-areas.local.json` in `<data_dir>`, per-instance, gitignored, kept by the instance admin.

`GET /api/catalog`, `/api/catalog/routes` and `/api/catalog/areas` return the merge. Local entries win on `name` collisions. Admins can leave the whole baseline out (Settings -> Server -> Include shipped catalog, or `POST /api/admin/settings/catalog-baseline`), and all three lists then hold only the local entries. Place entries also carry `_source: "shipped"|"local"`, and admins can hide single shipped places; see [api.md](api.md#admin) for the full endpoint surface.

Users browse via the Add modal's Browse tab in the Places list. Importing an entry stamps `from_catalog: <name>` on the saved place so the Browse list can hide already-imported entries and the Places list can show a bookmark indicator. Browse also leaves out an entry that a place matches by `wikidata`, else by name, else by first source link. A place without `from_catalog` has to be within 2 km of the entry to match by name or link.

## What qualifies

The rule for new entries in the shipped catalog. Entries that were in it before the rule stay, whether or not they pass.

A **place** is one visitable site that still stands and has a Wikipedia article, in any language. It also has at least one of:

- World Heritage status, on its own or as part of a listed site
- an article in 30 Wikipedia language editions
- an article in 15 editions and a heritage designation
- a listing on an official national visitor list

An **area** is a national park or a natural World Heritage site. A **route** is officially designated, such as a national trail. Both need an OpenStreetMap relation that imports whole.

An entry that misses the rule can still go in as an exception, with the reason in the commit message or pull request. Exceptions stay under a tenth of a batch.

## Shipped baseline

Each entry is a JSON object with these fields, in this order. `name`, `lat`, `lon`, `category`, and `country` are required; the rest are optional.

- `name` - English/Latin-script display name. Used for dedup and Browse search.
- `lat`, `lon` - 5 decimals (~1 m). Source from OSM Nominatim or the in-app map picker, not Wikipedia's "geo" links (often village-center, not the landmark).
- `category` - one slug from `CATEGORY_VOCAB` (`tests/test_shipped_catalog.py`). See [Categories and tags](#categories-and-tags) for the rules.
- `tags` - labels (`[a-zA-Z0-9][a-zA-Z0-9-]{0,31}`, max 10, deduped case-insensitively, casing kept). Shipped tags must come from `TAG_VOCAB`. See [Categories and tags](#categories-and-tags) for the rules.
- `country` - country name in English. A place in England, Scotland, Wales or Northern Ireland has `United Kingdom`.
- `local_name` - the name in its native script (e.g. `Ακρόπολη της Λίνδου`, `تخت جمشید`). Don't transliterate (no `Takht-e Jamshid`). For Latin-script languages, use the native form as-is. Omit if it equals `name`.
- `note` - one-line identifier, max 60 chars.
- `image` - stable thumbnail URL. For Wikipedia Commons, use the 1280 px thumb form (`.../thumb/X/XY/<file>/1280px-<file>`), not the full-res original: the popup shows ~280 px, so the original is wasted multi-MB. Prefer landscape; portrait crops poorly without `image_focus`.
- `image_focus` - crop anchor for the popup frame (CSS `object-position`): `top`/`bottom`/`left`/`right`/`center` or `"X% Y%"`. Omit for landscape; set for portrait so the subject stays in frame (`top` for towers). Cleared automatically when `image` changes.
- `image_credit` - the image's author and licence as `"<author>, <licence>"`, shown under the popup image and linked to the Commons file page. Required with `image`: most Commons images are CC BY or CC BY-SA, which require the credit wherever the image shows. `python3 scripts/catalog-image-credits.py` fills it from Commons for every entry that lacks one; write it by hand for an image from elsewhere.
- `wikidata` - ID of the Wikidata item for the place itself, such as `Q421068`, which matches a user's place to the entry. Many Wikipedia articles cover something wider: the one linked for the Acropolis of Lindos is about the town, whose item is another. A place with no item of its own goes without and is named in `NO_WIKIDATA` in the test.
- `sources` - array of URLs, usually one Wikipedia link. Add more only if one can't carry the claim.

Insert new entries in alphabetical order by `name` (case-insensitive). Example:

```json
{
  "name": "Acropolis of Lindos",
  "lat": 36.09154,
  "lon": 28.08854,
  "category": "ruins",
  "tags": ["Greek"],
  "country": "Greece",
  "local_name": "Ακρόπολη της Λίνδου",
  "note": "Hilltop citadel with a 4th-century BC Temple of Athena",
  "image": "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e9/20210826-Lindos-DJI_0205.jpg/1280px-20210826-Lindos-DJI_0205.jpg",
  "image_credit": "Thomas Berwing, CC BY-SA 4.0",
  "wikidata": "Q421068",
  "sources": ["https://en.wikipedia.org/wiki/Lindos"]
}
```

`tests/test_shipped_catalog.py` (runs in CI) enforces these conventions plus the place schema, so PRs catch malformed entries at review time.

### Drafting entries from Wikidata

`scripts/catalog-wikidata-drafts.py` drafts places for a whole set at once, so the catalog does not grow only where the maintainer has been. It queries Wikidata (CC0), applies the rule under [What qualifies](#what-qualifies) and writes `catalog-drafts.json` (gitignored), never `catalog.json`:

```sh
python3 scripts/catalog-wikidata-drafts.py --set unesco --limit 50
python3 scripts/catalog-wikidata-drafts.py --set known --country Q20
```

- `unesco` is every item with World Heritage status: a World Heritage ID (P757), or the designation World Heritage Site or part of one (P1435). That includes the component parts of serial sites, so expect to drop many drafts.
- `known` is every item in one country that reaches the Wikipedia edition counts. It needs `--country`, a Wikidata ID, which also narrows `unesco`.

Drafts come with the most Wikipedia editions first. Items `catalog.json` already holds are skipped, matched by Wikidata ID, English Wikipedia link or name. The script cannot judge two parts of the rule: whether an item is one visitable site, which is yours to check, and whether it is on a national visitor list, so add those places by hand. Towns, administrative units, languages and events are drafted only with World Heritage status.

A draft fills `name` (English label), `lat`/`lon` (P625, 5 decimals), `country` (P17, in the spelling the catalog already uses), `local_name` (P1705, left out when equal to `name`), `image` (P18 as a 1280 px Commons thumb, or the original when the file is narrower) with its `image_credit` from Commons, `wikidata`, and `sources` (the English Wikipedia article). An image Commons gives no licence for is left off. Fields starting with `_` are review hints: `_qualifies` with the part of the rule it passes, `_editions` with its Wikipedia edition count, its P31 types, a `_suggested_category` from those types, `_suggested_tags`, and `_review` notes such as a site spanning several countries, one with an end date, or a national park that belongs in the area catalog.

When Wikidata or Commons throttles the script (HTTP 429), it stops and prints how long to wait, since a request made during the limit extends it.

To review a draft: check the coordinates on the map, since P625 is often the centroid of the site rather than the landmark; write `category`, `tags` and `note` yourself; delete the `_` fields; and insert the entry into `catalog.json` in name order. Wikidata and Commons are queried from the machine that runs the script, never from a user's browser.

## Categories and tags

Rules for assigning `category` and `tags`, kept here so the taxonomy stays consistent as the catalog grows.

### Principle

- A **category** answers "what kind of place is this?" with one mutually-exclusive choice: a *fundamental kind*, not a sub-type of another, kept at a consistent level of detail. One per entry, required.
- A **tag** is an attribute that is *not* the identity: several can stack on one entry, a tag can apply across categories, and tags are what the filter works on. Optional; every tag belongs to one **dimension**.
- **Sub-feature rule:** a category may not be a sub-type of another category. If X is a kind of Y, X is a tag in Y's dimension, not its own category. A beach is a kind of natural site, so it is a `Beach` tag on `nature`, not a `beach` category.

### Categories

The controlled set (`CATEGORY_VOCAB`):

| Category | What it is |
|---|---|
| `museum` | An institution and its collection (art, history, science). |
| `monument` | A notable built structure or landmark with no more specific category: gates, towers, arches, fountains, statues, memorials. Intentionally broad; the specific kind goes in a Type tag. |
| `ruins` | The surviving remains of an ancient or abandoned site. Names a state more than a type; what it once was and who built it go in tags. |
| `tomb` | A burial monument: mausoleum, necropolis, royal or rock-cut tomb, funerary pyramid. |
| `religious` | A place of worship or sacred site: church, temple, mosque, shrine, monastery. |
| `nature` | A natural site. A broad bucket; the specific feature goes in a Landscape tag. |
| `castle` | A fortification: castle, fort, or citadel. |
| `garden` | A man-made designed outdoor space (garden or park), distinct from wild `nature`. |
| `city` | A settlement visited as a whole, such as a historic town or old town. |
| `palace` | A grand residence, royal or noble. |
| `village` | A small settlement visited as a whole, where `city` would overstate the scale. |

### Choosing between categories

When more than one fits, decide in this order:

- **Condition first, for old sites.** A ruined temple or fort is `ruins`, not `religious`/`castle`. A place of worship still in use is `religious`; once it is mainly a ruin, `ruins`.
- **Identity over current use.** A palace now run as a museum is a `palace`; a fort now a museum is a `castle`. The category is what the place *is*, not how it is used today.
- **Defense vs residence.** A fortified residence is `castle` if the defenses dominate, `palace` if the living quarters do.
- **Part vs whole.** A single landmark inside a historic town is `monument` (or its specific category); the town taken as a whole is `city`.

### Tag dimensions

The controlled set (`TAG_VOCAB`), grouped by dimension:

| Dimension | Applies to | Tags |
|---|---|---|
| Designation | any category | `UNESCO` |
| Civilization | built or historical sites (`ruins`/`monument`/`religious`/`castle`/`palace`/`city`) | `Roman`, `Greek`, `Persian`, `Byzantine`, `Maya`, `Khmer`, ... |
| Landscape | a `nature` site | `Volcano`, `Waterfall`, `Cave`, `Beach` |
| Type | a built site, across categories | `Amphitheatre`, `Theatre`, `Bath`, `Aqueduct`, `Bridge`, `Square`, `Gate`, `Arch`, `Fountain`, `Caravanserai`, `Statue`, `Pyramid`, `Tower` |

Type cuts across the loose categories, so the precise kind stays filterable even when the category is broad: every amphitheatre shares the `Amphitheatre` tag whether it is categorized `ruins` (Colosseum) or `monument` (Verona Arena).

Designation, Landscape, and Type are listed in full; Civilization is illustrative (`TAG_VOCAB` is authoritative). A site can carry several Civilization tags (multiple periods, in build order) or none (modern and natural sites).

### Assignment rules

- Pick the single most specific category that fits.
- Add a shipped category only when it is a distinct, legible kind of place that isn't a sub-type of an existing category. Anything finer, or cross-cutting, is a tag.
- Apply a tag only when the place clearly has that trait. Leaving a tag off is fine and keeps the tags that are present meaningful. Don't force a tag onto a place with no clear one (a fauna park carries no Landscape tag).
- For Civilization, tag the culture that built or defines the place, not its architectural style and not its era. Prefer the specific empire over a religion; don't invent national labels (no "French").
- Add to either vocab deliberately, in the same PR that first uses a new term. CI fails on any category or tag outside its vocab.

## Local additions

Admins curate the per-instance places catalog from the in-app Manage catalog modal, which calls the admin endpoints listed in [api.md](api.md#admin). Promoted places have their visit-only fields (`visited`, `date_visited`, `rating`) stripped on the way in - the catalog describes a place, not a personal visit.

The `CATEGORY_VOCAB` and `TAG_VOCAB` controls cover only the shipped `catalog.json` (the test reads that file). Local additions are not vocab-restricted, so an admin can use any category or tag there.

Local routes and areas have no in-app editor. Write `catalog-routes.local.json` or `catalog-areas.local.json` in `<data_dir>` by hand: a JSON array of entries with the fields under [Route catalog](#route-catalog), in any order. For example:

```json
[{"name": "West Highland Way", "relation": 16287, "country": "United Kingdom"}]
```

The server reads the files on each request, so an edit needs no restart. An entry with a missing or unknown field makes that list fail with an error naming the file.

## Route catalog

`catalog-routes.json` at the repo root lists long-distance routes users can import into their Routes list. An entry names an OpenStreetMap relation and carries hand-written metadata only, so the repo holds no ODbL geometry and browsing the list sends no request anywhere.

- `name` - English/Latin-script display name, also the stored route's name. Required.
- `relation` - the OSM relation ID (`openstreetmap.org/relation/<id>`). For a route OSM splits into stages, use the parent `superroute`. Required.
- `country` - country name in English, as for places. For a route crossing borders, the one it starts in. Required.
- `local_name`, `note` (max 60 chars), `image`, `sources` - as for places.

Keep entries in alphabetical order by `name` and fields in that order; `tests/test_shipped_routes.py` enforces both and fails on any coordinates in the file.

Importing runs on the server (`POST /api/catalog/routes/gpx`, [api.md](api.md)). It asks Overpass (`overpass_url` in [configure.md](configure.md)) for the relation and two levels of child relations, leaves out members with an `alternative`, `excursion`, `approach`, `connection`, `link` or `variant` role, and chains the ways in member order; a gap starts a new track segment. Each line is simplified with Douglas-Peucker at 5 m, doubling the tolerance until the route is under 8,000 points. The client saves the result as an ordinary GPX upload, so it syncs and works offline like any other route. The GPX names OpenStreetMap contributors and the ODbL in its `<copyright>` and links the relation, and the route's notes and source carry the same credit.

Measured on 2026-11-14 against the public Overpass instance, every shipped route fits at the starting 5 m:

| Route | Relation | OSM points | Kept | GPX | Fetch |
|---|---|---|---|---|---|
| Camino Francés | 2163573 | 32,973 | 6,846 | 274 KiB | 37 s |
| Kungsleden | 1657661 | 13,006 | 5,296 | 212 KiB | 33 s |
| GR 20 | 101692 | 9,128 | 3,694 | 144 KiB | 47 s |
| Tour du Mont Blanc | 124456 | 17,033 | 3,047 | 119 KiB | 33 s |
| West Highland Way | 16287 | 6,702 | 1,819 | 73 KiB | 31 s |
| Kjerag Trail | 1661032 | 484 | 89 | 4 KiB | 1 s |
| Preikestolen Trail | 4270259 | 1,302 | 197 | 8 KiB | 1 s |
| Trolltunga Trail | 4270209 | 1,183 | 235 | 10 KiB | 1 s |
| Valldalsleden | 11218584 | 5,925 | 1,586 | 62 KiB | 1 s |

The four Norwegian rows were measured on 2026-12-29.

Local-only mode reads the bundled file, with no local additions, and lists the routes without an import action, since nothing there can fetch the geometry.

## Area catalog

`catalog-areas.json` at the repo root lists national parks and other protected areas users can import into their Areas list. Entries take the same fields, order and rules as the route catalog above, with `relation` naming the area's `boundary` or `multipolygon` relation; `tests/test_shipped_areas.py` runs the same checks on it.

Importing runs on the server (`POST /api/catalog/areas/geometry`, [api.md](api.md)) through the same Overpass endpoint, one import at a time across routes and areas. It asks for the relation alone, since a boundary's child relations are other areas. Ways with the `outer` role, or no role, are joined into closed rings in whatever order and direction OSM stores them, and `inner` rings become holes in the outer ring that holds them; a ring that never closes is left out, as are label nodes and subareas. Each ring is simplified with Douglas-Peucker at 5 m, doubling the tolerance until the area is under 5,000 points, the same budget the Add area form simplifies a file to; a ring that falls under four points is dropped, so small islands go first. The client saves the answer as an ordinary area with `source: "osm"`, which is what credits OpenStreetMap on the area, as for a boundary found with the Add area search, and with the `relation`. An area already on the map is marked as imported when its `relation` or its name matches the entry.

Measured on 2026-11-14 against the public Overpass instance, every shipped area fits at the starting 5 m:

| Area | Relation | OSM points | Kept | Answer | Fetch |
|---|---|---|---|---|---|
| Cairngorms National Park | 9838401 | 8,932 | 3,309 | 77 KiB | 23 s |
| Hardangervidda National Park | 13357364 | 140 | 129 | 3 KiB | 27 s |
| Jotunheimen National Park | 269939 | 181 | 162 | 3 KiB | 26 s |
| Lake District National Park | 287917 | 8,769 | 2,864 | 66 KiB | 37 s |
| Triglav National Park | 2868142 | 3,172 | 2,070 | 48 KiB | 37 s |

The other Norwegian national parks were added on 2026-12-29 and are not in the table. The list and the names were checked against Naturbase, the Norwegian Environment Agency's register (NLOD 2.0). All 43 Norwegian parks in the catalog fit at 5 m, with no open ring and an area within 2% of Naturbase's.

Five of the register's 48 parks are left out because OpenStreetMap maps each as a single way, not a relation, so there is no relation ID to list: Fulufjellet, Gutulia, Indre Wijdefjorden, Sassen-Bünsow Land and Ånderdalen.

National parks and reserves in natural and mixed World Heritage sites in Latin America, Africa, China and India are listed one per relation, so a site with several parks can have several entries. Sites are left out where OpenStreetMap has no relation that covers the park: none was found, its outline does not close or sits in child relations, or it covers only part of the park or a much larger area. Among them are the Okavango Delta (Moremi Game Reserve is in), Lake Malawi, Tassili n'Ajjer and, in China, every site but Jiuzhaigou.

Local-only mode lists the areas without an import action, as for routes.
