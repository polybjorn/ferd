import { coveredLeft, state } from '../core.js';
import { t } from '../i18n.js';
import { BASE_LAYER_NAMES, getDefaultTileLayer, getPlaceCards, getShowTilePicker } from '../prefs.js';
import { enableWheelZoom } from './map-wheel.js';
import { cardOf } from './popups.js';

/** @typedef {import('./route-layer.js').LeafletMap} LeafletMap */
/** @typedef {import('./route-layer.js').LeafletLayer} LeafletLayer */
/**
 * One overlay from site-config.json `overlays`, after parseOverlays.
 * @typedef {object} OverlayConfig
 * @property {string} name
 * @property {'xyz' | 'wms'} type
 * @property {string} url
 * @property {string} attribution
 * @property {number} [maxZoom]
 * @property {string} [subdomains] xyz only
 * @property {string} [layers] wms only, as are format, styles, version and transparent
 * @property {string} [format]
 * @property {string} [styles]
 * @property {string} [version]
 * @property {boolean} [transparent]
 */

// Raise the map's minimum zoom to the smallest level whose Web Mercator
// world (a 256*2^z px square) still covers the larger viewport dimension,
// so the map can never zoom out into the empty background (the dark bands
// above/below the world on tall screens). Re-run on resize/rotation.
/** @param {LeafletMap} map */
export function applyCoverMinZoom(map) {
  const size = map.getSize();
  const px = Math.max(size.x, size.y);
  if (!px) return;
  const cover = Math.max(0, Math.ceil(Math.log2(px / 256)));
  if (map.getMinZoom() !== cover) {
    map.setMinZoom(cover); // clamps the current zoom up if it was below.
  }
}


// Skip tile loads during zoom animations. Default true is wasteful:
// each zoom level transition requests its own batch of tiles while
// the gesture is still in flight, competing with the animation.
if (window.L && L.TileLayer && L.TileLayer.mergeOptions) {
  // NoGap (dumpToCanvas) fixes Android tile seams, which the 2D transform
  // below does not on a real device, but causes a small visible reshuffle
  // at zoomend on desktop. So touch gets the canvas and desktop the transform.
  const _isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  L.TileLayer.mergeOptions({
    // On touch, load tiles during the pinch so the new level is painted
    // before the integer-snap at release (otherwise the snap reloads tiles
    // and briefly flashes seams). Desktop smooth-wheel keeps it off to avoid
    // requesting a batch per fractional level mid-gesture.
    updateWhenZooming: _isTouch,
    dumpToCanvas: _isTouch,
    // Leaflet's mobile default fetches only once a gesture ends, so the edges
    // a pinch or a drag reveals stay empty until the fingers lift. Fetching
    // every updateInterval during it fills them while the map moves.
    updateWhenIdle: false,
  });

  // Leaflet 1.9 places each tile with translate3d, which gives it its own
  // compositor layer. Those layers' antialiased edges show as light lines
  // between tiles at fractional pixel ratios and zooms. With a 2D transform
  // a level's tiles paint into one layer, which is Leaflet 2's fix.
  if (!_isTouch) {
    const addTile = L.GridLayer.prototype._addTile;
    L.GridLayer.include({
      /**
       * @param {any} coords
       * @param {any} container
       */
      _addTile(coords, container) {
        addTile.call(this, coords, container);
        const tile = this._tiles[this._tileCoordsToKey(coords)].el;
        const pos = L.DomUtil.getPosition(tile);
        tile.style.transform = `translate(${pos.x}px,${pos.y}px)`;
      },
    });
  } else {
    // NoGap copies a tile to the canvas only after its fade, and until then
    // the tiles show the same lines as plain Leaflet. Copying on load skips that.
    const tileReady = L.TileLayer.prototype._tileReady;
    const onOpaqueTile = L.TileLayer.prototype._onOpaqueTile;
    L.TileLayer.include({
      /**
       * @param {any} coords
       * @param {any} err
       * @param {any} el
       */
      _tileReady(coords, err, el) {
        tileReady.call(this, coords, err, el);
        const tile = this._map && this._tiles[this._tileCoordsToKey(coords)];
        if (tile && !err) this._onOpaqueTile(tile);
      },
      /** @param {any} tile */
      _onOpaqueTile(tile) {
        if (tile.dumped) return;
        tile.dumped = true;
        onOpaqueTile.call(this, tile);
      },
    });

    // Leaflet places a new zoom level for the current view before animating it
    // to the target, but NoGap creates the level's canvas after that, so the
    // canvas animates from the pane's corner at full size: on a double-tap the
    // new tiles slide in from one side. Placing the canvas the same way first
    // makes it zoom with the old level. The zoom animation is already running
    // when the canvas is created, so the placement itself would animate from
    // that corner unless the transition is off while it is committed.
    const onCreateLevel = L.TileLayer.prototype._onCreateLevel;
    L.TileLayer.include({
      /** @param {any} level */
      _onCreateLevel(level) {
        onCreateLevel.call(this, level);
        if (!level.canvas) return;
        level.canvas.style.transition = 'none';
        this._setCanvasZoomTransform(level, this._map.getCenter(), this._map.getZoom());
        L.Util.falseFn(level.canvas.offsetWidth);
        level.canvas.style.transition = '';
      },
    });
  }

  // Leaflet loads only the tiles on screen, so a zoom-out or a pan shows the
  // map's background at the edges until the next tiles arrive. A layer with
  // edgeBufferTiles also loads that many rings of tiles beyond the edge.
  // NoGap sizes its canvas from these bounds too, so the ring has room there.
  //
  // During an animated zoom Leaflet measures that area at the zoom it started
  // from: zooming out it loads only the middle of the new view, and over more
  // than one level nothing until the zoom has ended. Both are measured here at
  // the zoom it is going to.
  /** @param {any} map @param {() => any} measure */
  const atTargetZoom = (map, measure) => {
    if (!map || !map._animatingZoom) return measure();
    const zoom = map._zoom;
    map._zoom = map._animateToZoom;
    try { return measure(); } finally { map._zoom = zoom; }
  };
  const { _getTiledPixelBounds: tiledPixelBounds, _update: update } = L.GridLayer.prototype;
  L.GridLayer.include({
    /** @param {any} center */
    _getTiledPixelBounds(center) {
      const bounds = atTargetZoom(this._map, () => tiledPixelBounds.call(this, center));
      const pad = (this.options.edgeBufferTiles || 0) * this.getTileSize().x;
      return pad ? L.bounds(bounds.min.subtract([pad, pad]), bounds.max.add([pad, pad])) : bounds;
    },
    /** @param {any} center */
    _update(center) {
      atTargetZoom(this._map, () => update.call(this, center));
    },
  });

  // Leaflet ignores a press on the map until a zoom animation has ended, so a
  // drag started right after a zoom did nothing. The same start as Leaflet's
  // own, without that check; letDragsJoinZoom keeps the two movements together.
  const onDown = L.Draggable.prototype._onDown;
  L.Draggable.include({
    /** @param {any} e */
    _onDown(e) {
      const el = this._element;
      const oneFinger = e.touches && e.touches.length === 1;
      const zooming = L.DomUtil.hasClass(el, 'leaflet-zoom-anim');
      if (!this._enabled || !zooming || L.Draggable._dragging || e.shiftKey ||
          !(oneFinger || (!e.touches && e.button === 0))) {
        onDown.call(this, e);
        return;
      }
      this._moved = false;
      L.Draggable._dragging = this;
      if (this._preventOutline) L.DomUtil.preventOutline(el);
      L.DomUtil.disableImageDrag();
      L.DomUtil.disableTextSelection();
      if (this._moving) return;
      this.fire('down');
      const first = oneFinger ? e.touches[0] : e;
      this._startPoint = L.point(first.clientX, first.clientY);
      this._startPos = L.DomUtil.getPosition(el);
      this._parentScale = L.DomUtil.getScale(L.DomUtil.getSizedParentNode(el));
      const mouse = e.type === 'mousedown';
      L.DomEvent.on(document, mouse ? 'mousemove' : 'touchmove', this._onMove, this);
      L.DomEvent.on(document, mouse ? 'mouseup' : 'touchend touchcancel', this._onUp, this);
    },
  });
}


