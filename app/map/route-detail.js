import {
  GPX_NS, ROUTE_COLOR, TRACK_COLORS, displayRegion, formatDistance, formatElevation,
  grpNum, setActiveTab, setCrumb, state,
} from '../core.js';
import { gpxUrlFor, isReadOnly } from '../server.js';
import { collapseCreditOnPhone } from './map-panel.js';
import { DEFAULT_CONFIG, getShowField, isImperial } from '../prefs.js';
import { addTileLayersToMap, applyCoverMinZoom, cleanupMap, createMap, mapScheduler } from './map-layers.js';
import {
  STEADY_LINE, adjustTrailStrokes, applyNonScalingStroke, bindTrailStrokeMotion, fetchGpxText,
  parseGpxTracks, simplifyRouteForZoom,
} from './route-layer.js';
import { DIFFICULTIES, PENCIL, linkParts, shownDate } from './popups.js';
import { findRouteByKey, openEditTrailMetadataModal, routeIsMoving } from '../routes/route-meta.js';
import { getTrailWeightFactor } from '../theme.js';
import { wrappedRouter } from '../router.js';
import { t } from '../i18n.js';
import { routes } from '../store.js';
import {
  AppError, Stars, TagIcon, html as vhtml, mountExtra, mountPage, useEffect, useLayoutEffect, useRef, useState,
} from '../view.js';
import { parseXml } from '../trusted-types.js';

/** @typedef {import('./route-layer.js').LeafletMap} LeafletMap */
/** @typedef {import('./route-layer.js').LeafletLayer} LeafletLayer */
/** @typedef {import('./route-layer.js').GpxPoint} GpxPoint */
/** @typedef {import('./route-layer.js').GpxTrack} GpxTrack */
/** @typedef {{ lat: number, lon: number, sym: string, name: string, desc: string }} GpxWaypoint */
/** @typedef {{ distance: number, gain: number, loss: number, maxEle: number }} TrackStats */
/** @typedef {ReturnType<typeof mapScheduler>} MapScheduler */
/** @typedef {{ type: 'Feature', geometry: { type: 'LineString', coordinates: Array<Array<number | null>> }, properties: {} }} ElevFeature */

// Waypoint rendering helpers. leaflet-gpx skips creating a marker if
// wptIcons[''] is null (just logs a warning), so we feed it a
// placeholder icon to trigger its 'addpoint' event, then replace the
// icon with a fresh per-waypoint instance and close the popup it
// auto-opens during construction. Sharing one L.divIcon across many
// markers caused stale popup content (rendered as "[object Object]"
// for waypoints past the first) when we tried supplying it directly.
function makeWaypointIcon() {
  return new L.DivIcon({
    className: 'gpx-waypoint-icon',
    iconSize: [10, 10],
    iconAnchor: [5, 5],
    html: '',
  });
}
const WAYPOINT_PLACEHOLDER_ICON = makeWaypointIcon();
/** @param {LeafletLayer} gpxLayer */
function attachWaypointHandlers(gpxLayer) {
  gpxLayer.on('addpoint', function(/** @type {any} */ e) {
    if (e.point_type !== 'waypoint') return;
    const m = e.point;
    const symEl = e.element && (e.element.getElementsByTagName('sym')[0]);
    m._ferdSym = symEl ? symEl.textContent.trim() : '';
    try { m.setIcon(makeWaypointIcon()); } catch (_) {}
    try { m.closePopup(); } catch (_) {}
  });
}

// Detail-view elevation series are strided to at most this many samples;
// the profile is unchanged at chart resolution.
const MAX_ELEV_POINTS = 3000;
// Uniform-stride decimation keeping the first and last sample.
/**
 * @template T
 * @param {T[]} coords
 * @param {number} max
 * @returns {T[]}
 */
function decimateCoords(coords, max) {
  if (!Array.isArray(coords) || coords.length <= max) return coords;
  const step = (coords.length - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(coords[Math.round(i * step)]);
  return out;
}

/**
 * @param {string} xmlText
 * @returns {GpxWaypoint[]}
 */
function parseGpxWaypoints(xmlText) {
  const doc = parseXml(xmlText, 'text/xml');
  let wpts = doc.getElementsByTagNameNS(GPX_NS, 'wpt');
  if (wpts.length === 0) wpts = doc.getElementsByTagName('wpt');
  /** @type {GpxWaypoint[]} */
  const out = [];
  for (let i = 0; i < wpts.length; i++) {
    const w = wpts[i];
    const lat = parseFloat(w.getAttribute('lat') || '');
    const lon = parseFloat(w.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // Only render waypoints with an explicit <sym>; waypoints without
    // are typically routing artifacts from tools like gpx.studio or
    // Google Maps (geocoded via-points), not user-marked POIs.
    const symEl = w.getElementsByTagNameNS(GPX_NS, 'sym')[0] || w.getElementsByTagName('sym')[0];
    const sym = symEl ? (symEl.textContent || '').trim() : '';
    if (!sym) continue;
    const nameEl = w.getElementsByTagNameNS(GPX_NS, 'name')[0] || w.getElementsByTagName('name')[0];
    const descEl = w.getElementsByTagNameNS(GPX_NS, 'desc')[0] || w.getElementsByTagName('desc')[0];
    out.push({
      lat, lon, sym,
      name: nameEl ? nameEl.textContent || '' : '',
      desc: descEl ? descEl.textContent || '' : '',
    });
  }
  return out;
}

// Skip waypoints within this radius (m) of the route's start/end so
// they don't visually collide with the start/end markers (common for
// loop routes where the GPX records the start point as a waypoint).
const WAYPOINT_ENDPOINT_SUPPRESS_M = 75;
/**
 * @param {LeafletMap} map
 * @param {GpxWaypoint[]} waypoints
 * @param {LeafletLayer | null} startLatLng
 * @param {LeafletLayer | null} endLatLng
 */
function addGpxWaypoints(map, waypoints, startLatLng, endLatLng) {
  for (const w of waypoints) {
    const ll = new L.LatLng(w.lat, w.lon);
    if (startLatLng && ll.distanceTo(startLatLng) < WAYPOINT_ENDPOINT_SUPPRESS_M) continue;
    if (endLatLng && ll.distanceTo(endLatLng) < WAYPOINT_ENDPOINT_SUPPRESS_M) continue;
    const m = new L.Marker(ll, { icon: makeWaypointIcon() });
    // An element, so Leaflet shows the GPX's text as text.
    const body = document.createElement('div');
    body.appendChild(document.createElement('b')).textContent = w.name;
    if (w.desc) body.append(document.createElement('br'), w.desc);
    m.bindPopup(body, { closeButton: false });
    m.addTo(map);
  }
}

/**
 * @param {GpxPoint[]} points
 * @returns {TrackStats}
 */
function computeTrackStats(points) {
  let distance = 0, gain = 0, loss = 0, maxEle = -Infinity;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1], curr = points[i];
    distance += new L.LatLng(prev.lat, prev.lon).distanceTo(new L.LatLng(curr.lat, curr.lon));
    if (curr.ele !== null && prev.ele !== null) {
      const diff = curr.ele - prev.ele;
      if (diff > 0) gain += diff; else loss -= diff;
      if (curr.ele > maxEle) maxEle = curr.ele;
    }
  }
  if (points.length > 0 && points[0].ele !== null && points[0].ele > maxEle) maxEle = points[0].ele;
  return { distance, gain, loss, maxEle };
}

