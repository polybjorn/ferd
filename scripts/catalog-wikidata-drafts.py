#!/usr/bin/env python3
"""Draft catalog entries for a curated set of places from Wikidata.

Queries a named set, drops the items that miss the inclusion rule in
docs/catalog.md or that catalog.json already holds (matched by English
Wikipedia link, then by name) and writes the rest to catalog-drafts.json for
review, most Wikipedia editions first. Nothing is written to catalog.json: a
person checks each draft's coordinates on the map, writes `category`, `tags`
and `note`, and moves the entry over by hand. Fields starting with `_` are
review hints (why it qualifies, Wikidata item, suggested category and tags,
anything odd) and are dropped on the way into the catalog.

Images come from P18 as 1280 px Commons thumbs, each with `image_credit` from
Commons; an image Commons gives no licence for is left off the draft.

Runs on the maintainer's machine. Wikidata and Commons are queried from here,
never from a user's browser.

  python3 scripts/catalog-wikidata-drafts.py --set unesco [--country Q155] [--limit N] [--out FILE] [catalog.json]
  python3 scripts/catalog-wikidata-drafts.py --set known --country Q20
"""

import argparse
import hashlib
import importlib.util
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPARQL = "https://query.wikidata.org/sparql"
USER_AGENT = "ferd-catalog-drafts/1.0 (https://codefloe.com/polybjorn/ferd)"
THUMB_WIDTH = 1280

_spec = importlib.util.spec_from_file_location("catalog_image_credits", Path(__file__).resolve().parent / "catalog-image-credits.py")
credits = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(credits)

sys.path.insert(0, str(ROOT / "tools"))
from ferd_api import country_code_for

# The inclusion rule's thresholds, in Wikipedia language editions.
EDITIONS = 30
EDITIONS_WITH_HERITAGE = 15

# World Heritage status is recorded as a World Heritage ID (P757), as the
# designation (Q9259) or as "part of" one (Q43113623), rarely all three. An
# end time (P582) marks a delisted site.
WORLD_HERITAGE = """{ ?item p:P757 ?s . ?s ps:P757 [] }
  UNION { VALUES ?d { wd:Q9259 wd:Q43113623 } ?item p:P1435 ?s . ?s ps:P1435 ?d }
  ?s wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
  FILTER NOT EXISTS { ?s pq:P582 [] }"""

# A set is the graph pattern that finds its candidates; the rule then decides.
# `known` counts every Wikimedia site, which is never fewer than the Wikipedia
# editions, and has no answer in time without a country.
SETS = {
  "unesco": {"where": WORLD_HERITAGE + " ?item wikibase:sitelinks ?n . FILTER(?n > 0)", "needs_country": False},
  "known": {"where": f"?item wikibase:sitelinks ?n . FILTER(?n >= {EDITIONS_WITH_HERITAGE})",
            "needs_country": True},
}

# Each query below runs on a batch of items and asks one thing: over a whole
# set, or joined into one, they pass the query service's time limit.
QUERY_BATCH = 200
SMALLEST_BATCH = 50

EDITIONS_QUERY = """SELECT ?item (COUNT(DISTINCT ?a) AS ?editions) WHERE {
  VALUES ?item { %s }
  ?a schema:about ?item ; schema:isPartOf ?wiki . FILTER(STRENDS(STR(?wiki), ".wikipedia.org/"))
} GROUP BY ?item"""

WORLD_QUERY = """SELECT DISTINCT ?item ?world WHERE {
  VALUES ?item { %s }
  """ + WORLD_HERITAGE + """
  BIND("1" AS ?world)
}"""

# Q56556915 is "demolished or destroyed". A dissolution date (P576) is not
# proof of that, since ruins such as Meroë carry one.
STATUS_QUERY = """SELECT DISTINCT ?item ?heritage ?gone ?ended WHERE {
  VALUES ?item { %s }
  { ?item wdt:P1435 ?heritage . FILTER(?heritage NOT IN (wd:Q9259, wd:Q43113623)) }
  UNION { ?item wdt:P5816 wd:Q56556915 . BIND("1" AS ?gone) }
  UNION { ?item wdt:P576 ?ended }
}"""