const OSM_CREDIT = '&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>';
// One entry per source, which About lists a line each.
export const TOPO_CREDITS = [OSM_CREDIT,
  '<a href="https://www.earthdata.nasa.gov/data/instruments/srtm">NASA SRTM</a>',
  '&copy; <a href="https://opentopomap.org">OpenTopoMap</a> ' +
  '(<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'];
const TOPO_CREDIT = TOPO_CREDITS[0] + ', ' + TOPO_CREDITS[1] + ' | ' + TOPO_CREDITS[2];

// One ring of tiles beyond the screen on each base map. No more: the
// OpenStreetMap tile policy allows only modest, short-range look-ahead.
const EDGE_BUFFER = 1;

// Tiles from three to five zoom levels further out, stretched under the base
// map, so a zoom-out or a fast pan uncovers a blurred map and not an empty
// background. They keep to every third level: a handful of large tiles that
// most zooms and pans do not change.
const BACKDROP_STEP = 3;
/** @type {any} */
let BackdropLayer = null;
function backdropLayerClass() {
  if (BackdropLayer) return BackdropLayer;
  const proto = L.TileLayer.prototype;
  return BackdropLayer = L.TileLayer.extend({
    /** @param {number} zoom */
    _clampZoom(zoom) {
      const level = (Math.floor(Math.round(zoom) / BACKDROP_STEP) - 1) * BACKDROP_STEP;
      return level < 0 ? undefined : level;
    },
    // On a change of level Leaflet keeps the old tiles until the new ones are
    // in, but looks for them only two levels further in.
    /** @param {number} x @param {number} y @param {number} z */
    _retainChildren(x, y, z) {
      return proto._retainChildren.call(this, x, y, z, this._tileZoom + BACKDROP_STEP);
    },
    // Leaflet changes level here by handing the tile zoom on as the map's own,
    // which only holds for a layer whose tiles follow the map's zoom.
    /** @param {any} center */
    _update(center) {
      const map = this._map;
      if (!map) return;
      const zoom = map._animatingZoom ? map._animateToZoom : map.getZoom();
      if (this._clampZoom(zoom) !== this._tileZoom) {
        this._setView(center || map.getCenter(), zoom);
        return;
      }
      proto._update.call(this, center);
      this._fetchNext(center || map.getCenter());
    },
    // The one or two tiles a zoom-out moves on to, fetched but not drawn.
    /** @param {any} center */
    _fetchNext(center) {
      const level = this._tileZoom;
      if (!(level >= BACKDROP_STEP)) return;
      this._tileZoom = level - BACKDROP_STEP;
      const across = 2 ** this._tileZoom;
      try {
        const { min, max } = this._pxBoundsToTileRange(this._getTiledPixelBounds(center));
        const urls = [];
        for (let y = Math.max(min.y, 0); y <= Math.min(max.y, across - 1); y++) {
          for (let x = min.x; x <= max.x; x++) {
            urls.push(this.getTileUrl(L.point(((x % across) + across) % across, y)));
          }
        }
        const had = this._next || new Map();
        // Held on to, or the browser may let go of a picture nothing shows.
        this._next = new Map(urls.map(url => [url, had.get(url) || Object.assign(new Image(), { src: url })]));
      } finally { this._tileZoom = level; }
    },
  });
}

