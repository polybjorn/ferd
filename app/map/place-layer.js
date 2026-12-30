import { colourClass, coveredLeft, reduceMotion, setMapHash, state } from '../core.js';
import { rideZoomAnim } from './map-layers.js';

// WebKit frees a removed canvas's backing store lazily and caps the total, so
// a run of zooms with hundreds of gliders could exhaust it; a zero size frees
// the store at once.
/** @param {HTMLCanvasElement} el */
function dropCanvas(el) {
  el.width = el.height = 0;
  el.remove();
}
import { getClusterPlaces, placesEnabled, routesEnabled } from '../prefs.js';
import { applyAreaFilters, MAP_FADE_MS, revealArea } from './area-layer.js';
import { goToPlace, goToRoute, MARK_HALO, openPlacePopup, placeCardOpen, placeMarkerRadius } from './map-actions.js';
import { focusHash } from '../router.js';
import { getMarkerSize, getPinStyle } from '../theme.js';
import { bindSearchKeys } from './search-keys.js';
import { html, renderFresh } from '../view.js';
import { t } from '../i18n.js';
import { countryShown } from '../countries.js';

/** @typedef {import('./route-layer.js').LeafletMap} LeafletMap */
/** @typedef {import('../core.js').Place} Place */
/** @typedef {import('../core.js').Area} Area */
/** @typedef {import('../core.js').ManifestRoute} ManifestRoute */
/** @typedef {{ x: number, y: number }} Pt */
// A supercluster feature: a cluster carries cluster_id and point_count, a
// single place carries the place itself.
/** @typedef {{ type: string, geometry: { type: string, coordinates: number[] }, properties: { place?: Place, cluster?: boolean, cluster_id?: number, point_count?: number, _idx?: number } }} PlaceFeature */
/** @typedef {{ places: Place[], areas: Area[], routes: Array<{ route: ManifestRoute, region: string }> }} SearchMatches */
/** @typedef {{ type: string, name?: string, id?: string, key?: string }} RecentPick */

/** @typedef {{ halo: string, edge: string, cluster: string, clusterText: string }} MapInk */

const HALO = MARK_HALO;
const PLANNED_TINT = 0.3;
// Past this many marks a zoom scales the canvas instead of gliding each mark,
// since every glider is its own canvas and layer.
const GLIDE_LIMIT = 300;