/**
 * @param {GpxTrack} track
 * @returns {ElevFeature}
 */
function trackToGeoJSON(track) {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: track.points.map(p => [p.lon, p.lat, p.ele]) },
    properties: {},
  };
}

/** @param {string} routeKey */
export function renderTrailDetail(routeKey) {
  setActiveTab('routes', 'route');
  cleanupMap();
  if (!state.manifest) { mountPage(vhtml`<${RouteLoading} />`); return; }

  /** @type {import('../core.js').ManifestRoute | null} */
  let route = null;
  for (const region of state.manifest.regions) {
    for (const r of region.routes) {
      if (r.key === routeKey) { route = r; break; }
    }
    if (route) break;
  }
  if (!route) { setCrumb(t('routeDetail.notFoundCrumb'), true); mountPage(vhtml`<${AppError} msg=${t('routeDetail.notFound')} />`); return; }
  setCrumb(route.name, true);

  const color = ROUTE_COLOR;

  // The meta panel and crumb follow the store (RouteMeta, below);
  // the map and graphs are built once for this route's GPX.
  // The old top stats bar is gone; stats live on the elevation header now.
  const navStatsEl = document.getElementById('nav-stats-dynamic');
  if (navStatsEl) navStatsEl.replaceChildren();

  const isMultiTrack = !!(route.trackCount && route.trackCount > 1);
  mountPage(vhtml`<${RouteDetailLayout} routeKey=${routeKey} multi=${isMultiTrack} hasElevation=${!!route.hasElevation} />`);
  // Any multi-segment route: a fixed graph on top (whole route by default)
  // over a collapsible segment list. renderMultiTrack fills this in after the
  // GPX parses, so render a same-height shell now (title + graph +
  // toggle bar). Otherwise the container is 0-height until the parse lands,
  // the flex-grow map fills the gap, and populating it shrinks + re-fits the
  // map - a jarring "reload" a second or two in.
  const multiEl = document.getElementById('multi-elevation-container');
  if (multiEl) mountExtra(vhtml`<${MultiElevation} hasElevation=${!!route.hasElevation} />`, multiEl);

  const dvt = state.config.default_view_routes || DEFAULT_CONFIG.default_view_routes;
  const map = createMap();
  // Before the first view, as on the home map.
  applyCoverMinZoom(map);
  // Fit to the route's bbox up-front so the initial tile load is near
  // the route instead of the routes-default view, avoiding a
  // visible jump when GPX-driven fitBounds settles a moment later.
  // Also stashes the bbox as state._lastTrailBounds so the GPX-load
  // handlers and the ResizeObserver skip their own fitBounds (the
  // manifest bbox includes waypoints, while gpx.getBounds() doesn't,
  // and reconciling produces a perceptible re-zoom).
  if (route.bbox && route.bbox.length === 4) {
    const bb = new L.LatLngBounds([route.bbox[0], route.bbox[1]], [route.bbox[2], route.bbox[3]]);
    map.fitBounds(bb, { padding: [40, 40] });
    state._lastTrailBounds = bb;
  } else {
    map.setView(dvt.center, dvt.zoom);
  }
  new L.AttributionControl({ prefix: false }).addTo(map);
  collapseCreditOnPhone(map);
  state.currentMap = map;
  const sched = mapScheduler(map);
  // Map container shrinks asynchronously as the elevation chart and
  // other detail-view widgets settle. Sync Leaflet's known size and
  // force a polyline repaint so the route stays drawn, but leave the
  // viewport alone — refitting against the new size would zoom-jump
  // a moment after the initial bbox fit, which is jarring.
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(function() {
      map.invalidateSize();
      // Repaint vector layers only. Redrawing the tile layer here forces a
      // full tile reload (a visible flash) on every resize - e.g. when the
      // graph section is collapsed - which invalidateSize already handles.
      map.eachLayer(function(/** @type {LeafletLayer} */ l) { if (typeof l.redraw === 'function' && !(l instanceof L.TileLayer)) l.redraw(); });
      adjustTrailStrokes();
    });
    ro.observe(map.getContainer());
    state._currentMapResizeObserver = ro;
  }
  // Keep route stroke widths constant through zoom (desktop) and settle at
  // rest (all devices); see bindTrailStrokeMotion for the per-pointer split.
  bindTrailStrokeMotion(map);
  addTileLayersToMap(map);

  // Show the on-map elevation position marker only while an elevation
  // chart is hovered or touched. Uses pointer events so a single code
  // path covers mouse, touch, and pen; the corresponding CSS rule
  // hides .height-focus when .elev-hover is absent.
  const mapEl = map.getContainer();
  ['elevation-container', 'multi-elevation-container'].forEach(function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const show = function() { mapEl.classList.add('elev-hover'); };
    const hide = function() { mapEl.classList.remove('elev-hover'); };
    el.addEventListener('pointerenter', show);
    el.addEventListener('pointerdown', show);
    el.addEventListener('pointerleave', hide);
    el.addEventListener('pointerup', hide);
    el.addEventListener('pointercancel', hide);
  });

  // Expand-map toggle: hides the elevation chart and metadata panel.
  const layoutEl = /** @type {HTMLElement} */ (document.querySelector('.detail-layout'));
  class ExpandControl extends L.Control {
    static defaultOptions = { position: 'topright' };
    onAdd() {
      const btn = L.DomUtil.create('a', 'leaflet-bar leaflet-control map-expand-btn');
      btn.href = '#';
      btn.title = t('routeDetail.expandMap');
      btn.setAttribute('role', 'button');
      btn.setAttribute('aria-label', btn.title);
      mountExtra(vhtml`<${ExpandIcons} />`, btn);
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', function(/** @type {Event} */ e) {
        L.DomEvent.preventDefault(e);
        const expanded = layoutEl.classList.toggle('map-expanded');
        btn.title = t(expanded ? 'routeDetail.collapseMap' : 'routeDetail.expandMap');
        btn.setAttribute('aria-label', btn.title);
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduce) {
          map.invalidateSize();
        } else {
          const start = performance.now();
          const tick = function(/** @type {number} */ now) {
            map.invalidateSize({ animate: false, pan: false });
            if (now - start < 320) sched.frame(tick);
          };
          sched.frame(tick);
        }
      });
      return btn;
    }
  };
  map.addControl(new ExpandControl());
  class EditControl extends L.Control {
    static defaultOptions = { position: 'bottomleft' };
    onAdd() {
      const div = L.DomUtil.create('div', 'leaflet-control');
      mountExtra(vhtml`<${EditButton} routeKey=${routeKey} />`, div);
      L.DomEvent.disableClickPropagation(div);
      return div;
    }
  };
  map.addControl(new EditControl());

  if (route.plannedFile && route.completed) {
    fetchGpxText(gpxUrlFor(route.plannedFile)).then(sched.live(function(/** @type {string} */ plannedText) {
      const plannedLayer = new L.GPX(plannedText, {
        async: true,
        polyline_options: { ...STEADY_LINE, color: ROUTE_COLOR, opacity: 0.35, weight: 4 * getTrailWeightFactor(), dashArray: '8 6' },
        markers: { startIcon: null, endIcon: null, wptIcons: { '': WAYPOINT_PLACEHOLDER_ICON } },
      });
      attachWaypointHandlers(plannedLayer);
      plannedLayer.on('loaded', sched.live(function(/** @type {any} */ e) {
        applyNonScalingStroke(e.target);
        simplifyRouteForZoom(e.target, map.getZoom());
        map.on('zoomend', function() { simplifyRouteForZoom(e.target, map.getZoom()); });
      })).addTo(map);
    })).catch(function() {});
  }

  if (isMultiTrack) renderMultiTrack(map, route, sched);
  else renderSingleTrack(map, route, color, sched);
}