/** @param {any} base */
function addBackdrop(base) {
  const Backdrop = backdropLayerClass();
  const { maxZoom, subdomains } = base.options;
  const backdrop = new Backdrop(base._url, { maxZoom, subdomains, zIndex: 0, keepBuffer: 0, dumpToCanvas: false });
  // Inside the base map's own element, so the dark map's filter, the costliest
  // part of drawing it, runs once over both.
  backdrop.getPane = () => base.getContainer();
  base.on('add', () => backdrop.addTo(base._map));
  base.on('remove', () => backdrop.remove());
}

/** @returns {Record<string, LeafletLayer>} */
function createTileLayers() {
  return {
    'OpenTopoMap': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17, subdomains: 'abc',
      edgeBufferTiles: EDGE_BUFFER,
      attribution: TOPO_CREDIT,
    }),
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, edgeBufferTiles: EDGE_BUFFER,
      attribution: OSM_CREDIT,
    }),
    // OpenStreetMap's tiles drawn dark by the .tiles-dark filter: CARTO's
    // dark tiles now need a key, and Esri's terms do not cover Leaflet.
    'Dark': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'tiles-dark', edgeBufferTiles: EDGE_BUFFER,
      attribution: OSM_CREDIT,
    }),
  };
}

// OVERLAY-CFG-BEGIN (tests/js/overlays.test.js runs this block)
// Overlays from site-config.json `overlays`. An entry without a name or an
// http(s) URL, a repeated name, an unknown type, or a WMS entry without
// `layers` is dropped rather than failing the map.
/**
 * @param {unknown} list
 * @returns {OverlayConfig[]}
 */
export function parseOverlays(list) {
  if (!Array.isArray(list)) return [];
  /** @type {OverlayConfig[]} */
  const out = [];
  const seen = new Set();
  for (const o of list) {
    if (!o || typeof o !== 'object') continue;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    const type = o.type == null ? 'xyz' : String(o.type).toLowerCase();
    if (!name || seen.has(name) || !/^https?:\/\/[^/]/i.test(url)) continue;
    if (type !== 'xyz' && type !== 'wms') continue;
    if (type === 'wms' && !(typeof o.layers === 'string' && o.layers.trim())) continue;
    /** @type {OverlayConfig} */
    const ov = {
      name, type, url,
      attribution: typeof o.attribution === 'string' ? o.attribution : '',
    };
    if (Number.isInteger(o.max_zoom) && o.max_zoom > 0) ov.maxZoom = o.max_zoom;
    if (type === 'xyz' && typeof o.subdomains === 'string' && o.subdomains) ov.subdomains = o.subdomains;
    if (type === 'wms') {
      ov.layers = o.layers.trim();
      ov.format = typeof o.format === 'string' && o.format ? o.format : 'image/png';
      ov.styles = typeof o.styles === 'string' ? o.styles : '';
      ov.version = typeof o.version === 'string' && o.version ? o.version : '1.1.1';
      ov.transparent = o.transparent !== false;
    }
    seen.add(name);
    out.push(ov);
  }
  return out;
}
// OVERLAY-CFG-END

// Leaflet's layers control parses each name as HTML, so a name from the
// site config is escaped here.
/** @param {string} s */
function leafletLabel(s) {
  return s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
}

function createOverlayLayers() {
  /** @type {Record<string, LeafletLayer>} */
  const out = {};
  // `overlays` is not in DEFAULT_CONFIG; it only arrives with site-config.json.
  const config = /** @type {typeof state.config & { overlays?: unknown }} */ (state.config);
  for (const ov of parseOverlays(config && config.overlays)) {
    /** @type {Record<string, any>} */
    const opts = {
      attribution: ov.attribution,
      opacity: state.overlayLevels.get(ov.name) || 0,
      // Above every base layer, including one the picker adds later.
      zIndex: 10,
    };
    if (ov.maxZoom) opts.maxZoom = ov.maxZoom;
    let layer;
    if (ov.type === 'wms') {
      layer = L.tileLayer.wms(ov.url, Object.assign(opts, {
        layers: ov.layers, format: ov.format, styles: ov.styles,
        version: ov.version, transparent: ov.transparent,
      }));
    } else {
      if (ov.subdomains) opts.subdomains = ov.subdomains;
      layer = L.tileLayer(ov.url, opts);
    }
    layer._ferdOverlay = ov.name;
    out[leafletLabel(ov.name)] = layer;
  }
  return out;
}

