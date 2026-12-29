import { GPX_NS, TRACK_COLORS } from '../core.js';
import { gpxUrlFor } from '../server.js';
import { TOPO_CREDITS, fetchGpxText } from '../map/index.js';
import { getRoutePictures } from '../prefs.js';
import { parseXml, trustedHtml } from '../trusted-types.js';
import { html, useEffect, usePageVisit, useRef, useState } from '../view.js';

// Split a GPX into separate point arrays, one per track segment (and per
// track when a track has no <trkseg>). Keeping segments apart stops the
// picture from drawing a straight line between disjoint paths. `trackOf` names
// the track each segment belongs to, which decides its color.
/** @param {string} text */
function gpxSegments(text) {
  const doc = parseXml(text, 'text/xml');
  const tags = function(/** @type {Document | Element} */ parent, /** @type {string} */ name) {
    let els = parent.getElementsByTagNameNS(GPX_NS, name);
    if (!els.length) els = parent.getElementsByTagName(name);
    return els;
  };
  const readPts = function(/** @type {Element} */ parent) {
    const arr = [];
    const pts = tags(parent, 'trkpt');
    for (let i = 0; i < pts.length; i++) {
      const lat = parseFloat(pts[i].getAttribute('lat') || '');
      const lon = parseFloat(pts[i].getAttribute('lon') || '');
      if (Number.isFinite(lat) && Number.isFinite(lon)) arr.push({ lat, lon });
    }
    return arr;
  };
  /** @type {{ lat: number, lon: number }[][]} */
  const segments = [];
  /** @type {number[]} */
  const trackOf = [];
  const trks = tags(doc, 'trk');
  for (let i = 0; i < trks.length; i++) {
    const segs = tags(trks[i], 'trkseg');
    if (segs.length) {
      for (let j = 0; j < segs.length; j++) {
        const arr = readPts(segs[j]);
        if (arr.length) { segments.push(arr); trackOf.push(i); }
      }
    } else {
      const arr = readPts(trks[i]);
      if (arr.length) { segments.push(arr); trackOf.push(i); }
    }
  }
  return { segments, trackOf };
}

/** A GPX track's length in metres, along the ground. @param {string} text */
export function trackLength(text) {
  const rad = Math.PI / 180;
  let sum = 0;
  for (const pts of gpxSegments(text).segments) {
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
        + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
      sum += 2 * 6371000 * Math.asin(Math.sqrt(h));
    }
  }
  return sum;
}