# Administrative units, settlements, languages and events: each can carry a
# country and coordinates, and none is one visitable site.
NOT_SITE_QUERY = """SELECT DISTINCT ?item ?notSite WHERE {
  VALUES ?item { %s }
  VALUES ?x { wd:Q56061 wd:Q486972 wd:Q34770 wd:Q1656682 }
  ?item wdt:P31 ?c . ?c wdt:P279* ?x
  BIND("1" AS ?notSite)
}"""

QUERY = """SELECT ?item ?name ?coord ?countryLabel ?image ?article ?native ?typeLabel WHERE {
  VALUES ?item { %s }
  ?item rdfs:label ?name . FILTER(LANG(?name) = "en")
  OPTIONAL { ?item wdt:P625 ?coord }
  OPTIONAL { ?item wdt:P17 ?country }
  OPTIONAL { ?item wdt:P18 ?image }
  OPTIONAL { ?item wdt:P1705 ?native }
  OPTIONAL { ?item wdt:P31 ?type }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}"""

# P31 label keywords -> category, first match wins, so the narrower kind is
# listed before the broader one ("national park" before "park"). "protected
# area" is left out: Wikidata types cultural sites with it too. Only ever a
# suggestion: the reviewer writes `category`.
CATEGORY_HINTS = [
  ("museum", "museum"),
  ("archaeological site", "ruins"), ("ruins", "ruins"), ("ancient city", "ruins"),
  ("mausoleum", "tomb"), ("necropolis", "tomb"), ("tomb", "tomb"), ("pyramid", "tomb"), ("cemetery", "tomb"),
  ("castle", "castle"), ("fortress", "castle"), ("fortification", "castle"), ("fort", "castle"), ("citadel", "castle"),
  ("palace", "palace"),
  ("church", "religious"), ("cathedral", "religious"), ("basilica", "religious"), ("mosque", "religious"),
  ("temple", "religious"), ("monastery", "religious"), ("abbey", "religious"), ("shrine", "religious"), ("convent", "religious"),
  ("national park", "nature"), ("nature reserve", "nature"), ("mountain", "nature"),
  ("volcano", "nature"), ("waterfall", "nature"), ("cave", "nature"), ("island", "nature"), ("lake", "nature"),
  ("forest", "nature"), ("desert", "nature"), ("reef", "nature"), ("glacier", "nature"), ("canyon", "nature"),
  ("garden", "garden"), ("park", "garden"),
  ("village", "village"),
  ("historic centre", "city"), ("historic center", "city"), ("old town", "city"), ("city", "city"), ("town", "city"),
  ("monument", "monument"), ("tower", "monument"), ("bridge", "monument"), ("statue", "monument"), ("gate", "monument"),
]

# Draft field order: the catalog's own order, then the review hints.
FIELD_ORDER = ["name", "lat", "lon", "country", "local_name", "image", "image_credit", "wikidata", "sources"]

POINT = re.compile(r"^Point\(\s*(-?[0-9.]+)\s+(-?[0-9.]+)\s*\)$")


def parse_point(wkt):
  """Return (lat, lon) rounded to 5 decimals from a WKT Point, or None."""
  m = POINT.match(wkt or "")
  if not m:
    return None
  lon, lat = float(m.group(1)), float(m.group(2))
  return round(lat, 5), round(lon, 5)


def commons_name(file_path_url):
  """Return the Commons file name a P18 Special:FilePath URL names."""
  tail = urllib.parse.urlparse(file_path_url or "").path.rsplit("/", 1)[-1]
  return urllib.parse.unquote(tail).replace(" ", "_")


def _commons_path(name):
  name = name.replace(" ", "_")
  h = hashlib.md5(name.encode("utf-8")).hexdigest()
  return f"{h[0]}/{h[:2]}", urllib.parse.quote(name, safe=""), name


def thumb_url(name, width=THUMB_WIDTH):
  """Build the upload.wikimedia.org thumb URL for a Commons file name."""
  hashed, q, name = _commons_path(name)
  thumb = q + ".png" if name.lower().endswith((".svg", ".tif", ".tiff")) else q
  return f"https://upload.wikimedia.org/wikipedia/commons/thumb/{hashed}/{q}/{width}px-{thumb}"