// The layers control with an opacity slider under each overlay, where 0 is
// off. The control already stops touch and click from reaching the map.
/** @type {any} */
let OverlayLayersControl = null;
function overlayLayersControlClass() {
  if (OverlayLayersControl) return OverlayLayersControl;
  return OverlayLayersControl = L.Control.Layers.extend({
    /** @param {any} obj */
    _addItem(obj) {
      const label = L.Control.Layers.prototype._addItem.call(this, obj);
      const name = obj.overlay && obj.layer._ferdOverlay;
      if (!name) return label;
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.step = '5';
      range.className = 'overlay-opacity';
      range.value = String(Math.round(obj.layer.options.opacity * 100));
      range.setAttribute('aria-label', t('map.overlayOpacity', { name }));
      range.title = t('map.opacity');
      const input = label.querySelector('input');
      input._ferdRange = range;
      range.addEventListener('input', function() {
        const v = Number(range.value) / 100;
        obj.layer.setOpacity(v);
        if (v > 0) state.overlayLevels.set(name, v);
        else state.overlayLevels.delete(name);
        // Through the checkbox, since adding the layer directly makes
        // Leaflet rebuild the list and drop the slider mid-drag.
        if ((v > 0) !== input.checked) input.click();
      });
      label.parentNode.insertBefore(range, label.nextSibling);
      return label;
    },
    // Leaflet disables an overlay's checkbox past the layer's zoom range,
    // and a click on it then does nothing.
    _checkDisabledLayers() {
      L.Control.Layers.prototype._checkDisabledLayers.call(this);
      for (const input of this._layerControlInputs) {
        if (input._ferdRange) input._ferdRange.disabled = input.disabled;
      }
    },
    expand() {
      const el = this._container;
      el.classList.remove('below-name');
      L.Control.Layers.prototype.expand.call(this);
      // offsetLeft, because the list is still scaled down by its opening animation.
      const left = el.parentNode.getBoundingClientRect().left + el.offsetLeft;
      const name = document.querySelector('.nav-start');
      if (name && name.getBoundingClientRect().right > left) {
        el.classList.add('below-name');
        // Leaflet limits the list's height by where it starts.
        L.Control.Layers.prototype.expand.call(this);
      }
      return this;
    },
  });
}

/** @param {LeafletMap} map */
export function addTilePicker(map) {
  const overlays = state.tilePickerOverlays;
  const Ctrl = overlayLayersControlClass();
  const ctrl = new Ctrl(state.tilePickerLayers,
    overlays && Object.keys(overlays).length ? overlays : null,
    { position: 'topright' }).addTo(map);
  // Leaflet stacks a top corner in the order controls arrive, and a picker
  // turned back on in Settings arrives after the phone's map buttons.
  const el = ctrl.getContainer();
  el.parentNode.prepend(el);
  // The button sits under the header's Add and Menu, so opening on hover
  // would cover them as the pointer passes on its way there. A click still
  // opens it, and leaving the open list or clicking the map still closes it.
  L.DomEvent.off(el, 'mouseenter', ctrl._expandSafely, ctrl);
  return ctrl;
}

/** @param {LeafletMap} map */
export function addTileLayersToMap(map) {
  const layers = createTileLayers();
  // app.css colours the gaps a zoom-out leaves to match the base map.
  for (const [name, layer] of Object.entries(layers)) {
    layer.on('add', () => { map.getContainer().dataset.tiles = name; });
    addBackdrop(layer);
  }
  const def = getDefaultTileLayer();
  (layers[def] || layers[BASE_LAYER_NAMES[0]]).addTo(map);
  const overlays = createOverlayLayers();
  for (const key in overlays) {
    if (state.overlayLevels.has(overlays[key]._ferdOverlay)) overlays[key].addTo(map);
  }
  state.tilePickerLayers = layers;
  state.tilePickerOverlays = overlays;
  state.tilePickerCtrl = null;
  if (getShowTilePicker()) {
    state.tilePickerCtrl = addTilePicker(map);
  }
}