// Read once per frame rather than per mark: getComputedStyle forces style
// work, and a frame can draw hundreds of marks.
/** @returns {MapInk} */
function mapInk() {
  const cs = getComputedStyle(document.documentElement);
  const v = (/** @type {string} */ name, /** @type {string} */ fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    halo: v('--map-mark-halo', '#ffffff'),
    edge: v('--map-mark-edge', 'rgba(0, 0, 0, 0.55)'),
    cluster: v('--accent', '#8fc4d3'),
    clusterText: v('--fab-text', '#2e3440'),
  };
}
// A hairline rather than a blurred shadow outlines the halo: canvas blur made
// a frame about four times slower to draw, and a pinch zoom redraws every
// frame. All of a mark's halo shapes go into one path first, so the hairline
// traces their union instead of crossing where a stem meets its head.
/** @param {CanvasRenderingContext2D} ctx @param {MapInk} ink */
function paintHalo(ctx, ink) {
  ctx.strokeStyle = ink.edge;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = ink.halo;
  ctx.fill();
}
/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} r */
function discPath(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, 2 * Math.PI);
}
// Wound clockwise like arc() and rect(), so the nonzero fill joins them.
/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y1 @param {number} y2 @param {number} hw */
function stemPath(ctx, x, y1, y2, hw) {
  ctx.moveTo(x - hw, y1);
  ctx.lineTo(x + hw, y1);
  ctx.lineTo(x + hw, y2);
  ctx.arc(x, y2, hw, 0, Math.PI);
  ctx.closePath();
}
/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y1 @param {number} y2 @param {number} width @param {string} color */
function stem(ctx, x, y1, y2, width, color) {
  ctx.beginPath();
  ctx.moveTo(x, y1);
  ctx.lineTo(x, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
// The ring sits inside the radius, so a planned mark is as wide as a visited one.
/** @param {CanvasRenderingContext2D} ctx @param {Pt} pt @param {number} r @param {boolean} visited @param {string} color @param {string} tint */
function ringHead(ctx, pt, r, visited, color, tint) {
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, r, 0, 2 * Math.PI);
  ctx.fillStyle = visited ? color : tint;
  ctx.fill();
  if (visited) return;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, r - 1.25, 0, 2 * Math.PI);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

// Canvas-rendered place layer. Owns clustering via supercluster, draws
// all places and clusters to a single <canvas>, hit-tests clicks and
// hovers. Replaces the L.markerClusterGroup + L.marker DOM model so
// pinch-zoom doesn't pay per-element compositing cost.
/** @param {number} count */
function clusterDiscRadius(count) {
  return count >= 100 ? 22 : count >= 10 ? 18 : 15;
}

// The shapes _drawCluster and _drawMarker paint, halo included, measured from
// the mark's point.
/** @param {PlaceFeature} f @param {number} dx @param {number} dy @param {number} size @param {string} style */
function markCovers(f, dx, dy, size, style) {
  if (f.properties.cluster) return Math.hypot(dx, dy) <= clusterDiscRadius(f.properties.point_count || 0) + HALO;
  if (style === 'tag') {
    const pole = 0.75 + HALO;
    const flag = dx >= -pole && dx <= size + HALO && dy >= -HALO && dy <= size * 0.55 + HALO;
    return flag || (Math.abs(dx) <= pole && dy >= 0 && dy <= size * 1.1 + pole);
  }
  if (style === 'pin' && Math.abs(dx) <= 1 + HALO && dy >= 0 && dy <= size + 1 + HALO) return true;
  return Math.hypot(dx, dy) <= placeMarkerRadius(size) + HALO;
}

// Groups draw over single places, since a group stands for more of them and
// its count is what a reader looks for.
/** @param {PlaceFeature[]} features */
function clustersOnTop(features) {
  return features.filter(f => !f.properties.cluster).concat(features.filter(f => f.properties.cluster));
}

// The topmost mark under the point wins, so a tap on a group never opens a
// place it covers. A tap that misses every mark goes to the nearest one in
// reach, which keeps a small mark easy to hit with a finger.
/**
 * @param {PlaceFeature[]} features in draw order
 * @param {(f: PlaceFeature) => Pt} at
 * @param {Pt} point
 * @param {number} size
 * @param {string} style
 * @param {number} reach
 * @returns {PlaceFeature | null}
 */
function pickMark(features, at, point, size, style, reach) {
  let best = null;
  let bestDist = Infinity;
  for (let i = features.length - 1; i >= 0; i--) {
    const f = features[i];
    const pt = at(f);
    const dx = point.x - pt.x;
    const dy = point.y - pt.y;
    if (markCovers(f, dx, dy, size, style)) return f;
    const r = f.properties.cluster ? reach * 1.6 : reach;
    const distSq = dx * dx + dy * dy;
    if (distSq <= r * r && distSq < bestDist) {
      best = f;
      bestDist = distSq;
    }
  }
  return best;
}

class PlaceCanvasLayer extends L.Layer {
  static defaultOptions = {
    pane: 'placeCanvasPane',
    clusterRadius: 40,
    clickHitRadius: 14,
  };

  /** @param {any} [options] */
  constructor(options) {
    super();
    L.Util.setOptions(this, options);
    /** @type {Place[]} */
    this._places = [];
    /** @type {any} */
    this._supercluster = null;
    this._visibleFeatures = null;
    this._useClusters = true;
    this._fadeAlpha = 1;
  }

  /** @param {Place[] | null} places */
  setPlaces(places) {
    this._fadingPlaceId = null;
    this._places = (places || []).slice();
    this._rebuildIndex();
    this._redraw();
    return this;
  }

  /** @param {boolean} useClusters */
  setUseClusters(useClusters) {
    if (this._useClusters === useClusters) return this;
    this._useClusters = useClusters;
    this._rebuildIndex();
    this._redraw();
    return this;
  }

  redraw() { this._redraw(); return this; }

  // The pin stays at the end of the fade until setPlaces drops it. The timer,
  // not the frames, ends the wait: a hidden tab gets no frames.
  /** @param {Place} place @returns {Promise<void>} */
  fadeOutPlace(place) {
    const shown = (this._visibleFeatures || []).some((/** @type {PlaceFeature} */ f) => !f.properties.cluster && /** @type {Place} */ (f.properties.place).id === place.id);
    if (!shown || reduceMotion()) return Promise.resolve();
    return new Promise(resolve => {
      const start = performance.now();
      this._fadingPlaceId = place.id;
      this._fadeAlpha = 1;
      const step = (/** @type {number} */ now) => {
        if (this._fadingPlaceId !== place.id) return;
        this._fadeAlpha = Math.min(1, Math.max(0, 1 - (now - start) / MAP_FADE_MS));
        this._redraw();
        if (this._fadeAlpha > 0) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(resolve, MAP_FADE_MS);
    });
  }

  // Open a popup at the given place. If currently clustered, zoom in
  // first via supercluster's expansion zoom so the popup makes sense.
  /** @param {Place} place @param {() => void} [onShown] */
  revealPlace(place, onShown) {
    const map = this._map;
    if (!map) return;
    const zoom = Math.floor(map.getZoom());
    let targetZoom = Math.max(zoom, 12);
    if (this._supercluster && this._useClusters) {
      const features = this._getCurrentFeatures();
      for (const f of features) {
        if (!f.properties.cluster) continue;
        const id = f.properties.cluster_id;
        try {
          const leaves = this._supercluster.getLeaves(id, Infinity);
          if (leaves.some((/** @type {PlaceFeature} */ l) => l.properties.place === place
              || /** @type {Place} */ (l.properties.place).name === place.name)) {
            targetZoom = Math.min(map.getMaxZoom() || 18,
              this._supercluster.getClusterExpansionZoom(id));
            break;
          }
        } catch (_) { /* ignore */ }
      }
    }
    const open = () => {
      openPlacePopup(map, place);
      if (typeof onShown === 'function') onShown();
    };
    if (Math.floor(map.getZoom()) !== targetZoom) {
      map.once('moveend', open);
      map.setView(clearCentre(map, place, targetZoom), targetZoom);
    } else {
      const centre = clearCentre(map, place, targetZoom);
      // Leaflet rounds a fraction of a pixel up to a move, and any move sends
      // the phone's bar away (bar-motion.js).
      const off = map.latLngToContainerPoint(centre).distanceTo(map.getSize().divideBy(2));
      if (off >= 1) map.setView(centre, targetZoom);
      setTimeout(open, 60);
    }
  }

  /** @param {LeafletMap} map */
  onAdd(map) {
    this._map = map;
    if (!map.getPane(this.options.pane)) {
      const p = map.createPane(this.options.pane);
      p.style.zIndex = 450; // above tile pane (200), below marker pane (600)
    }
    this._canvas = L.DomUtil.create('canvas',
      'place-canvas-layer',
      map.getPane(this.options.pane));
    // setTransform math (offset + scale) assumes a top-left transform
    // origin; default of 50% 50% would scale around the canvas center
    // and miscalculate every pin position during pinch/zoom.
    this._canvas.style.transformOrigin = '0 0';
    // Canvas sits above the SVG overlay pane (zIndex 450 vs 400) so it
    // would swallow clicks intended for route polylines underneath.
    // Hit detection happens against map clicks in _onClick, not the
    // canvas itself, so pointer events on the canvas are unnecessary.
    this._canvas.style.pointerEvents = 'none';
    this._sizeCanvas();
    // Pinch and pan fire 'move' continuously and we redraw each frame at the
    // current zoom (pins at fixed size, positions track). An animated zoom
    // fires no 'move' until it ends: _glide moves the marks on its transition.
    // A drag during that zoom does fire it, and moves the canvas with the map.
    map.on('move', this._onMove, this);
    map.on('zoomanim', this._glide, this);
    map.on('zoomend', this._land, this);
    // Must resize the canvas bitmap (not just repaint) when the map grows,
    // else pins past the old width are clipped off a stale-width canvas.
    map.on('resize', this._onResize, this);
    map.on('click', this._onClick, this);
    map.on('pointermove', this._onMouseMove, this);
    this._redraw();
    return this;
  }

  /** @param {LeafletMap} map */
  onRemove(map) {
    if (this._canvas && this._canvas.parentNode) {
      this._canvas.parentNode.removeChild(this._canvas);
    }
    map.off('move', this._onMove, this);
    map.off('resize', this._onResize, this);
    map.off('click', this._onClick, this);
    map.off('pointermove', this._onMouseMove, this);
    map.off('zoomanim', this._glide, this);
    map.off('zoomend', this._land, this);
    this._land();
    this._map = null;
    return this;
  }


  _sizeCanvas() {
    const map = this._map;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    this._canvas.width = size.x * dpr;
    this._canvas.height = size.y * dpr;
    this._canvas.style.width = size.x + 'px';
    this._canvas.style.height = size.y + 'px';
    this._dpr = dpr;
  }

  _onMove() { if (!this._map._animatingZoom) this._redraw(); }

  _onResize() { this._sizeCanvas(); this._redraw(); }

  _rebuildIndex() {
    if (!this._places.length || !this._useClusters || typeof Supercluster === 'undefined') {
      this._supercluster = null;
      return;
    }
    const features = this._places.map((/** @type {Place} */ p, /** @type {number} */ i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: { place: p, _idx: i }
    }));
    this._supercluster = new Supercluster({
      radius: this.options.clusterRadius,
      maxZoom: 18,
    });
    this._supercluster.load(features);
  }

  // A pinch settles on the nearest whole zoom, so during one the clusters are
  // that zoom's: rounded down, they would merge under the fingers and split
  // again on release. A wheel can rest between two zooms.
  _clusterZoom() {
    const map = this._map;
    const pinching = map.pinchZoom && map.pinchZoom._zooming;
    return pinching ? Math.round(map.getZoom()) : Math.floor(map.getZoom());
  }

  /** @returns {any[]} */
  _getCurrentFeatures() {
    const map = this._map;
    if (!map) return [];
    const bounds = map.getBounds();
    if (this._supercluster && this._useClusters) {
      const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
      return clustersOnTop(this._supercluster.getClusters(bbox, this._clusterZoom()));
    }
    return this._places
      .filter((/** @type {Place} */ p) => bounds.contains([p.lat, p.lon]))
      .map((/** @type {Place} */ p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        properties: { place: p }
      }));
  }

  // The marks the view at the end of a zoom shows, so the gliders can show
  // them on the way, not only once it lands.
  /** @param {{ zoom: number, center: any }} e */
  _targetFeatures(e) {
    const map = this._map;
    const half = map.getSize().divideBy(2).add([60, 60]);
    const c = map.project(e.center, e.zoom);
    const sw = map.unproject(c.add([-half.x, half.y]), e.zoom);
    const ne = map.unproject(c.add([half.x, -half.y]), e.zoom);
    return clustersOnTop(this._supercluster.getClusters([sw.lng, sw.lat, ne.lng, ne.lat], Math.floor(e.zoom)));
  }

  // Where each place sits among a set of marks: its own point, or the point
  // of the cluster that holds it.
  /** @param {PlaceFeature[]} features @returns {Map<unknown, any>} */
  _owners(features) {
    const owners = new Map();
    for (const f of features) {
      const ll = new L.LatLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
      if (f.properties.cluster) {
        for (const leaf of this._supercluster.getLeaves(f.properties.cluster_id, Infinity)) owners.set(leaf.properties.place.id, ll);
      } else {
        owners.set(/** @type {Place} */ (f.properties.place).id, ll);
      }
    }
    return owners;
  }

  /** @param {PlaceFeature} f */
  _anyPlaceId(f) {
    if (!f.properties.cluster) return /** @type {Place} */ (f.properties.place).id;
    const [leaf] = this._supercluster.getLeaves(f.properties.cluster_id, 1);
    return leaf && leaf.properties.place.id;
  }

  _redraw() {
    const map = this._map;
    if (!map || !this._canvas) return;
    const z = map.getZoom();

    const ctx = this._canvas.getContext('2d');
    const dpr = this._dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const size = map.getSize();
    ctx.clearRect(0, 0, size.x, size.y);

    // Position the canvas at viewport top-left in layer coords, except while
    // it rides a zoom transition, where that would snap it back mid-flight.
    if (!map._animatingZoom) L.DomUtil.setPosition(this._canvas, map.containerPointToLayerPoint([0, 0]));

    const crs = map.options.crs;
    const pixelOrigin = crs.latLngToPoint(map.getCenter(), z).subtract(size.divideBy(2))._round();

    const features = this._getCurrentFeatures();
    this._visibleFeatures = features;
    const markerSize = (typeof getMarkerSize === 'function') ? getMarkerSize() : 18;
    const pinStyle = (typeof getPinStyle === 'function') ? getPinStyle() : 'ring';
    const catColors = /** @type {Record<string, string>} */ ((state && state.categoryColors) || {});
    const ink = mapInk();
    const lifted = this._liftedPlaceId;
    const top = lifted ? features.find((/** @type {any} */ f) => f.properties.cluster
      ? this._supercluster.getLeaves(f.properties.cluster_id, Infinity).some((/** @type {any} */ leaf) => leaf.properties.place.id === lifted)
      : f.properties.place.id === lifted) : null;
    for (const f of top ? features.filter((/** @type {any} */ f) => f !== top).concat([top]) : features) {
      const coords = f.geometry.coordinates;
      const projected = crs.latLngToPoint(new L.LatLng(coords[1], coords[0]), z);
      const pt = projected.subtract(pixelOrigin);
      if (f.properties.cluster) {
        this._drawCluster(ctx, pt, f.properties.point_count, ink, f === top ? 1.3 : 1);
      } else {
        const place = f.properties.place;
        const color = catColors[place.category] || '#888';
        ctx.globalAlpha = place.id === this._fadingPlaceId ? this._fadeAlpha : 1;
        this._drawMarker(ctx, pt, place, color, f === top ? markerSize * 1.5 : markerSize, pinStyle, ink);
        ctx.globalAlpha = 1;
      }
    }
  }

  // Leaflet's zoom is a CSS transition on the compositor, and a canvas redrawn
  // from script each frame trails it on a phone, while a canvas riding it
  // scales every mark. Each mark instead gets its own small canvas that
  // translates on the same transition, as Leaflet's own markers do: scale and
  // offset both interpolate linearly on one curve, so a point on the tiles and
  // a mark translated to its new spot stay together, at the mark's own size.
  /** @param {{ zoom: number, center: any }} e */
  _glide(e) {
    const map = this._map;
    const shown = this._visibleFeatures || [];
    if (!map || !shown.length) return;
    this._land();
    // A pinch let go where it began has nothing to animate: Leaflet has ended
    // that zoom already, and no later event would land the gliders.
    if (!map._animatingZoom) return;
    this._canvas.classList.add('leaflet-zoom-animated');
    // Clusters nest, so zooming in, each mark of the end view comes out of the
    // mark that held it, and zooming out, each mark shown goes into the one
    // that will hold it.
    const clustered = this._supercluster && this._useClusters;
    const zoomIn = e.zoom >= map.getZoom();
    const features = clustered && zoomIn ? this._targetFeatures(e) : shown;
    const owners = clustered && features.length <= GLIDE_LIMIT
      ? this._owners(zoomIn ? shown : this._targetFeatures(e))
      : null;
    if (!features.length || features.length > GLIDE_LIMIT) {
      rideZoomAnim(map, this._canvas, e);
      return;
    }
    const size = (typeof getMarkerSize === 'function') ? getMarkerSize() : 18;
    const style = (typeof getPinStyle === 'function') ? getPinStyle() : 'ring';
    const catColors = /** @type {Record<string, string>} */ ((state && state.categoryColors) || {});
    const ink = mapInk();
    const dpr = this._dpr || 1;
    // One box fits any mark: the widest cluster disc, or a pin's stem and a
    // tag's flag reaching right and down from the point.
    const near = Math.max(clusterDiscRadius(100), placeMarkerRadius(size)) + HALO + 2;
    const far = Math.max(near, Math.ceil(size * 1.1) + HALO + 3);
    const box = near + far;
    const pane = map.getPane(this.options.pane);
    const at = { x: near, y: near };
    /** @type {Array<{ el: HTMLCanvasElement, to: any }>} */
    const gliders = [];
    for (const f of features) {
      const el = /** @type {HTMLCanvasElement} */ (L.DomUtil.create('canvas', 'place-glider', pane));
      const ll = new L.LatLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
      const owner = owners && owners.get(this._anyPlaceId(f));
      const from = zoomIn ? (owner || ll) : ll;
      const to = zoomIn ? ll : (owner || ll);
      L.DomUtil.setPosition(el, map.latLngToLayerPoint(from).subtract([near, near]));
      el.width = el.height = box * dpr;
      el.style.width = el.style.height = box + 'px';
      el.style.pointerEvents = 'none';
      const ctx = el.getContext('2d');
      // WebKit hands out no context once its canvas memory cap is reached.
      if (!ctx) {
        dropCanvas(el);
        for (const g of gliders) dropCanvas(g.el);
        rideZoomAnim(map, this._canvas, e);
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (f.properties.cluster) {
        this._drawCluster(ctx, at, f.properties.point_count || 0, ink);
      } else {
        const place = /** @type {Place} */ (f.properties.place);
        ctx.globalAlpha = place.id === this._fadingPlaceId ? this._fadeAlpha : 1;
        this._drawMarker(ctx, at, place, catColors[place.category || ''] || '#888', size, style, ink);
      }
      gliders.push({ el, to: map._latLngToNewLayerPoint(to, e.zoom, e.center).subtract([near, near]) });
    }
    this._gliders = gliders.map(g => g.el);
    this._canvas.style.visibility = 'hidden';
    // The transition goes on only once the start positions are committed:
    // setting a canvas font resolves its style, so a glider that had it from
    // the start would glide in from the pane's corner.
    void getComputedStyle(gliders[gliders.length - 1].el).transform;
    for (const g of gliders) {
      g.el.classList.add('leaflet-zoom-animated');
      L.DomUtil.setPosition(g.el, g.to);
    }
  }

  _land() {
    if (this._gliders) {
      for (const el of this._gliders) dropCanvas(el);
      this._gliders = null;
    }
    if (this._canvas) {
      this._canvas.classList.remove('leaflet-zoom-animated');
      this._canvas.style.visibility = '';
    }
  }

  /** @param {CanvasRenderingContext2D} ctx @param {Pt} pt @param {number} count @param {MapInk} ink @param {number} [scale] */
  _drawCluster(ctx, pt, count, ink, scale = 1) {
    const r = clusterDiscRadius(count) * scale;
    ctx.beginPath();
    discPath(ctx, pt.x, pt.y, r + HALO);
    paintHalo(ctx, ink);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = ink.cluster;
    ctx.fill();
    ctx.fillStyle = ink.clusterText;
    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(count), pt.x, pt.y);
  }

  // Every style sits on the same white halo, so a mark keeps its edge on any
  // base map whatever colour its category has. A visited place is solid; a
  // planned one is a tint of its colour, ringed except in the dot style.
  /** @param {CanvasRenderingContext2D} ctx @param {Pt} pt @param {Place} place @param {string} color @param {number} size @param {string} style @param {MapInk} ink */
  _drawMarker(ctx, pt, place, color, size, style, ink) {
    const r = placeMarkerRadius(size);
    const visited = !!place.visited;
    const tint = this._withAlpha(color, PLANNED_TINT);
    ctx.beginPath();
    if (style === 'dot') {
      discPath(ctx, pt.x, pt.y, r + HALO);
      paintHalo(ctx, ink);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = visited ? color : this._withAlpha(color, 0.5);
      ctx.fill();
    } else if (style === 'pin') {
      discPath(ctx, pt.x, pt.y, r + HALO);
      stemPath(ctx, pt.x, pt.y, pt.y + size, 1 + HALO);
      paintHalo(ctx, ink);
      // From the rim down: inside the head it would show through a planned tint.
      stem(ctx, pt.x, pt.y + r, pt.y + size, 2, color);
      ringHead(ctx, pt, r, visited, color, tint);
    } else if (style === 'tag') {
      const w = size;
      const h = size * 1.1;
      const flag = size * 0.55;
      const pole = 0.75 + HALO;
      // The flag's halo starts at the pole's, so the two share a left edge.
      ctx.rect(pt.x - pole, pt.y - HALO, w + pole + HALO, flag + 2 * HALO);
      stemPath(ctx, pt.x, pt.y, pt.y + h, pole);
      paintHalo(ctx, ink);
      stem(ctx, pt.x, pt.y, pt.y + h, 1.5, color);
      ctx.beginPath();
      if (visited) {
        ctx.rect(pt.x, pt.y, w, flag);
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.rect(pt.x + 1, pt.y + 1, w - 2, flag - 2);
        ctx.fillStyle = tint;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else {
      // 'ring' (default)
      discPath(ctx, pt.x, pt.y, r + HALO);
      paintHalo(ctx, ink);
      ringHead(ctx, pt, r, visited, color, tint);
    }
  }

  /** @param {string} hex @param {number} alpha */
  _withAlpha(hex, alpha) {
    if (!hex || hex[0] !== '#') return hex;
    let r, g, b;
    if (hex.length === 4) {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    } else {
      r = parseInt(hex.slice(1, 3), 16);
      g = parseInt(hex.slice(3, 5), 16);
      b = parseInt(hex.slice(5, 7), 16);
    }
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  /** @param {Pt} point @returns {PlaceFeature | null} */
  _hitTest(point) {
    if (!this._visibleFeatures) return null;
    const map = this._map;
    return pickMark(this._visibleFeatures,
      f => map.latLngToContainerPoint([f.geometry.coordinates[1], f.geometry.coordinates[0]]),
      point, getMarkerSize(), getPinStyle(), this.options.clickHitRadius);
  }

  /** @param {{ containerPoint: Pt, originalEvent: Event }} e */
  _onClick(e) {
    const target = this._hitTest(e.containerPoint);
    if (!target) return;
    L.DomEvent.stopPropagation(e.originalEvent);
    if (target.properties.cluster) {
      const id = target.properties.cluster_id;
      const expandZoom = this._supercluster.getClusterExpansionZoom(id);
      const coords = target.geometry.coordinates;
      this._map.setView([coords[1], coords[0]],
        Math.min(this._map.getMaxZoom() || 18, expandZoom));
    } else {
      const place = /** @type {Place} */ (target.properties.place);
      setMapHash(focusHash('place', place._slug || place.name));
      if (!placeCardOpen(this._map, place)) openPlacePopup(this._map, place);
    }
  }

  /** @param {{ containerPoint: Pt }} e */
  _onMouseMove(e) {
    // Skip on touch devices (no real hover).
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
    const target = this._hitTest(e.containerPoint);
    this._map.getContainer().style.cursor = target ? 'pointer' : '';
  }

};

export function createPlaceLayerGroup() {
  const layer = new PlaceCanvasLayer();
  layer.setUseClusters(getClusterPlaces());
  return layer;
}

// Apply the clustering preference to the live canvas layer; no map rebuild.
export function swapPlaceClusterGroup() {
  const cg = state._placeClusterGroup;
  if (!cg || typeof cg.setUseClusters !== 'function') return;
  cg.setUseClusters(getClusterPlaces());
}

// The filter sheet counts what these let through, so the count and the map
// cannot disagree.
/** @param {Place} p */
export function placeAllowed(p) {
  if (state.hiddenCategories.has(p.category)) return false;
  return p.visited ? state.showVisited : state.showWant;
}

/** @param {Place} p */
export function placeShown(p) {
  const only = state._listFilter?.places;
  return placeAllowed(p) && (!only || only.has(p.id || p._slug || ''));
}
/** @param {{ region: string, completed: boolean }} t */
export function routeAllowed(t) {
  if (state.hiddenRegions.has(t.region)) return false;
  return t.completed ? state.showCompleted : state.showPlanned;
}

/** @param {{ region: string, completed: boolean, route: ManifestRoute }} t */
export function routeShown(t) {
  const only = state._listFilter?.routes;
  return routeAllowed(t) && (!only || only.has(t.route.key));
}

/** Draws one place's pin larger and on top, as its row is pointed at. @param {string | null} id */
export function liftPlace(id) {
  const cg = state._placeClusterGroup;
  if (!cg || (cg._liftedPlaceId || null) === id) return;
  cg._liftedPlaceId = id;
  cg._redraw();
}

// Halfway across the whole map can be behind the list column; this is halfway across what it leaves free.
/** @param {LeafletMap} map @param {Place} place @param {number} zoom */
function clearCentre(map, place, zoom) {
  return map.unproject(map.project([place.lat, place.lon], zoom).subtract([coveredLeft() / 2, 0]), zoom);
}

export function applyMapFilters() {
  const map = state.currentMap;
  if (!map) return;

  // Places
  const cg = state._placeClusterGroup;
  if (cg) {
    const filtered = [];
    if (placesEnabled() && state._placeRecords) {
      for (const p of state._placeRecords) {
        if (placeShown(p)) filtered.push(p);
      }
    }
    cg.setPlaces(filtered);
    if (placesEnabled()) {
      if (!map.hasLayer(cg)) map.addLayer(cg);
    } else if (map.hasLayer(cg)) {
      map.removeLayer(cg);
    }
  }
  applyAreaFilters();

  // Routes
  const gc = state._routeGroupCompleted;
  const gp = state._routeGroupPlanned;
  if (gc && gp && state._routeLayers) {
    gc.clearLayers();
    gp.clearLayers();
    if (routesEnabled()) {
      for (const t of state._routeLayers) {
        if (routeShown(t)) (t.completed ? gc : gp).addLayer(t.layer);
      }
      if (!map.hasLayer(gc)) map.addLayer(gc);
      if (!map.hasLayer(gp)) map.addLayer(gp);
    } else {
      if (map.hasLayer(gc)) map.removeLayer(gc);
      if (map.hasLayer(gp)) map.removeLayer(gp);
    }
  }
}

// Up to six of each kind, matched on the words a person would type for it.
/** @param {string} q @returns {SearchMatches} */
export function searchMatches(q) {
  const lower = q.toLowerCase();
  const places = state.places ? state.places.filter(p =>
    p.name.toLowerCase().includes(lower)
    || (p.note && p.note.toLowerCase().includes(lower))
    || /** @type {string} */ (p.category).toLowerCase().includes(lower)
    || (p.country && (p.country.toLowerCase().includes(lower) || countryShown(p.country, p.country_code).toLowerCase().includes(lower)))
  ).slice(0, 6) : [];
  const areas = (state.areas && placesEnabled()) ? state.areas.filter(a =>
    a.name.toLowerCase().includes(lower)
    || (a.local_name && a.local_name.toLowerCase().includes(lower))
    || (a.note && a.note.toLowerCase().includes(lower))
    || /** @type {string} */ (a.category).toLowerCase().includes(lower)
  ).slice(0, 6) : [];
  const routes = state.manifest ? state.manifest.regions.flatMap(r =>
    r.routes.filter(route => route.name.toLowerCase().includes(lower) || r.name.toLowerCase().includes(lower)).map(route => ({ route, region: r.name }))
  ).slice(0, 6) : [];
  return { places, areas, routes };
}

/** @param {Record<string, string>} data @param {any} marker @param {string} name @param {string} meta */
function resultRow(data, marker, name, meta) {
  return html`<div class="map-search-result" role="option" ...${data}>${marker}<span class="result-name">${name}</span><span class="result-meta">${meta}</span></div>`;
}
/** @param {string} category */
function dotMarker(category) {
  return html`<span class=${'result-dot ' + colourClass(/** @type {Record<string, string>} */ (state.categoryColors)[category])}></span>`;
}
/** @param {Place} p */
function placeRow(p) {
  return resultRow({ 'data-type': 'place', 'data-name': p.name }, dotMarker(/** @type {string} */ (p.category)), p.name, countryShown(p.country, p.country_code));
}
/** @param {Area} a */
function areaRow(a) {
  return resultRow({ 'data-type': 'area', 'data-id': String(a.id) }, dotMarker(/** @type {string} */ (a.category)), a.name, t('mapSearch.area'));
}
/** @param {ManifestRoute} route @param {string} region */
function routeRow(route, region) {
  const marker = html`<span class=${'result-line ' + (route.completed ? 'completed' : 'planned')}></span>`;
  return resultRow({ 'data-type': 'route', 'data-key': route.key }, marker, route.name, region);
}

// Rows for searchMatches' result, empty when nothing matched. The phone's
// search view passes headed, as it has the room to name each group.
/** @param {SearchMatches} m @param {boolean} [headed] @returns {any[]} */
export function searchResultRows(m, headed) {
  /** @param {string} title @param {any[]} rows */
  const group = function(title, rows) {
    if (!rows.length || !headed) return rows;
    // A listbox holds options and groups only, so the heading names its group.
    return [html`<div role="group" aria-label=${title}><h3 class="map-search-heading" aria-hidden="true">${title}</h3>${rows}</div>`];
  };
  return [
    ...group(t('mapSearch.places'), m.places.map(placeRow)),
    ...group(t('mapSearch.areas'), m.areas.map(areaRow)),
    ...group(t('mapSearch.routes'), m.routes.map(r => routeRow(r.route, r.region))),
  ];
}

// Rows for remembered picks in pick order, leaving out any that were deleted
// or hidden since.
/** @param {RecentPick[]} picks @returns {any[]} */
export function recentResultRows(picks) {
  return picks.map(function(/** @type {RecentPick} */ r) {
    if (r.type === 'place') {
      const p = (state.places || []).find(x => x.name === r.name);
      return p ? placeRow(p) : null;
    }
    if (r.type === 'area' && placesEnabled()) {
      const a = (state.areas || []).find(x => String(x.id) === r.id);
      return a ? areaRow(a) : null;
    }
    if (r.type === 'route' && state.manifest) {
      for (const g of state.manifest.regions) {
        const route = g.routes.find(x => x.key === r.key);
        if (route) return routeRow(route, g.name);
      }
    }
    return null;
  }).filter(Boolean);
}

/** @param {LeafletMap} map @param {{ dataset: DOMStringMap }} row */
export function goToSearchResult(map, row) {
  if (row.dataset.type === 'place') {
    const name = row.dataset.name;
    const place = (state._placeRecords || []).find((/** @type {Place} */ p) => p.name === name);
    if (place) goToPlace(map, place);
  } else if (row.dataset.type === 'area') {
    revealArea(map, /** @type {string} */ (row.dataset.id));
  } else {
    goToRoute(map, /** @type {string} */ (row.dataset.key));
  }
}

/** @param {LeafletMap} map */
export function initUnifiedSearch(map) {
  const input = /** @type {HTMLInputElement} */ (document.getElementById('map-search-input'));
  const results = /** @type {HTMLElement} */ (document.getElementById('map-search-results'));
  const close = function() {
    results.classList.remove('visible');
    keys.refresh(false);
  };
  /** @param {HTMLElement} row */
  const pick = function(row) {
    goToSearchResult(map, row);
    input.value = '';
    renderFresh(null, results);
    close();
  };
  const keys = bindSearchKeys(input, results, { pick, close });

  /** @param {string} q */
  function render(q) {
    const rows = q ? searchResultRows(searchMatches(q)) : [];
    renderFresh(rows.length ? rows : null, results);
    results.classList.toggle('visible', rows.length > 0);
    keys.refresh(rows.length > 0);
  }

  input.addEventListener('input', function() { render(this.value.trim()); });

  results.addEventListener('click', function(e) {
    const row = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.map-search-result'));
    if (!row) return;
    // Emptying the list below detaches the row from the panel, so Leaflet
    // no longer sees the panel's click guard and takes this for a map
    // click, which closes the popup just opened.
    e.stopPropagation();
    pick(row);
  });

  // Bind the outside-click dismiss once; it looks up the current results
  // element by id so it survives panel rebuilds (feature toggles).
  if (!state._searchDocClickBound) {
    state._searchDocClickBound = true;
    document.addEventListener('click', function(e) {
      const r = document.getElementById('map-search-results');
      if (!r || /** @type {Element} */ (e.target).closest('#map-search')) return;
      r.classList.remove('visible');
      const input = document.getElementById('map-search-input');
      if (input) input.setAttribute('aria-expanded', 'false');
    });
  }
}