def original_url(name):
  """Build the upload.wikimedia.org URL of a Commons file itself."""
  hashed, q, _ = _commons_path(name)
  return f"https://upload.wikimedia.org/wikipedia/commons/{hashed}/{q}"


def wiki_key(url):
  """Normalise a Wikipedia article URL so encoded and plain forms compare equal."""
  p = urllib.parse.urlparse(url or "")
  host = p.netloc.lower()
  if not host.endswith(".wikipedia.org") or not p.path.startswith("/wiki/"):
    return None
  title = urllib.parse.unquote(p.path[len("/wiki/"):]).replace(" ", "_")
  return f"{host}/{title}" if title else None


def suggest_category(types):
  """Suggest a category from P31 labels, or None."""
  labels = [t.lower() for t in types]
  for word, category in CATEGORY_HINTS:
    pattern = re.compile(r"\b" + re.escape(word) + r"\b")
    if any(pattern.search(label) for label in labels):
      return category
  return None


def _first(values):
  return values[0] if values else None


def group_rows(bindings):
  """Collapse SPARQL result rows into one dict of value lists per item, in first-seen order."""
  items = {}
  for row in bindings:
    item = row["item"]["value"]
    acc = items.setdefault(item, {"item": item, "name": [], "coord": [], "countryLabel": [], "image": [], "article": [], "native": [], "typeLabel": [],
                                  "editions": [], "world": [], "heritage": [], "gone": [], "ended": [], "notSite": []})
    for key in acc:
      if key == "item" or key not in row:
        continue
      value = row[key]["value"]
      if value not in acc[key]:
        acc[key].append(value)
  return list(items.values())


def qualifies(item):
  """Return why an item passes the inclusion rule in docs/catalog.md, or None.

  A place on an official national visitor list qualifies too, but Wikidata
  does not hold those lists."""
  editions = int(_first(item["editions"]) or 0)
  if not editions or item["gone"]:
    return None
  if item["world"]:
    return "World Heritage"
  if item["notSite"]:
    return None
  if editions >= EDITIONS:
    return f"{editions} Wikipedia editions"
  if item["heritage"] and editions >= EDITIONS_WITH_HERITAGE:
    return f"{editions} Wikipedia editions and a heritage designation"
  return None


def build_draft(item, why):
  """Turn one grouped item into a draft entry, or None when it has no usable coordinates."""
  points = [p for p in (parse_point(c) for c in item["coord"]) if p]
  if not points:
    return None
  name = item["name"][0]
  review = []
  if len(points) > 1:
    review.append(f"{len(points)} coordinates on Wikidata, took the first")
  countries = sorted(item["countryLabel"])
  if len(countries) > 1:
    review.append("several countries: " + ", ".join(countries))
  draft = {"name": name, "lat": points[0][0], "lon": points[0][1]}
  if countries:
    draft["country"] = countries[0]
  else:
    review.append("no country on Wikidata")
  if item["ended"]:
    review.append("has an end date on Wikidata, check that it still stands")
  if any("national park" in t.lower() for t in item["typeLabel"]):
    review.append("national park, belongs in catalog-areas.json")
  native = _first(item["native"])
  if native and native != name:
    draft["local_name"] = native
  image = _first(item["image"])
  if image:
    draft["image"] = thumb_url(commons_name(image))
  draft["wikidata"] = item["item"].rsplit("/", 1)[-1]
  article = _first(item["article"])
  if article:
    draft["sources"] = [article]
  else:
    review.append("no English Wikipedia article, link another edition")
  draft["_qualifies"] = why
  draft["_editions"] = int(_first(item["editions"]))
  category = suggest_category(item["typeLabel"])
  if category:
    draft["_suggested_category"] = category
  if item["world"]:
    draft["_suggested_tags"] = ["UNESCO"]
  if item["typeLabel"]:
    draft["_instance_of"] = item["typeLabel"]
  if review:
    draft["_review"] = review
  return draft