// MAP-SCHEDULER-BEGIN
// Timers and animation frames scheduled against one map. Removing the map
// deletes its panes, after which Leaflet throws on any position read, so
// its 'unload' cancels everything still pending and refuses new work.
// A promise can't be cancelled, so live() wraps its continuation instead.
/** @param {LeafletMap} map */
export function mapScheduler(map) {
  const timers = new Set(), frames = new Set();
  let removed = false;
  map.once('unload', function () {
    removed = true;
    timers.forEach(function (id) { clearTimeout(id); });
    frames.forEach(function (id) { cancelAnimationFrame(id); });
    timers.clear(); frames.clear();
    // Leaflet 1.9 ends a zoom animation from an untracked 250ms timeout
    // that only runs while this flag is set, so clearing it cancels that.
    map._animatingZoom = false;
    // remove() leaves _loaded set, so Leaflet's own guard lets a late
    // invalidateSize read the deleted panes. leaflet-elevation calls it from
    // promise continuations that live() can't reach, such as _initChart's.
    map.invalidateSize = function () { return map; };
  });
  return {
    /**
     * @param {() => void} fn
     * @param {number} ms
     */
    timeout: function (fn, ms) {
      if (removed) return 0;
      const id = setTimeout(function () { timers.delete(id); fn(); }, ms);
      timers.add(id);
      return id;
    },
    /** @param {number} id */
    clearTimeout: function (id) { timers.delete(id); clearTimeout(id); },
    /** @param {(t: number) => void} fn */
    frame: function (fn) {
      if (removed) return 0;
      const id = requestAnimationFrame(function (t) { frames.delete(id); fn(t); });
      frames.add(id);
      return id;
    },
    /** @param {number} id */
    cancelFrame: function (id) { frames.delete(id); cancelAnimationFrame(id); },
    /** @param {Function} fn */
    live: function (fn) {
      return /** @this {unknown} */ function (/** @type {any[]} */ ...args) { if (!removed) return fn.apply(this, args); };
    },
  };
}
// MAP-SCHEDULER-END

export function cleanupMap() {
  if (state.currentElevation) {
    const controls = Array.isArray(state.currentElevation) ? state.currentElevation : [state.currentElevation];
    for (const ctrl of controls) {
      try { ctrl.remove(); } catch {}
      // The control builds its chart once its own modules have loaded, removed
      // or not, and would then reach for the map it no longer has.
      for (const step of ['_initChart', '_initButton', '_initSummary', '_initMarker', '_initLayer', 'fire']) ctrl[step] = () => ctrl;
    }
    state.currentElevation = null;
  }
  if (state._currentMapResizeObserver) {
    try { state._currentMapResizeObserver.disconnect(); } catch {}
    state._currentMapResizeObserver = null;
  }
  state._lastTrailBounds = null;
  if (state.currentMap) {
    state.currentMap.remove();
    // remove() leaves a resize's debounced moveend armed (Leaflet 1.9.4), and
    // a listener reading the view would then throw on the removed map.
    state.currentMap.off();
    state.currentMap = null;
  }
  state.tilePickerCtrl = null;
  state.tilePickerLayers = null;
  state.tilePickerOverlays = null;
  state._placeRecords = null;
  state._placeClusterGroup = null;
  state._areaGroup = null;
  state._areaLayers = null;
  state._areaRenderer = null;
  state._routeLayers = null;
  state._selectedRouteKey = null;
  state._routeGroupCompleted = null;
  state._routeGroupPlanned = null;
  state._syncRoutesOnMap = null;
  state._routeRenderer = null;
  state._detailRenderer = null;
  state._glRoutesDirty = null;
  state._glRoutesRebuild = null;
  state._glRoutesDraw = null;
}

// Leaflet's tile transition is CSS cubic-bezier(0, 0, 0.25, 1). Match it
// exactly via Newton's method so route widths track the tiles' scale through
// a zoom animation; a polynomial ease-out diverges ~5% mid-animation, visible
// as drift then snap.
/** @param {number} t */
export function easeLeaflet(t) {
  let s = t;
  for (let i = 0; i < 6; i++) {
    const sm = 1 - s;
    const x = 0.75 * sm * s * s + s * s * s;
    const dx = 1.5 * s + 0.75 * s * s;
    if (Math.abs(dx) < 1e-6) break;
    s -= (x - t) / dx;
    if (s < 0) s = 0; else if (s > 1) s = 1;
  }
  const sm = 1 - s;
  return 3 * sm * s * s + s * s * s;
}

// Leaflet runs its zoom animation as a CSS transition on the compositor. A
// canvas redrawn from script each frame reaches the screen a frame or more
// behind the tiles, which shows as stutter on a phone, so the canvas takes the
// same transition instead, as Leaflet's own renderers do. Its drawing scales
// with the map until the redraw at the end of the animation.
/** @param {any} map @param {HTMLElement} canvas @param {{ zoom: number, center: any }} e */
export function rideZoomAnim(map, canvas, e) {
  const scale = map.getZoomScale(e.zoom, map.getZoom());
  // In pixels, as the tiles do it: by way of a latitude, a corner past the
  // edge of the world would be pulled back to the edge.
  const corner = map.getPixelOrigin().add(map.containerPointToLayerPoint([0, 0]));
  const offset = corner.multiplyBy(scale).subtract(map._getNewPixelOrigin(e.center, e.zoom));
  L.DomUtil.setTransform(canvas, offset, scale);
}

// Leaflet pans the map until an opened card fits. At the edge of the world the
// map has nowhere to go, so there the card slides along its pin instead, and
// one too tall for the room above opens below.
const CARD_GAP = 5;
// Leaflet's own margin for the tip.
const TIP_HEIGHT = 20;
// Below this a card with little room scrolls rather than shrinking on.
const LEAST_CARD = 120;
// A phone, or one on its side: the shapes with a thumb at the bottom edge.
const dockQuery = window.matchMedia('(max-width: 600px), (pointer: coarse) and (max-height: 500px)');
const phoneWidth = window.matchMedia('(max-width: 600px)');