// The unit goes on the last number of an axis, in the reader's own number
// format; the library writes en-US numbers and hangs the unit off the axis end.
/** @param {SVGGElement} group @param {(n: string) => string} withUnit */
function dressTicks(group, withUnit) {
  const ticks = [...group.querySelectorAll('.tick text')];
  ticks.forEach((el, i) => {
    const raw = (el.textContent || '').replace(/,/g, '');
    const n = grpNum(Number(raw), (raw.split('.')[1] || '').length);
    el.textContent = i === ticks.length - 1 ? withUnit(n) : n;
  });
  return /** @type {SVGTextElement | undefined} */ (ticks[ticks.length - 1]);
}

/** @param {any} control */
function dressChart(control) {
  const chart = control._chart;
  const { distance, altitude } = chart._props.axes;
  const { xAttr, yAttr } = chart.options;
  const far = isImperial() ? 'unit.mi' : 'unit.km';
  const high = isImperial() ? 'unit.ft' : 'unit.m';
  if (distance) Object.assign(distance, {
    label: '',
    onAxisMount(/** @type {SVGGElement} */ group) {
      const last = dressTicks(group, n => t(far, { n }));
      if (!last) return;
      const at = Number(/translate\(([-\d.]+)/.exec(last.parentElement?.getAttribute('transform') || '')?.[1] || 0);
      const over = at + last.getComputedTextLength() / 2 - control._width() - CHART_MARGINS.right + 4;
      if (over > 0) last.setAttribute('x', String(-over));
    },
  });
  if (altitude) Object.assign(altitude, {
    label: '',
    onAxisMount(/** @type {SVGGElement} */ group) {
      dressTicks(group, n => t(high, { n }));
      let top = null;
      for (const item of chart._data || []) if (!top || item[yAttr] > top[yAttr]) top = item;
      if (!top) return;
      const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ring.setAttribute('class', 'elev-top');
      ring.setAttribute('r', '3.5');
      ring.setAttribute('cx', String(chart._x(top[xAttr])));
      ring.setAttribute('cy', String(chart._y(top[yAttr])));
      group.append(ring);
    },
  });
  chart._props.tooltipItems = {
    here: {
      name: 'here', order: 1,
      value: (/** @type {any} */ item) => t(high, { n: grpNum(Math.round(item[yAttr])) }) + ', ' + t(far, { n: grpNum(item[xAttr], 1) }),
    },
  };
}

// The library keeps 62px under the plot for legends this page does not show;
// .detail-elev-graph crops what the axis numbers leave of it.
const CHART_MARGINS = { top: 16, right: 20, bottom: 62, left: 60 };

/** @param {LeafletMap} map @param {string} div @param {any} polyline */
function addElevationControl(map, div, polyline) {
  const control = L.control.elevation({
    theme: 'custom-theme', detached: true, elevationDiv: div, height: 200, imperial: isImperial(),
    margins: { ...CHART_MARGINS, left: isImperial() ? 72 : CHART_MARGINS.left },
    slope: false, speed: false, acceleration: false, time: false,
    legend: false, summary: false, ruler: false, downloadLink: false, closeBtn: false,
    almostOver: false, distanceMarkers: false, autofitBounds: false, fitBounds: false,
    polyline,
  });
  const render = control._renderChart;
  // The library registers its axes again before every redraw.
  control._renderChart = function(/** @type {any} */ props) { dressChart(control); return render.call(control, props); };
  return control.addTo(map);
}

/** @param {HTMLElement} title @param {HTMLElement} graph @param {boolean} open */
function showGraph(title, graph, open) {
  title.classList.toggle('collapsed', !open);
  title.setAttribute('aria-expanded', String(open));
  graph.classList.toggle('collapsed', !open);
}

// The title bar hides the graph and the map grows into the space.
/** @param {HTMLElement} title @param {HTMLElement} graph */
function wireGraphToggle(title, graph) {
  const toggle = () => showGraph(title, graph, title.classList.contains('collapsed'));
  title.addEventListener('click', toggle);
  title.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
  });
}