def known_keys(catalog):
  """Wikidata IDs, Wikipedia keys and casefolded names of the entries catalog.json holds."""
  ids, links, names = set(), set(), set()
  for e in catalog:
    names.add(e["name"].casefold())
    if e.get("wikidata"):
      ids.add(e["wikidata"])
    for url in e.get("sources", []):
      key = wiki_key(url)
      if key:
        links.add(key)
  return ids, links, names


def is_known(draft, ids, links, names):
  """True when catalog.json already holds the draft's place: same Wikidata ID, Wikipedia link or name."""
  if draft.get("wikidata") in ids:
    return True
  if any(wiki_key(u) in links for u in draft.get("sources", [])):
    return True
  return draft["name"].casefold() in names


class RateLimited(Exception):
  """Wikidata or Commons answered 429; `wait` is its Retry-After in seconds, or None."""

  def __init__(self, wait):
    super().__init__(wait)
    self.wait = wait


def get_json(req, timeout):
  # The query service counts a request made while it throttles as a new
  # offence and pushes the limit further out, so a 429 ends the run.
  try:
    with urllib.request.urlopen(req, timeout=timeout) as resp:
      return json.load(resp)
  except urllib.error.HTTPError as err:
    if err.code != 429:
      raise
    wait = err.headers.get("Retry-After", "") if err.headers else ""
    raise RateLimited(int(wait) if wait.isdigit() else None) from None


def fetch_image_info(names):
  """Map each Commons file name to (extmetadata, pixel width) for one batch."""
  params = {
    "action": "query", "format": "json", "formatversion": "2",
    "prop": "imageinfo", "iiprop": "extmetadata|size",
    "iiextmetadatafilter": "Artist|LicenseShortName",
    "titles": "|".join("File:" + n for n in names),
  }
  req = urllib.request.Request(credits.API + "?" + urllib.parse.urlencode(params), headers={"User-Agent": USER_AGENT})
  doc = get_json(req, 30)
  q = doc.get("query", {})
  back = {n["to"]: n["from"] for n in q.get("normalized", [])}
  out = {}
  for page in q.get("pages", []):
    title = back.get(page.get("title"), page.get("title", ""))
    info = page.get("imageinfo") or []
    if info:
      out[title[len("File:"):]] = (info[0].get("extmetadata", {}), info[0].get("width"))
  return out


def attach_credits(drafts, fetch=fetch_image_info, pause=1.0):
  """Give every drafted image its `image_credit`; drop an image Commons gives no licence for.

  A file narrower than the thumb width keeps its original URL, since Commons
  will not scale an image up."""
  todo = {}
  for d in drafts:
    name = credits.commons_file(d.get("image"))
    if name:
      todo.setdefault(name, []).append(d)
  names = list(todo)
  for start in range(0, len(names), credits.BATCH):
    chunk = names[start:start + credits.BATCH]
    info = fetch(chunk)
    for n in chunk:
      meta, width = info.get(n, ({}, None))
      credit = credits.credit_from_extmetadata(meta)
      for d in todo[n]:
        if credit is None:
          del d["image"]
          d.setdefault("_review", []).append(f"image {n} dropped: no licence on Commons")
          continue
        if width and width < THUMB_WIDTH:
          d["image"] = original_url(n)
        d["image_credit"] = credit
        ordered = sorted(d.items(), key=lambda kv: FIELD_ORDER.index(kv[0]) if kv[0] in FIELD_ORDER else len(FIELD_ORDER))
        d.clear()
        d.update(ordered)
    if pause and start + credits.BATCH < len(names):
      time.sleep(pause)