/** The span a card may cover, clear of the menu, and of a phone's buttons and bottom bar. @param {any} map */
function cardSpan(map) {
  const box = map.getContainer(), top = box.getBoundingClientRect().top;
  // The map can run on past the foot of the window.
  const height = Math.min(map.getSize().y, window.innerHeight - top);
  if (!phoneWidth.matches) {
    const menu = document.querySelector('.app-nav');
    return { lo: Math.max(0, menu ? menu.getBoundingClientRect().bottom - top : 0) + CARD_GAP, hi: height - CARD_GAP };
  }
  const buttons = [...box.querySelectorAll('.leaflet-top .leaflet-control')].map(e => e.getBoundingClientRect())
    .filter(r => r.height).map(r => r.bottom - top);
  const bar = document.querySelector('.bottom-bar');
  return { lo: Math.max(0, ...buttons) + CARD_GAP, hi: height - (bar instanceof HTMLElement ? bar.offsetHeight : 0) - CARD_GAP };
}

if (window.L && L.Popup) {
  const { onAdd, onRemove, getEvents, getPane, _updateContent, _updateLayout, _updatePosition, _animateZoom } = L.Popup.prototype;
  L.Popup.include({
    // A card with `card` set (popups.js) fits itself, and on a phone docks at
    // the bottom of the map, where it stays put while the map moves under it.
    onAdd(/** @type {any} */ map) {
      this._made = null;
      this._docked = this._docks();
      if (this.options.card) {
        this._onDock = () => {
          if (this._docked === this._docks()) return;
          this._docked = !this._docked;
          this.getPane().appendChild(this._container);
          this._markDocked(this._docked);
          this._showRing();
          this.update();
        };
        dockQuery.addEventListener('change', this._onDock);
      }
      onAdd.call(this, map);
      this._markDocked(this._docked);
      this._showRing();
    },
    onRemove(/** @type {any} */ map) {
      if (this._onDock) dockQuery.removeEventListener('change', this._onDock);
      if (this._ring) { this._ring.remove(); this._ring = null; }
      this._markDocked(false);
      onRemove.call(this, map);
    },
    // For the map's own buttons, which a docked card covers.
    _markDocked(/** @type {boolean} */ on) { this._map.getContainer().classList.toggle('card-docked', on); },
    // Leaflet closes the open popup before the click it belongs to is handled,
    // so a second tap on the same mark would close its card and open it again.
    getEvents() {
      const events = getEvents.call(this);
      const { keepOn } = this.options;
      if (keepOn && events.preclick) events.preclick = (/** @type {any} */ e) => { if (!keepOn(e)) this.close(); };
      return events;
    },
    _docks() { return !!this.options.card && getPlaceCards() === 'bottom' && dockQuery.matches; },
    getPane(/** @type {any} */ name) {
      if (name || !this._docked) return getPane.call(this, name);
      return this._map.getPane('dock') || this._map.createPane('dock', this._map.getContainer());
    },
    // With no tip to point at it, the place itself is marked.
    _showRing() {
      if (this._ring) { this._ring.remove(); this._ring = null; }
      const { ring } = this.options;
      if (!this._docked || !ring) return;
      const size = 2 * ring.radius;
      this._ring = L.marker(this._latlng, {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'place-selected', iconSize: [size, size], iconAnchor: [ring.radius, ring.radius - ring.y] }),
      }).addTo(this._map);
    },
    // An update keeps the card's element, and with it focus and scroll.
    _updateContent() {
      if (!this.options.card) { _updateContent.call(this); return; }
      const card = typeof this._content === 'function' ? (this._made ??= this._content(this._source || this)) : this._content;
      if (card.parentNode === this._contentNode) return;
      this._contentNode.replaceChildren(card);
      this.fire('contentupdate');
    },
    _updateLayout() {
      if (!this.options.card) { _updateLayout.call(this); return; }
      const box = this._container;
      box.classList.add('popup-has-card');
      box.classList.toggle('popup-docked', this._docked);
      const control = cardOf(this._contentNode.firstElementChild);
      if (control) {
        control.onChange = (asked = false) => { if (this._map) this._refit(asked); };
        control.fit(this._docked);
      }
      this._containerWidth = box.offsetWidth;
    },
    // What a card shows changed. It grows on its own side of the pin, or on the
    // other when that has far more room. The map stays where it is, unless the
    // reader asked for more than there is room for.
    _refit(asked = false) {
      const box = this._container;
      this._updateLayout();
      if (this._docked) return;
      const { lo, hi } = cardSpan(this._map);
      // A card still on its way in takes a late row along in the same movement.
      if (asked || this._map._panAnim?._inProgress) this._adjustPan();
      const pan = this._map._panAnim;
      const left = pan?._inProgress ? pan._startPos.add(pan._offset).subtract(this._map._getMapPanePos()).y : 0;
      const pin = this._map.latLngToContainerPoint(this._latlng).y + left + L.point(this._getAnchor()).y;
      const above = pin + L.point(this.options.offset).y - TIP_HEIGHT - lo;
      const below = hi - pin - this._belowY - TIP_HEIGHT;
      box.style.setProperty('--card-max', Math.max(LEAST_CARD, hi - lo - TIP_HEIGHT) + 'px');
      const need = box.offsetHeight;
      const [room, other] = this._opensBelow ? [below, above] : [above, below];
      if (need > room && other > room + LEAST_CARD) this._opensBelow = !this._opensBelow;
      box.classList.toggle('popup-below', this._opensBelow);
      box.style.setProperty('--card-max', Math.max(LEAST_CARD, this._opensBelow ? below : above) + 'px');
      this._updatePosition();
    },
    _animateZoom(/** @type {any} */ e) { if (!this._docked) _animateZoom.call(this, e); },
    _updatePosition() {
      if (this._docked) {
        Object.assign(this._container.style, { transform: '', left: '', bottom: '' });
        return;
      }
      _updatePosition.call(this);
      // Leaflet hangs every card by its bottom edge.
      if (this._map && this._opensBelow) this._container.style.bottom = 'auto';
    },
    _adjustPan() {
      if (!this.options.autoPan) return;
      const map = this._map, card = this._container;
      if (map._panAnim) map._panAnim.stop();
      if (this._docked) {
        // Only a place has one spot to uncover.
        if (!this.options.ring) return;
        const pin = map.latLngToContainerPoint(this._latlng);
        const edge = card.getBoundingClientRect(), frame = map.getContainer().getBoundingClientRect();
        const clear = this.options.ring.radius + Math.max(0, this.options.ring.y) + CARD_GAP;
        // Where the card stands with the bottom bar showing, which can come back after.
        const cardTop = card.offsetParent.getBoundingClientRect().top - frame.top + card.offsetTop;
        const over = Math.round(pin.y + clear - cardTop);
        const under = Math.round(edge.right - frame.left + clear - pin.x);
        if (over <= 0 || under <= 0) return;
        // On its side a phone has its room beside the card.
        map.fire('autopanstart').panBy(phoneWidth.matches ? [0, over] : [-under, 0]);
        return;
      }
      const { lo, hi } = cardSpan(map);
      if (this.options.card) card.style.setProperty('--card-max', Math.max(LEAST_CARD, hi - lo - TIP_HEIGHT) + 'px');
      this._ownOffset ??= L.point(this.options.offset);
      const { x: offsetX, y: offsetY } = this._ownOffset;
      const anchor = L.point(this._getAnchor());
      const belowY = this.options.belowY ?? -offsetY - 2 * anchor.y;
      const pin = map.latLngToContainerPoint(this._latlng).add(anchor);
      const size = map.getSize(), zoom = map.getZoom();
      const width = card.offsetWidth, height = card.offsetHeight + TIP_HEIGHT;
      const covered = coveredLeft();

      /** @param {number} start @param {number} length @param {number} lo @param {number} hi */
      const toFit = (start, length, lo, hi) => {
        const over = Math.max(0, start + length - hi);
        return start - over < lo ? start - lo : over;
      };
      const wantX = toFit(pin.x + offsetX - width / 2, width, covered + (covered ? 10 : CARD_GAP), size.x - CARD_GAP);
      const wantY = (/** @type {number} */ top) => toFit(top, height, lo, hi);
      const centre = map.project(map.getCenter(), zoom);
      /** How far the map can really pan. @param {number} y */
      const reach = y => map.project(map.heldCenter(map.unproject(centre.add([wantX, y]), zoom), zoom), zoom).subtract(centre);

      const above = wantY(pin.y + offsetY - height);
      let pan = reach(above);
      const pinTop = pin.y - pan.y;
      const below = pan.y - above > 1 && hi - pinTop > pinTop - lo;
      if (below) pan = reach(wantY(pin.y + belowY));
      // The tip stays on the pin, so the card stops before its rounded corner.
      const most = Math.max(0, width / 2 - 30);
      const slide = Math.round(Math.max(-most, Math.min(most, pan.x - wantX)));

      L.setOptions(this, { offset: L.point(offsetX + slide, offsetY) });
      this._opensBelow = below;
      this._belowY = belowY;
      card.classList.toggle('popup-below', below);
      card.style.setProperty('--popup-top', belowY + TIP_HEIGHT + 'px');
      card.style.setProperty('--tip-slide', -slide + 'px');
      this._updatePosition();
      pan = pan.round();
      if (pan.x || pan.y) map.fire('autopanstart').panBy(pan);
    },
  });
}