// ROUTE-PICTURE-BEGIN (tests/js/route-picture.test.js runs this block)
// Positions are fractions of the Web Mercator world, 0 to 1 from its top left
// corner, which is how the map tiles are cut.
const MAX_LAT = 85.0511;
/** @param {{ lat: number, lon: number }} p */
function worldPoint(p) {
  const s = Math.sin(Math.max(-MAX_LAT, Math.min(MAX_LAT, p.lat)) * Math.PI / 180);
  return { x: (p.lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}

/**
 * A track's outline as an SVG path, its longer side 1000 units, with where it
 * lies in the world, or null for a track with nothing to draw. Each segment is
 * its own subpath, and `parts` holds the same line split by track.
 * @param {{ lat: number, lon: number }[][]} segments @param {number[]} [trackOf] the track of each segment
 */
function trackOutline(segments, trackOf = []) {
  const world = segments.map(seg => seg.map(worldPoint));
  const all = world.flat();
  if (all.length < 2) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of all) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const unit = Math.max(maxX - minX, maxY - minY, 1e-9) / 1000;
  const at = (/** @type {{ x: number, y: number }} */ p) => [(p.x - minX) / unit, (p.y - minY) / unit];
  /** @type {Map<number, string>} */
  const byTrack = new Map();
  world.forEach((seg, k) => {
    let d = '', lastX = NaN, lastY = NaN;
    seg.forEach((p, i) => {
      const [x, y] = at(p);
      // Points under a unit apart are finer than a card can show, and a
      // recorded track has thousands of them.
      if (i > 0 && i < seg.length - 1 && Math.hypot(x - lastX, y - lastY) < 1) return;
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      lastX = x; lastY = y;
    });
    const track = trackOf[k] || 0;
    byTrack.set(track, (byTrack.get(track) || '') + d);
  });
  const parts = [...byTrack].map(([track, d]) => ({ track, d }));
  // The shortest line there is: its round ends make a dot that keeps its size.
  const dot = (/** @type {{ x: number, y: number }} */ p) => {
    const [x, y] = at(p);
    return `M${x.toFixed(1)} ${y.toFixed(1)}h.01`;
  };
  return { d: parts.map(part => part.d).join(''), parts, start: dot(all[0]), end: dot(all[all.length - 1]), x: minX, y: minY, w: maxX - minX, h: maxY - minY, unit };
}

// Height over width, as lists.css sets it, and the free edge as a share of the
// width. A map needs more edge than the bare line, for the wider line and the
// dots at its ends.
const FRAMES = /** @type {Record<string, { ratio: number, mapEdge: number, lineEdge: number }>} */ ({
  gallery: { ratio: 9 / 16, mapEdge: 0.07, lineEdge: 0.02 },
  compact: { ratio: 10 / 16, mapEdge: 0.09, lineEdge: 0.067 },
});
// About 500 m across in Norway. A shorter walk keeps some map around it.
const CLOSEST = 40000;

/**
 * The part of the world a picture shows: its top left corner, and how many
 * picture widths the whole world would take.
 * @param {{ x: number, y: number, w: number, h: number }} o @param {string} view @param {boolean} onMap
 */
function pictureFrame(o, view, onMap) {
  const { ratio, mapEdge, lineEdge } = FRAMES[view] || FRAMES.compact;
  const edge = onMap ? mapEdge : lineEdge;
  const scale = Math.min((1 - 2 * edge) / o.w, (ratio - 2 * edge) / o.h, onMap ? CLOSEST : 1e9);
  return { scale, ratio, left: o.x + o.w / 2 - 0.5 / scale, top: o.y + o.h / 2 - ratio / 2 / scale };
}

const TILE_PX = 256;
const MAX_ZOOM = 17;
/** The zoom whose tiles come closest to their own size. @param {number} scale @param {number} width the picture's, in CSS pixels */
function tileZoom(scale, width) {
  return Math.max(1, Math.min(MAX_ZOOM, Math.round(Math.log2(scale * width / TILE_PX))));
}

/**
 * The tiles that cover a picture, placed in percent of it.
 * @param {ReturnType<typeof pictureFrame>} frame @param {number} z
 */
function pictureTiles({ scale, ratio, left, top }, z) {
  const n = 2 ** z;
  const size = scale / n * 100;
  // A hair wider than its place, so no seam shows between two tiles.
  const side = size + 0.15;
  const tiles = [];
  for (let y = Math.max(0, Math.floor(top * n)); y <= Math.min(n - 1, Math.floor((top + ratio / scale) * n)); y++) {
    for (let x = Math.floor(left * n); x <= Math.floor((left + 1 / scale) * n); x++) {
      const col = ((x % n) + n) % n;
      // The subdomain Leaflet picks, so a tile the map has fetched is reused.
      const host = 'abc'[Math.abs(col + y) % 3];
      tiles.push({
        src: `https://${host}.tile.opentopomap.org/${z}/${col}/${y}.png`,
        style: {
          left: `${(x / n - left) * scale * 100}%`, top: `${(y / n - top) * scale / ratio * 100}%`,
          width: `${side}%`, height: `${side / ratio}%`,
        },
      });
    }
  }
  return tiles;
}
// ROUTE-PICTURE-END

// How long a card stays near the screen before its map loads, so scrolling
// past a long list asks the tile server for nothing.
const SETTLE_MS = 200;
const WIDEST = 512;

/**
 * A route's track over a map, or alone, in place of a photo. A route of
 * several tracks has the colors its own page gives them. The line is an SVG, so it keeps its width whatever size the view gives the picture.
 * @param {{ file: string, className: string, view: string }} props
 */
export function RouteThumb({ file, className, view }) {
  // The setting may have changed since the page was last shown.
  usePageVisit();
  const style = getRoutePictures();
  const onMap = style !== 'line';
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [outline, setOutline] = useState(/** @type {ReturnType<typeof trackOutline>} */ (null));
  // Coarsest first. A sharper set goes on top, so the picture has a map while
  // that loads, and a smaller picture keeps the tiles it has.
  const zooms = useRef(/** @type {number[]} */ ([]));
  // 0 until the card has been near the screen.
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!file) return undefined;
    let live = true;
    fetchGpxText(gpxUrlFor(file)).then((/** @type {string} */ text) => {
      if (!live) return;
      zooms.current = [];
      const { segments, trackOf } = gpxSegments(text);
      setOutline(trackOutline(segments, trackOf));
    }).catch(() => { /* leave the empty box */ });
    return () => { live = false; };
  }, [file]);
  useEffect(() => {
    if (!onMap || !box.current) return undefined;
    let timer = 0;
    // The lists scroll in a box of their own, which only scrollMargin reaches.
    const options = /** @type {IntersectionObserverInit} */ ({ rootMargin: '200px', scrollMargin: '200px' });
    const seen = new IntersectionObserver(entries => {
      const last = entries[entries.length - 1];
      clearTimeout(timer);
      if (!last.isIntersecting) return;
      timer = window.setTimeout(() => {
        seen.disconnect();
        setWidth((/** @type {number} */ w) => Math.max(w, Math.min(WIDEST, last.boundingClientRect.width)));
      }, SETTLE_MS);
    }, options);
    seen.observe(box.current);
    return () => { clearTimeout(timer); seen.disconnect(); };
  }, [onMap, view]);

  const frame = outline && pictureFrame(outline, view, onMap);
  const zoom = frame && onMap && width ? tileZoom(frame.scale, width) : 0;
  if (zoom && zooms.current.every((/** @type {number} */ z) => z < zoom)) zooms.current.push(zoom);

  /** @type {ReturnType<typeof pictureTiles>} */
  const tiles = frame ? zooms.current.flatMap((/** @type {number} */ z) => pictureTiles(frame, z)) : [];
  const px = 160;
  const place = outline && frame
    ? `translate(${(outline.x - frame.left) * frame.scale * px} ${(outline.y - frame.top) * frame.scale * px}) scale(${outline.unit * frame.scale * px})` : '';
  return html`<div class=${className + ' route-thumb'} data-view=${view} data-pictures=${style} ref=${box} aria-hidden="true">
    ${frame && zoom > 0 && html`<div class="route-tiles">
      ${tiles.map(tile => html`<img key=${tile.src} src=${tile.src} style=${tile.style}
        alt="" decoding="async" fetchpriority="low" draggable=${false}
        onError=${(/** @type {Event} */ e) => { /** @type {HTMLElement} */ (e.currentTarget).hidden = true; }} />`)}
    </div>`}
    ${outline && frame && html`<svg viewBox=${`0 0 ${px} ${px * frame.ratio}`} preserveAspectRatio="none">
      <g transform=${place}>
        ${onMap && html`<path class="route-casing" d=${outline.d} />`}
        ${outline.parts.map((/** @type {{ track: number, d: string }} */ { track, d }) => html`<path key=${track} class="route-line" d=${d}
          style=${outline.parts.length > 1 ? { '--route-line': TRACK_COLORS[track % TRACK_COLORS.length] } : undefined} />`)}
        ${onMap && html`<path class="route-dot-edge" d=${outline.end} /><path class="route-dot route-end" d=${outline.end} />
          <path class="route-dot-edge" d=${outline.start} /><path class="route-dot route-start" d=${outline.start} />`}
      </g>
    </svg>`}
  </div>`;
}

/** The credit the map pictures owe, for the foot of a list that shows them. */
export function RoutePictureCredit() {
  usePageVisit();
  if (getRoutePictures() === 'line') return null;
  return html`<p class="route-credit" dangerouslySetInnerHTML=${{ __html: trustedHtml(TOPO_CREDITS.join(', ')) }}></p>`;
}