/**
 * @param {LeafletMap} map
 * @param {import('../core.js').ManifestRoute} route
 * @param {string} color
 * @param {MapScheduler} sched
 */
function renderSingleTrack(map, route, color, sched) {
  const title = document.getElementById('single-elev-title');
  const graph = document.getElementById('elevation-container');
  if (title && graph) wireGraphToggle(title, graph);
  /** @type {any} */
  let elevationControl = null;
  let maxEle = -Infinity;
  if (route.hasElevation) {
    elevationControl = addElevationControl(map, '#elevation-container',
      { ...STEADY_LINE, color: color, opacity: 0.9, weight: 5 * getTrailWeightFactor() });
    state.currentElevation = elevationControl;
  }

  // Pre-fetch the GPX text (auth-aware, SW-cached) rather than handing
  // L.GPX a URL: its internal XHR can't carry the bearer token a
  // cross-origin client needs.
  fetchGpxText(gpxUrlFor(route.file)).then(sched.live(function(/** @type {string} */ gpxText) {
  const singleGpx = new L.GPX(gpxText, {
    async: true,
    polyline_options: { ...STEADY_LINE, color: color, opacity: 0.9, weight: 5 * getTrailWeightFactor() },
    markers: { startIcon: null, endIcon: null, wptIcons: { '': WAYPOINT_PLACEHOLDER_ICON } },
  });
  attachWaypointHandlers(singleGpx);
  singleGpx.on('loaded', sched.live(function(/** @type {any} */ e) {
    const gpx = e.target;
    const bounds = gpx.getBounds();
    if (bounds.isValid() && !state._lastTrailBounds) {
      state._lastTrailBounds = bounds;
      map.fitBounds(bounds, { padding: [40, 40] });
    }
    applyNonScalingStroke(gpx);
    // adjustTrailStrokes keeps the lines of this renderer at a constant
    // width through a zoom.
    gpx.eachLayer(function(/** @type {LeafletLayer} */ l) { if (!state._detailRenderer && l._renderer) state._detailRenderer = l._renderer; });
    // Polylines may be in the SVG DOM with correct coords but unpainted
    // until the renderer next ticks. Force a redraw, then renormalize
    // stroke widths in case adjustTrailStrokes ran mid-zoom-animation
    // and left them counter-scaled against a now-stale scale value.
    gpx.eachLayer(function(/** @type {LeafletLayer} */ l) { if (typeof l.redraw === 'function') l.redraw(); });
    adjustTrailStrokes();

    /** @type {LeafletLayer[]} */
    const layers = [];
    gpx.eachLayer(function(/** @type {LeafletLayer} */ layer) { if (layer.getLatLngs) layers.push(layer); });
    if (layers.length > 0) {
      const latlngs = layers[0].getLatLngs();
      const flat = Array.isArray(latlngs[0]) ? latlngs.flat() : latlngs;
      if (flat.length > 1) {
        const startLL = flat[0];
        const endLL = flat[flat.length - 1];
        addStartEndMarkers(map, startLL, endLL);
        // Drop waypoints that are routing artifacts (no <sym>) or sit
        // on top of the start/end markers.
        gpx.eachLayer(function(/** @type {LeafletLayer} */ layer) {
          if (!layer.options || layer.options.type !== 'waypoint' || !layer.getLatLng) return;
          if (!layer._ferdSym) { gpx.removeLayer(layer); return; }
          const ll = layer.getLatLng();
          if (ll.distanceTo(startLL) < WAYPOINT_ENDPOINT_SUPPRESS_M
              || ll.distanceTo(endLL) < WAYPOINT_ENDPOINT_SUPPRESS_M) {
            gpx.removeLayer(layer);
          }
        });
      }
    }

    // Thin the track to screen resolution at the current zoom and re-thin
    // on zoomend (matches the index map and multi-segment view), so a very
    // large single-track import stays responsive. Douglas-Peucker keeps the
    // endpoints, and the elevation data was already captured from the full
    // line via addline, so striding stays independent.
    simplifyRouteForZoom(gpx, map.getZoom());
    map.on('zoomend', function() { simplifyRouteForZoom(gpx, map.getZoom()); });

    const figures = document.getElementById('elev-figures');
    /** @type {TrackStats} */
    const stats = { distance: gpx.get_distance(), gain: gpx.get_elevation_gain(), loss: gpx.get_elevation_loss(), maxEle };
    if (figures) mountExtra(vhtml`<${Figures} stats=${stats} hasElevation=${!!route.hasElevation} />`, figures);
  })).on('addline', sched.live(function(/** @type {any} */ e) {
    if (!elevationControl) return;
    // For a very large track, stride the elevation series the same way the
    // multi-segment view does, so the chart stays cheap. leaflet-gpx
    // stores elevation in each latlng's meta.ele.
    const raw = e.line.getLatLngs();
    const flat = Array.isArray(raw) && Array.isArray(raw[0]) ? [].concat.apply([], raw) : raw;
    for (const ll of flat) if (ll.meta && ll.meta.ele != null && ll.meta.ele > maxEle) maxEle = ll.meta.ele;
    // Snapshot the coordinates now: addData defers until the chart's
    // modules load, and by then simplifyRouteForZoom has swapped the
    // line's latlngs for thinned copies that carry no meta.ele.
    const coords = flat.map(function(/** @type {any} */ ll) { return [ll.lng, ll.lat, (ll.meta && ll.meta.ele != null) ? ll.meta.ele : 0]; });
    elevationControl.addData({ type: 'Feature', geometry: { type: 'LineString', coordinates: flat.length > MAX_ELEV_POINTS ? decimateCoords(coords, MAX_ELEV_POINTS) : coords }, properties: {} });
  })).addTo(map);
  })).catch(function(err) { console.warn('[ferd] gpx load failed', err); });
}