// Every gesture and animation sets the view through _move or _animateZoom.
// Leaflet lets a pinch or a wheel leave the bounds and then pans back once the
// zoom has ended, a second movement that takes pins and lines with it. Held
// here, the view is never anywhere it has to come back from.
/** @param {any} map */
function holdViewInBounds(map) {
  /** @param {any} center @param {number} zoom */
  const held = (center, zoom) => {
    const c = map.project(center, zoom);
    const half = map.getSize().divideBy(2);
    const bounds = L.latLngBounds(map.options.maxBounds);
    const min = map.project(bounds.getNorthWest(), zoom).add(half);
    const max = map.project(bounds.getSouthEast(), zoom).subtract(half);
    /** @param {number} v @param {number} lo @param {number} hi */
    const clamp = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
    const x = clamp(c.x, min.x, max.x);
    const y = clamp(c.y, min.y, max.y);
    return x === c.x && y === c.y ? center : map.unproject([x, y], zoom);
  };
  map.heldCenter = held;
  const { _move, _animateZoom } = L.Map.prototype;
  map._move = function(/** @type {any} */ center, zoom = map._zoom, /** @type {any[]} */ ...rest) {
    return _move.call(map, held(center, zoom), zoom, ...rest);
  };
  map._animateZoom = function(/** @type {any} */ center, /** @type {number} */ zoom, /** @type {any[]} */ ...rest) {
    return _animateZoom.call(map, held(center, zoom), zoom, ...rest);
  };
}