def run_query(query):
  req = urllib.request.Request(
    SPARQL, data=urllib.parse.urlencode({"query": query, "format": "json"}).encode(),
    headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"})
  return get_json(req, 120)["results"]["bindings"]


def fetch_set(set_name, country=None, query=run_query):
  """Return the rows of every query for a set's candidates, for group_rows to merge.

  Items without a Wikipedia article are dropped after the first batch query."""
  where = (f"?item wdt:P17 wd:{country} . " if country else "") + SETS[set_name]["where"]
  ids = [row["item"]["value"].rsplit("/", 1)[-1] for row in query(f"SELECT DISTINCT ?item WHERE {{ {where} }}")]

  def ask(template, items):
    try:
      return query(template % " ".join("wd:" + i for i in items))
    except urllib.error.HTTPError as err:
      # The service answers a query that ran out of time with a 5xx, and
      # half the items often fit.
      if err.code < 500 or len(items) <= SMALLEST_BATCH:
        raise
      half = len(items) // 2
      return ask(template, items[:half]) + ask(template, items[half:])

  def batches(template, items):
    rows = []
    for start in range(0, len(items), QUERY_BATCH):
      rows += ask(template, items[start:start + QUERY_BATCH])
    return rows

  editions = batches(EDITIONS_QUERY, ids)
  ids = [row["item"]["value"].rsplit("/", 1)[-1] for row in editions]
  rows = editions
  for template in (WORLD_QUERY, STATUS_QUERY, NOT_SITE_QUERY, QUERY):
    rows = rows + batches(template, ids)
  return rows


def draft_set(bindings, catalog, limit=None):
  """Build drafts from SPARQL rows, minus what misses the rule or catalog.json holds.

  Returns (drafts, counts) where counts says how many were skipped and why."""
  ids, links, names = known_keys(catalog)
  # Wikidata's label can differ from the name the catalog uses, such as
  # "People's Republic of China".
  spelling = {country_code_for(e["country"]): e["country"] for e in catalog if e.get("country")}
  drafts, seen = [], set()
  counts = {"rule": 0, "known": 0, "no_coordinates": 0, "duplicate_name": 0}
  for item in group_rows(bindings):
    why = qualifies(item)
    if why is None or not item["name"]:
      counts["rule"] += 1
      continue
    draft = build_draft(item, why)
    if draft is None:
      counts["no_coordinates"] += 1
      continue
    if "country" in draft:
      code = country_code_for(draft["country"])
      if code:
        draft["country"] = spelling.get(code, draft["country"])
      else:
        draft.setdefault("_review", []).append("country name not recognised")
    if is_known(draft, ids, links, names):
      counts["known"] += 1
      continue
    if draft["name"].casefold() in seen:
      counts["duplicate_name"] += 1
      continue
    seen.add(draft["name"].casefold())
    drafts.append(draft)
  drafts.sort(key=lambda d: (-d["_editions"], d["name"].casefold()))
  if limit is not None:
    drafts = drafts[:limit]
  return drafts, counts


def main():
  ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
  ap.add_argument("catalog", nargs="?", default=str(ROOT / "catalog.json"))
  ap.add_argument("--set", required=True, choices=sorted(SETS), help="which curated set to draft")
  ap.add_argument("--limit", type=int, help="draft at most this many entries, most Wikipedia editions first")
  ap.add_argument("--country", metavar="QID", help="only items in this country, as a Wikidata ID (Q20 is Norway); required by --set known")
  ap.add_argument("--out", default=str(ROOT / "catalog-drafts.json"), help="where to write the drafts")
  args = ap.parse_args()
  if args.country and not re.fullmatch(r"Q[1-9][0-9]*", args.country):
    ap.error("--country takes a Wikidata ID such as Q20")
  if SETS[args.set]["needs_country"] and not args.country:
    ap.error(f"--set {args.set} needs --country")

  catalog = json.loads(Path(args.catalog).read_text(encoding="utf-8"))
  try:
    drafts, counts = draft_set(fetch_set(args.set, args.country), catalog, args.limit)
    attach_credits(drafts)
  except RateLimited as err:
    wait = f" for {err.wait} s" if err.wait else ""
    print(f"Wikidata is rate-limiting this address{wait}. Every request before then extends the limit, "
          "so wait it out before running again.", file=sys.stderr)
    return 2
  Path(args.out).write_text(json.dumps(drafts, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
  print(f"{len(drafts)} drafts written to {args.out}; skipped {counts['rule']} outside the rule, "
        f"{counts['known']} already in the catalog, "
        f"{counts['no_coordinates']} without coordinates, {counts['duplicate_name']} sharing a name", file=sys.stderr)
  return 0


if __name__ == "__main__":
  sys.exit(main())