/**
 * @param {LeafletMap} map
 * @param {import('../core.js').ManifestRoute} route
 * @param {MapScheduler} sched
 */
function renderMultiTrack(map, route, sched) {
  fetchGpxText(gpxUrlFor(route.file))
    .then(sched.live(function(/** @type {string} */ xmlText) {
      const tracks = parseGpxTracks(xmlText);
      if (tracks.length === 0) return;
      {
        const firstPt = tracks[0].points[0];
        const last = tracks[tracks.length - 1];
        const lastPt = last.points[last.points.length - 1];
        const startLL = firstPt ? new L.LatLng(firstPt.lat, firstPt.lon) : null;
        const endLL = lastPt ? new L.LatLng(lastPt.lat, lastPt.lon) : null;
        addGpxWaypoints(map, parseGpxWaypoints(xmlText), startLL, endLL);
      }

      /** @type {TrackStats[]} */
      const allStats = [];
      const bounds = new L.LatLngBounds();
      /** @type {LeafletLayer[]} */
      const detailPolylines = [];

      const container = document.getElementById('multi-elevation-container');

      // Map polylines + per-segment stats for every track.
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        const tc = TRACK_COLORS[i % TRACK_COLORS.length];
        allStats.push(computeTrackStats(track.points));
        for (const p of track.points) bounds.extend([p.lat, p.lon]);
        const latlngs = track.points.map(p => [p.lat, p.lon]);
        detailPolylines.push(new L.Polyline(latlngs, { ...STEADY_LINE, color: tc, opacity: 0.9, weight: 5 * getTrailWeightFactor() }).addTo(map));
      }

      if (container) {
        // A fixed graph on top (default: the whole route) plus a
        // collapsible list of segments below. Clicking a segment swaps the
        // graph in place, marks the row active, and highlights that segment
        // on the map; clicking it again returns to the whole-route profile.
        // Opening the list pushes the details below it down and holds the map
        // at its height, since a resize is a visible tile reload. Its first
        // row is the whole route.
        const hasElevation = !!route.hasElevation;
        mountExtra(vhtml`<${MultiElevation} tracks=${tracks} stats=${allStats} hasElevation=${hasElevation} />`, container);

        // Whole-route and per-segment elevation features (strided).
        /** @type {number[][]} */
        const wholeCoords = [];
        for (const tr of tracks) for (const p of tr.points) if (p.ele !== null) wholeCoords.push([p.lon, p.lat, p.ele]);
        /** @type {ElevFeature | null} */
        const wholeFeat = wholeCoords.length > 1
          ? { type: 'Feature', geometry: { type: 'LineString', coordinates: decimateCoords(wholeCoords, MAX_ELEV_POINTS) }, properties: {} }
          : null;
        /** @param {number} i */
        function segFeat(i) {
          const f = trackToGeoJSON(tracks[i]);
          f.geometry.coordinates = decimateCoords(f.geometry.coordinates, MAX_ELEV_POINTS);
          return f;
        }

        const graphCtrl = hasElevation ? addElevationControl(map, '#detail-elev-graph', false) : null;
        if (graphCtrl) state.currentElevation = graphCtrl;
        const figures = document.getElementById('elev-figures');
        const labelEl = document.getElementById('elev-toggle-label');
        /**
         * @param {ElevFeature | null} feat
         * @param {string} color
         * @param {string} title
         * @param {TrackStats} stats
         */
        function setGraph(feat, color, title, stats) {
          if (container) container.style.setProperty('--track-color', color);
          if (labelEl) labelEl.textContent = title;
          if (figures) mountExtra(vhtml`<${Figures} stats=${stats} hasElevation=${hasElevation} />`, figures);
          if (!graphCtrl) return;
          try { graphCtrl.clear(); } catch {}
          if (feat) graphCtrl.addData(feat);
        }
        /** @param {number | null} active */
        function highlightSeg(active) {
          for (let k = 0; k < detailPolylines.length; k++) {
            const on = k === active;
            try {
              detailPolylines[k].setStyle({
                weight: (on ? 7 : 5) * getTrailWeightFactor(),
                opacity: active === null ? 0.9 : (on ? 1 : 0.4),
              });
              if (on && detailPolylines[k].bringToFront) detailPolylines[k].bringToFront();
            } catch {}
          }
        }

        const listEl = document.getElementById('elev-seg-list');
        // The whole route's row carries no number.
        /** @param {Element} row */
        const segOf = row => { const seg = row.getAttribute('data-seg'); return seg ? Number(seg) : null; };
        /** @type {number | null} */
        let activeSeg = null;
        /** @param {number | null} i */
        function selectSeg(i) {
          if (i === activeSeg) i = null;   // click the active row to clear
          activeSeg = i;
          if (listEl) listEl.querySelectorAll('.seg-row').forEach(function(r) {
            r.classList.toggle('active', segOf(r) === activeSeg);
            r.setAttribute('aria-pressed', String(segOf(r) === activeSeg));
          });
          if (activeSeg === null) { setGraph(wholeFeat, ROUTE_COLOR, t('routeDetail.wholeRoute'), totalStats(allStats)); highlightSeg(null); }
          else {
            setGraph(segFeat(activeSeg), TRACK_COLORS[activeSeg % TRACK_COLORS.length], partName(tracks[activeSeg], activeSeg).name, allStats[activeSeg]);
            highlightSeg(activeSeg);
          }
        }
        if (listEl) listEl.querySelectorAll('.seg-row').forEach(function(row) {
          row.addEventListener('click', function() { selectSeg(segOf(row)); });
        });
        // Default: whole-route profile.
        selectSeg(null);

        const toggle = /** @type {HTMLElement} */ (document.getElementById('elev-seg-toggle'));
        toggle.addEventListener('click', function() {
          const opening = toggle.classList.contains('collapsed');
          const layout = /** @type {HTMLElement} */ (toggle.closest('.detail-layout'));
          if (opening) holdMap(layout);
          toggle.classList.toggle('collapsed', !opening);
          toggle.setAttribute('aria-expanded', String(opening));
          if (!listEl) return;
          listEl.classList.toggle('collapsed', !opening);
          // Let go only once the list is shut: until then the page is taller
          // than the screen and the map would drop to its smallest height.
          if (!opening) Promise.allSettled(listEl.getAnimations().map(a => a.finished)).then(() => releaseMap(layout));
        });

        const titleBar = document.getElementById('detail-elev-title');
        const graphDiv = document.getElementById('detail-elev-graph');
        if (titleBar && graphDiv) wireGraphToggle(titleBar, graphDiv);

        // Clicking a segment on the map selects it (same as its list row),
        // revealing the graph if it was collapsed.
        detailPolylines.forEach(function(pl, i) {
          pl.on('click', function(/** @type {any} */ e) {
            if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
            if (titleBar && graphDiv) showGraph(titleBar, graphDiv, true);
            selectSeg(i);
          });
        });
      }
      if (bounds.isValid() && !state._lastTrailBounds) {
        state._lastTrailBounds = bounds;
        map.fitBounds(bounds, { padding: [40, 40] });
      }
      // Thin each segment to the screen resolution at the current zoom and
      // re-thin on zoomend, so pan/zoom re-projects only as many vertices
      // as are visible (mirrors the index map). The cached full geometry
      // restores detail as you zoom in.
      for (const pl of detailPolylines) simplifyRouteForZoom(pl, map.getZoom());
      map.on('zoomend', function() {
        for (const pl of detailPolylines) simplifyRouteForZoom(pl, map.getZoom());
      });
      // Register the polylines so adjustTrailStrokes re-projects them every
      // zoom/pan frame, keeping the stroke a constant pixel width instead of
      // scaling with the SVG transform mid-zoom (matches the index map).
      state._detailRenderer = detailPolylines.length ? detailPolylines[0]._renderer : null;
      map.eachLayer(function(/** @type {LeafletLayer} */ l) { if (typeof l.redraw === 'function') l.redraw(); });
      adjustTrailStrokes();
      const firstTrack = tracks[0];
      const lastTrack = tracks[tracks.length - 1];
      if (firstTrack.points.length > 0 && lastTrack.points.length > 0) {
        const sp = firstTrack.points[0];
        const ep = lastTrack.points[lastTrack.points.length - 1];
        addStartEndMarkers(map, new L.LatLng(sp.lat, sp.lon), new L.LatLng(ep.lat, ep.lon));
      }
    }));
}