// The browser starts each layer's zoom transition when that layer is ready to
// draw. On a busy phone the lines set off frames before the tiles and run ahead
// of them, so all of them are given one start time.
/** @param {any} map */
function startZoomTogether(map) {
  const { _animateZoom } = map;
  map._animateZoom = function(/** @type {any[]} */ ...args) {
    _animateZoom.apply(map, args);
    const now = document.timeline.currentTime;
    for (const a of map.getPane('mapPane').getAnimations({ subtree: true })) {
      if (/** @type {CSSTransition} */ (a).transitionProperty === 'transform') a.startTime = now;
    }
  };
}

// A drag during a zoom animation moves the map pane, and Leaflet would end the
// zoom on the centre it had set out for, throwing the view back by that much.
// It ends on the centre the drag has brought it to instead.
/** @param {any} map */
function letDragsJoinZoom(map) {
  const { _animateZoom, _onZoomTransitionEnd } = map;
  /** @type {any} */
  let paneAt = null;
  map._animateZoom = function(/** @type {any[]} */ ...args) {
    _animateZoom.apply(map, args);
    paneAt = map._getMapPanePos();
  };
  map._onZoomTransitionEnd = function() {
    if (map._animatingZoom && paneAt && !paneAt.equals(map._getMapPanePos())) map._animateToCenter = map.getCenter();
    _onZoomTransitionEnd.call(map);
  };
}

// Leaflet ignores fingers that land while a zoom animation runs, so the whole
// pinch would be lost. The zoom ends on the view it shows at that moment
// instead, and the pinch goes on from there.
/** @param {any} map */
function letPinchesJoinZoom(map) {
  const { _animateZoom, _onZoomTransitionEnd: endZoom } = map;
  const pinch = map.touchZoom;
  const { _onTouchStart } = pinch;
  let run = 0;
  /** @type {any} */
  let paneAt = null;
  map._animateZoom = function(/** @type {any[]} */ ...args) {
    // Leaflet's end timer is never cancelled, so one left over from a zoom
    // that ended early would cut the next one short.
    const own = ++run;
    const end = map._onZoomTransitionEnd;
    map._onZoomTransitionEnd = () => { if (own === run) end.call(map); };
    _animateZoom.apply(map, args);
    map._onZoomTransitionEnd = end;
    paneAt = map._getMapPanePos();
  };
  const endZoomAsShown = () => {
    // Leaflet's proxy element carries the centre and the scale of the view.
    const at = new DOMMatrixReadOnly(getComputedStyle(map._proxy).transform);
    const zoom = map.getScaleZoom(at.a, 1);
    const dragged = map._getMapPanePos().subtract(paneAt);
    map._animateToZoom = zoom;
    map._animateToCenter = map.unproject(L.point(at.e, at.f).subtract(dragged), zoom);
    // Set early, so the pins are grouped as during a pinch from the first redraw.
    pinch._zooming = true;
    endZoom.call(map);
    pinch._zooming = false;
  };
  // Leaflet holds on to the listener it was enabled with.
  const enabled = pinch.enabled();
  pinch.disable();
  pinch._onTouchStart = function(/** @type {TouchEvent} */ e) {
    if (map._animatingZoom && e.touches && e.touches.length === 2 && !pinch._zooming) endZoomAsShown();
    _onTouchStart.call(pinch, e);
  };
  if (enabled) pinch.enable();
}

// Beside the list column the map can go further west, or a pin near that edge
// of the world could never come out from under it.
export function worldBounds() {
  return L.latLngBounds([[-90, coveredLeft() ? -290 : -200], [90, 200]]);
}

// The home map and a route's own map move by the same rules, so a fix to how
// layers follow the tiles reaches both.
/** @returns {any} */
export function createMap() {
  const map = L.map('map', {
    zoomControl: true,
    attributionControl: false,
    maxBounds: worldBounds(),
    maxBoundsViscosity: 1.0,
    // A pinch stops at the zoom limits instead of passing them and springing
    // back.
    bounceAtZoomLimits: false,
    markerZoomAnimation: false,
    // enableWheelZoom animates the wheel instead of Leaflet's stepped zoom.
    scrollWheelZoom: false,
    // Default zoomSnap (integer release): zoomSnap:0 makes the touch pinch
    // re-round the tile pixel-origin every fractional frame, which vibrates
    // the map.
    renderer: L.svg()
  });
  holdViewInBounds(map);
  startZoomTogether(map);
  letPinchesJoinZoom(map);
  letDragsJoinZoom(map);
  enableWheelZoom(map);
  return map;
}

/** @param {any} map @param {HTMLElement} canvas @returns {() => void} */
export function followZoomAnim(map, canvas) {
  canvas.classList.add('leaflet-zoom-animated');
  /** @param {{ zoom: number, center: any }} e */
  const onZoomAnim = e => rideZoomAnim(map, canvas, e);
  map.on('zoomanim', onZoomAnim);
  return () => map.off('zoomanim', onZoomAnim);
}
