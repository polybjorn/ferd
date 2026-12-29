// The phone bar gets out of the way while the content moves. Panning or zooming
// the map sends it down until the map is tapped, so a map being looked at stays
// fullscreen, and a tap on the bare map sends it down too. A tap that opens or
// closes a pin's or route's card leaves it as it is. A list sends it down while
// scrolling down and brings it back on scrolling up, and the list's title and
// controls (ListTop) leave and return with it. A new view always brings both
// back. CSS acts on the class only at phone width, so a wider screen ignores
// it.

// A finger at rest still reports a few pixels of scroll, which would make the
// bar flicker on and off.
const SCROLL_SLACK = 8;
// Android's double-tap timeout (ViewConfiguration.DOUBLE_TAP_TIMEOUT). A tap is
// known to be single only once this has passed: bringing the bar back sooner
// shows it on the first tap of a double-tap zoom, and the zoom hides it again.
const DOUBLE_TAP_MS = 300;

const body = document.body;

/** @param {boolean} away */
function setAway(away) {
  body.classList.toggle('bar-away', away);
  if (!away) body.classList.remove('top-away');
}

/** @param {Event} e */
function onControl(e) {
  return e.target instanceof Element && !!e.target.closest('.leaflet-control, .leaflet-popup');
}

/** @param {import('./map/route-layer.js').LeafletMap} map */
export function tuckBarWhileMoving(map) {
  let moved = false;
  let popupOpen = false;
  let fillsMap = false;
  let popupAtPress = false;
  let openAtPress = false;
  let reveal = 0;
  map.on('movestart', () => { moved = true; clearTimeout(reveal); setAway(true); });
  map.on('popupopen', (/** @type {any} */ e) => { popupOpen = true; fillsMap = !!e.popup.options.fillsMap; });
  map.on('popupclose', () => { popupOpen = false; });
  const el = map.getContainer();
  // Capture runs this before the credit's own listener on the same element
  // closes it.
  el.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
    moved = false;
    // The second press of a double tap has to land in time, not lift, so its
    // click can come after the wait has run out.
    if (!onControl(e)) clearTimeout(reveal);
    popupAtPress = popupOpen;
    openAtPress = el.classList.contains('credit-opened') || !!el.querySelector('.leaflet-control-layers-expanded');
  }, { passive: true, capture: true });
  // A mouse drag ends in a click too; only a press that left the map where it
  // was counts as a tap. Listening on the element rather than Leaflet's click
  // catches taps on markers and controls as well as on the map itself.
  el.addEventListener('click', (/** @type {MouseEvent} */ e) => {
    if (moved) return;
    // A tap on a control was aimed at that control, and leaves the bar as it is.
    if (onControl(e)) return;
    // A map tap closes an open tile picker or a credit opened from its button,
    // which is all that tap was for.
    if (openAtPress) return;
    // Routes, pins and areas are found by the map's own click handlers, so a
    // tap reads as bare map only if it opened no popup. One that closed a popup
    // was aimed at that.
    clearTimeout(reveal);
    reveal = setTimeout(() => {
      // An area can fill the screen, and with no bare map left to tap, its card
      // has to bring the bar back.
      if (popupOpen && fillsMap) setAway(false);
      else if (!popupAtPress && !popupOpen) setAway(!body.classList.contains('bar-away'));
    }, DOUBLE_TAP_MS);
  });
}

const app = document.getElementById('app');
if (app) {
  let lastY = 0;
  app.addEventListener('scroll', () => {
    const y = app.scrollTop;
    body.classList.toggle('list-scrolled', y > 0);
    if (Math.abs(y - lastY) < SCROLL_SLACK) return;
    // At the top, or in iOS's overscroll above it, the bar always shows.
    const away = y > lastY && y > 0;
    setAway(away);
    // Any sooner and it would leave a gap where it stands above the list.
    const top = away && app.querySelector('.list-top');
    if (top && y >= top.clientHeight) body.classList.add('top-away');
    lastY = y;
  }, { passive: true });
  // A list page comes back where it was left (view.js), which is not a scroll.
  // The router can have put it back before this runs, or after.
  window.addEventListener('hashchange', () => { lastY = app.scrollTop; setAway(false); });
  app.addEventListener('scrollrestore', () => { lastY = app.scrollTop; });
}
// A keyboard user tabbing into hidden controls must see where focus went.
app?.addEventListener('focusin', e => {
  if (e.target instanceof Element && e.target.closest('.list-top')) setAway(false);
});
document.getElementById('bottom-bar')?.addEventListener('focusin', () => setAway(false));