/**
 * @param {LeafletMap} map
 * @param {LeafletLayer} startLatLng
 * @param {LeafletLayer} endLatLng
 */
export function addStartEndMarkers(map, startLatLng, endLatLng) {
  const startIcon = new L.DivIcon({ className: 'marker-start', html: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" fill="#00e05a" stroke="#fff" stroke-width="2"/></svg>', iconSize: [24, 24], iconAnchor: [12, 12] });
  const endIcon = new L.DivIcon({ className: 'marker-end', html: '<svg viewBox="0 0 32 32" width="32" height="32"><rect x="4" y="2" width="2" height="28" rx="1" fill="#fff" stroke="#2d333b" stroke-width="0.5"/><path d="M6 3h12c1 0 1.5.5 1 1.5L17 8l2 3.5c.5 1 0 1.5-1 1.5H6V3z" fill="#fff" stroke="#2d333b" stroke-width="0.5"/><rect x="7" y="4" width="4.5" height="4" fill="#2d333b"/><rect x="11.5" y="4" width="4.5" height="4" fill="#fff"/><rect x="7" y="8" width="4.5" height="4" fill="#fff"/><rect x="11.5" y="8" width="4.5" height="4" fill="#2d333b"/></svg>', iconSize: [32, 32], iconAnchor: [5, 30] });
  new L.Marker(startLatLng, { icon: startIcon }).bindPopup(t('routeDetail.start')).addTo(map);
  new L.Marker(endLatLng, { icon: endIcon }).bindPopup(t('routeDetail.end')).addTo(map);
}

function detailKeyInHash() {
  const seg = (location.hash || '').split('?')[0].split('/routes/route/')[1];
  return seg === undefined ? null : decodeURIComponent(seg);
}

// The router unmounts this view, so calling it from one of the view's own
// effects would tear the view down mid-flush and lose the new page's effects
// with it. Rebuild once the flush is done.
const rebuildLater = () => setTimeout(wrappedRouter, 0);

/** @param {{ children?: any }} props */
const RowIcon = ({ children }) => vhtml`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
const PIN = vhtml`<${RowIcon}><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/><//>`;
const MOUNTAIN = vhtml`<${RowIcon}><path d="m8 3 4 8 5-5 5 15H2L8 3z"/><//>`;
const LINK = vhtml`<${RowIcon}><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/><//>`;
const EXTERNAL = vhtml`<${RowIcon}><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><//>`;

// The detail page's metadata: the facts, tags and notes panel and the crumb.
// They follow the store, so an edit redraws them and leaves the map and
// graphs (built from the GPX) alone.
/** @param {{ routeKey: string }} props */
function RouteMeta({ routeKey }) {
  routes.value;
  const found = findRouteByKey(routeKey);
  const last = useRef(found);
  if (found) last.current = found;
  const shown = found || last.current;
  useEffect(() => { setCrumb(shown.route.name, true); }, [shown.route.name]);
  // Gone for good (deleted, or removed by a pull): leave the way the delete
  // flow always has, through the router's not-found view. A move is not that,
  // the edit form redirects to the new key.
  // A move can finish before this runs and have pointed the hash at the new
  // key already; rerouting then would build that page twice.
  useEffect(() => {
    if (!found && !routeIsMoving(routeKey) && detailKeyInHash() === routeKey) rebuildLater();
  }, [!!found]);
  // The map and graphs are drawn from the files the page was built with, and
  // a completed flip swaps the walked and planned files under the same key.
  const files = found ? found.route.file + '|' + (found.route.plannedFile || '') : null;
  const builtFiles = useRef(files);
  useEffect(() => {
    if (files && files !== builtFiles.current) rebuildLater();
  }, [files]);
  if (!found) return null;

  return vhtml`<${RouteDetails} route=${found.route} region=${found.region.name} />`;
}

const CHEVRON = vhtml`<${RowIcon}><path d="m6 9 6 6 6-6"/><//>`;

/** How much of a folded text is out of sight: tags are counted, other text is 0 or 1. @param {HTMLElement} el */
function outOfSight(el) {
  const tags = /** @type {HTMLElement[]} */ ([...el.querySelectorAll('.route-tag')]);
  if (tags.length > 1) return tags.filter(tag => tag.offsetTop > tags[0].offsetTop).length;
  const part = tags[0] || el;
  return part.scrollHeight > part.clientHeight + 1 || part.scrollWidth > part.clientWidth + 1 ? 1 : 0;
}

// Something open below the map makes the page taller than the screen. The map
// keeps the height it had and the page scrolls, since a resize would move it.
/** @param {HTMLElement} layout */
function holdMap(layout) {
  const map = document.getElementById('map');
  if (!map || layout.classList.contains('details-open')) return;
  layout.style.setProperty('--map-held', map.getBoundingClientRect().height + 'px');
  layout.classList.add('details-open');
}
/** @param {HTMLElement} layout */
function releaseMap(layout) {
  layout.classList.toggle('details-open', !!layout.querySelector('.route-fold.open, .elev-segments-list:not(.collapsed)'));
}

// One detail that is cut short until it is pressed. Each opens on its own, and
// only a detail that is actually cut gets a button.
/** @param {{ kind: string, icon?: any, children?: any }} props */
function Fold({ kind, icon, children }) {
  const row = useRef(/** @type {HTMLElement | null} */ (null));
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(0);
  const layoutEl = () => /** @type {HTMLElement | null} */ (row.current && row.current.closest('.detail-layout'));
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || open) return;
    // Measured without its button, whose line a note can use for text instead.
    const measure = () => {
      el.classList.remove('cut');
      const count = outOfSight(/** @type {HTMLElement} */ (el.querySelector('.route-cut')));
      el.classList.toggle('cut', count > 0);
      setHidden(count);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, hidden, children]);
  useLayoutEffect(() => {
    const layout = layoutEl();
    if (!open || !layout) return;
    return () => releaseMap(layout);
  }, [open]);
  const toggle = () => {
    const layout = layoutEl();
    if (!open && layout) holdMap(layout);
    setOpen(!open);
  };
  const word = t(open ? 'popup.less' : 'popup.more');
  const count = kind === 'tags' && !open ? '+' + hidden : '';
  return vhtml`<div class=${'route-fold route-' + kind + (icon ? ' route-fact' : '') + (hidden ? ' cut' : '') + (open ? ' open' : '')} ref=${row}>
    ${icon}<div class="route-cut" dir="auto">${children}</div>
    ${hidden ? vhtml`<button type="button" class="route-more" aria-expanded=${open ? 'true' : 'false'}
      aria-label=${icon ? word + (count && ' ' + count) : null} onClick=${toggle}>${icon ? count : word}${CHEVRON}</button>` : null}
  </div>`;
}

/** @param {{ route: import('../core.js').ManifestRoute, region: string }} props */
function RouteDetails({ route, region }) {
  let href = '';
  if (route.source) {
    try {
      const u = new URL(route.source, location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href;
    } catch {}
  }
  const day = route.completed ? shownDate(route.date_completed) : '';
  const difficulty = route.difficulty && (DIFFICULTIES[route.difficulty] ? t(DIFFICULTIES[route.difficulty]) : route.difficulty);
  const tags = getShowField('tags') && Array.isArray(route.tags) ? route.tags : [];
  const notes = getShowField('note') && route.notes;
  const link = href && vhtml`<a class="route-source" href=${href} target="_blank" rel="noopener noreferrer"
    title=${linkParts(href).host} aria-label=${t('popup.source') + ': ' + linkParts(href).host}><span class="route-host">${linkParts(href).host}</span>${EXTERNAL}</a>`;
  return vhtml`<div class=${'route-meta-panel' + (notes ? ' with-notes' : '')}>
    <div class="route-facts">
      <div class="route-fact route-status"><span class=${'dot' + (route.completed ? ' done' : '')}></span><span>${t(route.completed ? 'popup.completed' : 'popup.planned')}${day ? ' ' + day : ''}</span>
        ${route.rating && getShowField('rating') ? vhtml`<${Stars} rating=${route.rating} />` : null}</div>
      ${region ? vhtml`<${Fold} kind="region" icon=${PIN}>${displayRegion(region)}<//>` : null}
      ${difficulty || link ? vhtml`<div class="route-fact">${difficulty ? vhtml`${MOUNTAIN}<span class="route-difficulty">${difficulty}</span>` : LINK}${link}</div>` : null}
      ${tags.length ? vhtml`<${Fold} kind="tags" icon=${vhtml`<${TagIcon} />`}>${tags.map((tag, i) =>
        vhtml`<span class="route-tag">${tag}${i < tags.length - 1 ? ',' : ''}</span> `)}<//>` : null}
    </div>
    ${notes ? vhtml`<${Fold} kind="notes">${notes}<//>` : null}
  </div>`;
}

// The rest of the page's markup. The map, the GPX parse and the elevation
// charts stay imperative and are built once into these; nothing below reads
// the store, so they never redraw over what Leaflet added.

function RouteLoading() {
  return vhtml`<div class="app-state" aria-busy="true"><p class="ui-hint" role="status">${t('routes.loading')}</p></div>`;
}

/** @param {{ routeKey: string, multi: boolean, hasElevation: boolean }} props */
function RouteDetailLayout({ routeKey, multi, hasElevation }) {
  let elevation;
  if (multi) {
    elevation = vhtml`<div id="multi-elevation-container"></div>`;
  } else if (hasElevation) {
    // Single-track: same collapsible graph-title + graph as the
    // many-segment view, so single and multi look and behave alike.
    elevation = vhtml`<${GraphTitle} id="single-elev-title" />
      <div class="detail-elev-graph" id="elevation-container" style=${'--track-color:' + ROUTE_COLOR}></div>`;
  } else {
    elevation = vhtml`<${NoElevationBar} />`;
  }
  return vhtml`<div class="detail-layout">
    <div id="map"></div>
    ${elevation}
    <div id="route-meta-mount"><${RouteMeta} routeKey=${routeKey} /></div>
  </div>`;
}

// The numbers of the route, or of the selected segment. Without stats it holds
// their place while the GPX loads.
/** @param {{ stats?: TrackStats, hasElevation: boolean }} props */
function Figures({ stats, hasElevation }) {
  /** @type {Array<[string, string]>} */
  const all = [['routeDetail.distance', stats ? formatDistance(stats.distance) : '']];
  if (hasElevation && (!stats || Number.isFinite(stats.maxEle))) {
    all.push(
      ['routeDetail.climb', stats ? formatElevation(stats.gain) : ''],
      ['routeDetail.descent', stats ? formatElevation(stats.loss) : ''],
      ['routeDetail.highest', stats ? formatElevation(stats.maxEle) : ''],
    );
  }
  return vhtml`${all.map(([label, value]) => vhtml`<span class="elev-figure" key=${label}><b>${value || '\u00a0'}</b><span>${t(label)}</span></span>`)}`;
}

/** @param {{ id?: string }} props */
function GraphTitle({ id }) {
  return vhtml`<div class="detail-elev-title" id=${id} role="button" tabindex="0" aria-expanded="true" title=${t('routeDetail.toggleGraph')}>
    <span class="elev-figures" id="elev-figures"><${Figures} hasElevation=${true} /></span></div>`;
}

function NoElevationBar() {
  return vhtml`<div class="detail-elev-statbar"><span class="elev-figures" id="elev-figures"><${Figures} hasElevation=${false} /></span>
    <span class="no-elevation-notice">${t('routeDetail.noElevation')}</span></div>`;
}

/** @param {TrackStats[]} all @returns {TrackStats} */
function totalStats(all) {
  const total = { distance: 0, gain: 0, loss: 0, maxEle: -Infinity };
  for (const s of all) {
    total.distance += s.distance;
    total.gain += s.gain;
    total.loss += s.loss;
    total.maxEle = Math.max(total.maxEle, s.maxEle);
  }
  return total;
}

// GPX track names often carry their own leading number ("001: ..."). It goes in
// the # column; a name without one is numbered by its place.
/** @param {GpxTrack} track @param {number} i */
function partName(track, i) {
  const m = /^\s*(\d{1,3})[:.)]\s+(.+)$/.exec(track.name || '');
  return m ? { num: m[1], name: m[2] } : { num: '', name: track.name || t('routeDetail.segment', { n: i + 1 }) };
}

// Length and climb, the columns of the segment rows.
/** @param {{ dist: number, gain?: number | undefined }} props */
function StatParts({ dist, gain }) {
  return vhtml`<span class="seg-dist">${formatDistance(dist)}</span><span class="seg-gain">${gain != null && '+' + formatElevation(gain)}</span>`;
}

/** @param {number} n */
const gainIfAny = n => (n > 0 ? n : undefined);

// The multi-segment graph's title, toggle bar and segment list. Rendered
// without tracks it is the same-height shell the page shows while the GPX
// parses; renderMultiTrack renders it again with them and then wires the
// rows, the toggle and the graph to the map.
/** @param {{ tracks?: GpxTrack[], stats?: TrackStats[], hasElevation: boolean }} props */
function MultiElevation({ tracks, stats, hasElevation }) {
  const ready = !!(tracks && stats);
  const head = hasElevation
    ? vhtml`<${GraphTitle} key=${ready ? 'title' : 'shell'} id="detail-elev-title" />
      <div class="detail-elev-graph" id="detail-elev-graph"></div>`
    : vhtml`<${NoElevationBar} key=${ready ? 'title' : 'shell'} />`;
  const padW = String((tracks || []).length).length;
  const total = totalStats(stats || []);
  return vhtml`${head}
    <div class="elev-segments">
      <button type="button" class="elev-segments-toggle collapsed" id="elev-seg-toggle" aria-expanded="false">
        <span class="color-dot"></span>
        <span class="elev-toggle-label" id="elev-toggle-label" dir="auto">${t('routeDetail.wholeRoute')}</span>
        ${tracks && vhtml`<span class="elev-toggle-count">${t('routeDetail.segmentCount', { count: tracks.length })}</span>`}
      </button>
      ${tracks && stats && vhtml`<div class="elev-segments-list collapsed" id="elev-seg-list"><div class="seg-rows">
        <button type="button" class="seg-row" data-seg="" style=${'--track-color:' + ROUTE_COLOR}>
          <span class="seg-num"></span><span class="color-dot"></span>
          <span class="seg-name">${t('routeDetail.wholeRoute')}</span>
          <span class="seg-stat"><${StatParts} dist=${total.distance} gain=${gainIfAny(total.gain)} /></span>
        </button>
        ${tracks.map((track, i) => {
          const { num, name } = partName(track, i);
          return vhtml`<button type="button" class="seg-row" data-seg=${i} style=${'--track-color:' + TRACK_COLORS[i % TRACK_COLORS.length]}>
            <span class="seg-num">${num || String(i + 1).padStart(padW, '0')}</span><span class="color-dot"></span>
            <span class="seg-name" dir="auto">${name}</span>
            <span class="seg-stat"><${StatParts} dist=${stats[i].distance} gain=${gainIfAny(stats[i].gain)} /></span>
          </button>`;
        })}</div></div>`}
    </div>`;
}

/** @param {{ routeKey: string }} props */
function EditButton({ routeKey }) {
  routes.value;
  if (!(state.auth && state.auth.authenticated) || isReadOnly()) return null;
  const edit = () => {
    const found = findRouteByKey(routeKey);
    if (found) openEditTrailMetadataModal(found.route, found.region.name);
  };
  return vhtml`<button type="button" id="route-edit-btn" class="map-edit-btn" onClick=${edit}>${PENCIL}${t('routeDetail.edit')}</button>`;
}

// The expand-map control's two icons; CSS shows the one for its state.
function ExpandIcons() {
  return vhtml`<svg class="icon-expand" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="2,6 2,2 6,2"/><polyline points="14,6 14,2 10,2"/><polyline points="2,10 2,14 6,14"/><polyline points="14,10 14,14 10,14"/>
    </svg>
    <svg class="icon-collapse" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="6,2 6,6 2,6"/><polyline points="10,2 10,6 14,6"/><polyline points="6,14 6,10 2,10"/><polyline points="10,14 10,10 14,10"/>
    </svg>`;
}
