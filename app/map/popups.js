import { h, render } from 'preact';
import { displayCategory, displayRegion, state } from '../core.js';
import { canEditPopup } from '../server.js';
import { getShowField } from '../prefs.js';
import { language, t } from '../i18n.js';
import { countryShown } from '../countries.js';
import { Stars, TagIcon, html, useEffect, useLayoutEffect, useState } from '../view.js';

/** @typedef {{ open: boolean, credit: boolean, stack: boolean, shown: number, measure: boolean, cut: boolean,
 *   rows: boolean, width: number, ratio: number, held: number, failed: boolean }} CardUi */
/** @typedef {{ set: (patch: Partial<CardUi>) => void, shape: (img: HTMLImageElement) => void }} CardAct */
/** @typedef {{ fit: (docked: boolean) => void, onChange: (asked?: boolean) => void }} CardControl */

// The map's plain popups as Preact views. Leaflet takes a popup's content as
// an element, so each one renders into a fresh div.
/** @param {any} vnode */
export function popupElement(vnode) {
  const el = document.createElement('div');
  render(vnode, el);
  return el;
}

const SHAPES_KEY = 'ferd-picture-shapes';
const MAX_SHAPES = 400;
const STANDARD_SHAPE = 4 / 3;

// A picture's shape is known only once it has loaded, so the device remembers
// it for the next time. By a hash, since the address says where someone went.
/** @param {string} url */
function shapeKey(url) {
  let n = 5381;
  for (let i = 0; i < url.length; i++) n = (Math.imul(n, 33) ^ url.charCodeAt(i)) >>> 0;
  return n.toString(36);
}
/** @returns {Record<string, number>} */
function readShapes() {
  try {
    const v = JSON.parse(localStorage.getItem(SHAPES_KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (_) { return {}; }
}
/** @param {string} url */
function knownShape(url) {
  const v = Number(readShapes()[shapeKey(url)]);
  return v >= 0.7 && v <= 1.9 ? v : STANDARD_SHAPE;
}
/** @param {string} url @param {HTMLImageElement} img */
function rememberShape(url, img) {
  if (!img.naturalWidth || !img.naturalHeight) return;
  const shapes = readShapes(), key = shapeKey(url);
  const ratio = Math.round(100 * Math.max(0.7, Math.min(1.9, img.naturalWidth / img.naturalHeight))) / 100;
  if (shapes[key] === ratio) return;
  delete shapes[key];
  const kept = Object.entries(shapes).slice(1 - MAX_SHAPES);
  try { localStorage.setItem(SHAPES_KEY, JSON.stringify(Object.fromEntries([...kept, [key, ratio]]))); } catch (_) {}
}

/** @param {Element} e */
const isCut = e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;

/** @type {WeakMap<Element, CardControl>} */
const cards = new WeakMap();
/** The control of a card made by cardElement. @param {Element | null} el */
export function cardOf(el) { return el ? cards.get(el) : undefined; }

// A card shows as much as fits and puts the rest behind More, which takes
// measuring. A root render is synchronous, so a card is measured and settled
// before it paints and before Leaflet places it.
/**
 * @param {(props: any) => any} view
 * @param {Record<string, any>} props
 */
export function cardElement(view, props) {
  const el = document.createElement('div');
  el.className = 'popup-card';
  const image = (props.place && props.place.image) || '';
  /** @type {CardUi} */
  const ui = { ...CLOSED, ratio: image ? knownShape(image) : STANDARD_SHAPE };
  const draw = () => render(h(view, { ...props, ui: { ...ui }, act, relayout: (/** @type {boolean} */ asked) => queueMicrotask(() => control.onChange(asked)) }), el);
  /** @param {string} sel */
  const one = sel => /** @type {HTMLElement | null} */ (el.querySelector(sel));
  /** @type {CardAct} */
  const act = {
    set(patch) {
      // The picture keeps its size while the text beside it unfolds.
      const picture = patch.open ? one('.popup-picture') : null;
      if (picture) ui.held = picture.offsetWidth / picture.offsetHeight;
      Object.assign(ui, patch);
      draw();
      control.onChange(patch.open);
    },
    shape(img) { rememberShape(image, img); },
  };
  /** How many whole tags fit on the row beside their count. */
  const tagsThatFit = () => {
    const row = one('.popup-tags'), count = one('.popup-tag-count');
    if (!row || !count) return Infinity;
    const tags = [...row.querySelectorAll('.popup-tag')].map(x => x.getBoundingClientRect().right);
    const right = row.getBoundingClientRect().right;
    if (tags[tags.length - 1] <= right + 0.5) return Infinity;
    const room = right - count.getBoundingClientRect().width;
    return Math.max(1, tags.filter(x => x <= room).length);
  };
  /** @type {CardControl} */
  const control = {
    onChange() {},
    fit(docked) {
      const area = docked ? (window.innerWidth < 360 ? 9000 : 14500) : 9500;
      ui.width = Math.round(Math.sqrt(area * ui.ratio));
      if (ui.open) { draw(); return; }
      const several = linksOf(props).length > 1;
      Object.assign(ui, { stack: several, shown: Infinity, measure: true, cut: false, rows: several });
      draw();
      ui.shown = tagsThatFit();
      ui.measure = false;
      draw();
      const anyCut = () => ui.shown < Infinity || [...el.querySelectorAll('.popup-cut')].some(isCut);
      if (!ui.stack && anyCut()) { ui.stack = true; draw(); }
      const host = one('.popup-foot .popup-host');
      ui.rows = several || !!host && isCut(host);
      ui.cut = anyCut() || ui.rows && !several;
      draw();
    },
  };
  el.addEventListener('click', e => {
    const at = /** @type {Element} */ (e.target);
    if (ui.open || !ui.cut || at.closest('a, button') || String(window.getSelection() || '')) return;
    const text = at.closest('.popup-cut, .popup-tags');
    if (text && (isCut(text) || text.matches('.popup-tags') && ui.shown < Infinity)) act.set({ open: true });
  });
  cards.set(el, control);
  draw();
  return el;
}

// POPUP-VIEWS-BEGIN (tests/js/popup-edit.test.js runs this block)
/** @type {CardUi} */
const CLOSED = {
  open: false, credit: false, stack: false, shown: Infinity, measure: false, cut: false, rows: false,
  width: 140, ratio: 4 / 3, held: 0, failed: false,
};
/** @type {CardAct} */
const INERT = { set() {}, shape() {} };

/** @param {{ children?: any }} props */
function Icon({ children }) {
  return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
}
const EXTERNAL = html`<${Icon}><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><//>`;
export const PENCIL = html`<${Icon}><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/><//>`;
const CHECK = html`<${Icon}><path d="M20 6 9 17l-5-5"/><//>`;
const BOOKMARK = html`<${Icon}><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><//>`;
const INFO = html`<${Icon}><path d="M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z"/><path d="M12 16v-4M12 8h.01"/><//>`;
const UP = html`<${Icon}><path d="m18 15-6-6-6 6"/><//>`;
const DOWN = html`<${Icon}><path d="m6 9 6 6 6-6"/><//>`;

/** The web links of what the card shows, in order. @param {{ place?: any, route?: any }} props @returns {string[]} */
function linksOf({ place, route }) {
  const all = place ? place.sources : route ? [route.source] : [];
  return Array.isArray(all) ? all.filter(s => typeof s === 'string' && /^https?:\/\/[^/]/i.test(s)) : [];
}

/** @param {string} href */
function linkParts(href) {
  try {
    const url = new URL(href);
    const host = /(^|\.)wikipedia\.org$/.test(url.hostname) ? 'Wikipedia' : url.hostname.replace(/^www\./, '');
    let path = url.pathname.replace(/^\/(wiki\/)?/, '').replace(/_/g, ' ');
    try { path = decodeURIComponent(path); } catch (_) {}
    return { host, path };
  } catch (_) { return { host: href, path: '' }; }
}

/** @param {{ href: string, full?: boolean }} props */
function SourceLink({ href, full }) {
  const { host, path } = linkParts(href);
  return html`<a class="popup-source-link" href=${href} target="_blank" rel="noopener noreferrer"
    title=${t('popup.source')} aria-label=${t('popup.source') + ': ' + host + (full && path ? ', ' + path : '')}>
    <span class="popup-host">${host}</span>${full && html`<span class="popup-path">${path}</span>`}${EXTERNAL}</a>`;
}

/** @param {{ name?: string }} props */
function LocalName({ name }) {
  return getShowField('local-name') && name
    ? html`<div class="popup-line popup-cut" dir="auto"><span class="popup-local">${name}</span></div>` : null;
}

/** @param {{ tags?: string[], ui: CardUi }} props */
function Tags({ tags, ui }) {
  if (!getShowField('tags') || !Array.isArray(tags) || !tags.length) return null;
  const shown = ui.open ? tags : tags.slice(0, ui.shown);
  const hidden = tags.length - shown.length;
  return html`<div class="popup-tags"><${TagIcon} /><span class="popup-tag-list popup-cut">${shown.map((tag, i) =>
    html`<span class="popup-tag">${tag}${i < shown.length - 1 ? ', ' : ''}</span>`)}</span>${hidden || ui.measure
    ? html`<span class="popup-tag-count">+${hidden || tags.length}</span>` : null}</div>`;
}

/** @param {{ text?: string }} props */
function Note({ text }) {
  return text && getShowField('note') ? html`<div class="popup-note popup-cut" dir="auto">${text}</div>` : null;
}

// Uncategorized carries no colour of its own, so its dot falls back to
// --muted and follows the theme while the popup is open.
/** @param {{ category: string, country?: string }} props */
function PopupCategory({ category, country }) {
  /** @type {Record<string, string>} */
  const dark = state.categoryColors;
  /** @type {Record<string, string>} */
  const light = state.categoryColorsLight;
  const colors = category ? { '--c': dark[category], '--cl': light[category] } : null;
  return html`<div class="popup-line popup-category popup-cut"><span class="popup-category-dot" style=${colors}></span>${displayCategory(category)}${country ? ', ' + country : ''}</div>`;
}

/** @param {{ onEdit: () => void }} props */
function PopupEdit({ onEdit }) {
  return canEditPopup() ? html`<button type="button" class="popup-edit" aria-label=${t('popup.edit')} title=${t('popup.edit')} onClick=${onEdit}>${PENCIL}</button>` : null;
}

/** @param {string} [date] */
function shownDate(date) {
  if (!date || !getShowField('date')) return '';
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(date) ? date + 'T12:00' : NaN);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(language() === 'en' ? 'en-GB' : language(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** @param {{ done: boolean, label: string, date?: string, rating?: number, area?: boolean }} props */
function Status({ done, label, date, rating, area }) {
  const day = done ? shownDate(date) : '';
  return html`<div class="popup-status-line">
    <span class=${'popup-status' + (area ? ' popup-area-status' : '')}>${done ? CHECK : BOOKMARK}<span>${label}${day ? ' ' + day : ''}</span></span>
    ${rating && getShowField('rating') ? html`<${Stars} rating=${rating} />` : null}
  </div>`;
}

const IMAGE_FOCUS = /^(top|bottom|center|left|right|\d{1,3}%\s+\d{1,3}%)$/;
const COMMONS_IMAGE = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/;

// The Commons file page carries the full author and licence terms, so a
// credit links there when the image comes from Commons.
/** @param {string} url */
function commonsFilePage(url) {
  const m = COMMONS_IMAGE.exec(url || '');
  return m ? 'https://commons.wikimedia.org/wiki/File:' + m[1] : '';
}

// A row of its own that grows open, so a long credit takes the lines it needs
// without covering the picture.
/** @param {{ credit?: string, image: string, shown: boolean }} props */
function ImageCredit({ credit, image, shown }) {
  if (!credit) return null;
  const page = commonsFilePage(image);
  const text = t('popup.photo', { credit });
  return html`<div class=${'popup-credit' + (shown ? ' shown' : '')}><div class="popup-credit-fold">${page
    ? html`<a class="popup-credit-text" href=${page} target="_blank" rel="noopener noreferrer">${text} ${EXTERNAL}</a>`
    : html`<div class="popup-credit-text">${text}</div>`}</div></div>`;
}

/** @param {{ place: any, ui: CardUi, act: CardAct }} props */
function Picture({ place: p, ui, act }) {
  const focus = typeof p.image_focus === 'string' && IMAGE_FOCUS.test(p.image_focus.trim()) ? p.image_focus.trim() : '';
  return html`<div class="popup-picture" style=${{ width: ui.width + 'px', '--shape': String(ui.open && ui.held || ui.ratio), '--focus': focus || null }}>
    <img class="popup-image" src=${p.image} alt="" referrerpolicy="no-referrer"
      onLoad=${(/** @type {any} */ e) => act.shape(e.currentTarget)} onError=${() => act.set({ failed: true })} />
    ${p.image_credit && !ui.open ? html`<button type="button" class="popup-credit-button" aria-expanded=${String(ui.credit)}
      aria-label=${t('popup.credit')} title=${t('popup.credit')} onClick=${() => act.set({ credit: !ui.credit })}>${INFO}</button>` : null}
  </div>`;
}

// The note and the link share the last row when both fit whole. Otherwise the
// note takes the full width, over a footer with More and the link.
/** @param {{ note?: string, links: string[], ui: CardUi, act: CardAct, top: any, children?: any }} props */
function Card({ note, links, ui, act, top, children }) {
  const text = note && getShowField('note') ? note : '';
  const rows = ui.open && ui.rows;
  const beside = !ui.stack && !ui.open;
  const more = ui.open || ui.cut || links.length > 1;
  const link = links.length && !rows ? html`<${SourceLink} href=${links[0]} />` : null;
  return html`<div class=${'popup-body' + (ui.open ? ' open' : '')}>
      ${top}
      ${beside ? (text || link) && html`<div class="popup-low"><${Note} text=${text} />${link}</div>` : html`<${Note} text=${text} />`}
      ${children}
      ${rows ? html`<div class="popup-links">${links.map(href => html`<${SourceLink} href=${href} full=${true} />`)}</div>` : null}
    </div>
    ${!beside && (more || link) ? html`<div class="popup-foot">
      ${more ? html`<button type="button" class="popup-more" aria-expanded=${String(ui.open)} onClick=${() => act.set({ open: !ui.open, credit: false })}>${ui.open ? DOWN : UP}${
        ui.open ? t('popup.less') : ui.cut ? t('popup.more') : t('popup.moreLinks', { count: links.length - 1 })}</button>` : html`<span></span>`}
      ${link}
    </div>` : null}`;
}

/** @param {{ place: any, onEdit: () => void, ui?: CardUi, act?: CardAct }} props */
export function PlacePopup({ place: p, onEdit, ui = CLOSED, act = INERT }) {
  // A broken or blocked image is hidden rather than left as an empty frame.
  const image = p.image && getShowField('image') && !ui.failed;
  // Under More the credit is another element: that card is measured at once, so
  // its rows must not still be growing.
  return html`<${Card} note=${p.note} links=${linksOf({ place: p })} ui=${ui} act=${act} top=${html`<div class="popup-top">
    ${image ? html`<${Picture} place=${p} ui=${ui} act=${act} />` : null}
    <div class="popup-main">
      <div class="popup-head"><div class="popup-name popup-cut" dir="auto">${p.name}</div><${PopupEdit} onEdit=${onEdit} /></div>
      <${LocalName} name=${p.local_name} />
      <${PopupCategory} category=${p.category} country=${countryShown(p.country, p.country_code)} />
      <${Tags} tags=${p.tags} ui=${ui} />
      <${Status} done=${!!p.visited} label=${t(p.visited ? 'popup.visited' : 'popup.want')} date=${p.date_visited} rating=${p.rating} />
    </div>
  </div>
  ${image ? html`<${ImageCredit} key=${ui.open ? 'more' : 'card'} credit=${p.image_credit} image=${p.image} shown=${ui.credit || ui.open} />` : null}`} />`;
}

const DIFFICULTIES = /** @type {Record<string, string>} */ ({
  easy: 'form.diffEasy', moderate: 'form.diffModerate', hard: 'form.diffHard', expert: 'form.diffExpert',
});

/** @param {{ route: any, region: { name: string }, ui?: CardUi, act?: CardAct }} props */
export function RoutePopup({ route, region, ui = CLOSED, act = INERT }) {
  const difficulty = route.difficulty ? (DIFFICULTIES[route.difficulty] ? t(DIFFICULTIES[route.difficulty]) : route.difficulty) : '';
  return html`<${Card} note=${route.notes} links=${linksOf({ route })} ui=${ui} act=${act} top=${html`<div class="popup-top">
    <div class="popup-main">
      <a class="popup-name popup-name-link popup-cut" dir="auto" href=${'#/routes/route/' + encodeURIComponent(route.key)}>${route.name}</a>
      <${LocalName} name=${route.local_name} />
      <div class="popup-line popup-cut">${displayRegion(region.name)}${difficulty ? ', ' + difficulty : ''}</div>
      <${Tags} tags=${route.tags} ui=${ui} />
      <${Status} done=${!!route.completed} label=${t(route.completed ? 'popup.completed' : 'popup.planned')} date=${route.date_completed} rating=${route.rating} />
    </div>
  </div>`} />`;
}

/** @typedef {{ label: string, done: boolean, route?: boolean, go: () => void }} AreaItem */

// A count that opens its list. Items are {label, done, route, go}; with none
// there is nothing to open, so the count stays plain text.
/** @param {{ text: string, items: AreaItem[], open: boolean, onToggle: () => void }} props */
function AreaCount({ text, items, open, onToggle }) {
  if (!items.length) return text;
  return html`<button type="button" class="popup-area-count" aria-expanded=${String(open)} onClick=${onToggle}>${text}${open ? UP : DOWN}</button>`;
}

// places: the places inside, now. routes: a promise of the routes inside,
// since only their tracks can answer and those may not be loaded yet.
/**
 * @param {{ area: any, visited: boolean, places: AreaItem[], routes: Promise<AreaItem[]>,
 *   onEdit: () => void, close: () => void, relayout: (asked: boolean) => void, ui?: CardUi, act?: CardAct }} props
 */
export function AreaPopup({ area, visited, places, routes, onEdit, close, relayout, ui = CLOSED, act = INERT }) {
  // undefined while counting, null when a track could not be read: a
  // partial count would read as the real one, so then there is none.
  const [routeItems, setRouteItems] = /** @type {[AreaItem[] | null | undefined, (v: AreaItem[] | null) => void]} */ (useState(undefined));
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    let live = true;
    routes.then(r => { if (live) setRouteItems(r); }, () => { if (live) setRouteItems(null); });
    return () => { live = false; };
  }, []);
  useLayoutEffect(() => { relayout(!!open); }, [routeItems, open]);
  const toggle = (/** @type {string} */ id) => () => setOpen(open === id ? null : id);
  const placeCount = places.length
    ? t('popup.areaPlaces', { count: places.length, done: places.filter(p => p.done).length }) : t('popup.noPlaces');
  const completed = routeItems ? routeItems.filter(r => r.done).length : 0;
  const listed = open === 'places' ? places : open === 'routes' ? routeItems || [] : [];
  const seen = !!(visited || completed);
  return html`<${Card} note=${area.note} links=${[]} ui=${ui} act=${act} top=${html`<div class="popup-top">
    <div class="popup-main">
      <div class="popup-head"><div class="popup-name popup-cut" dir="auto">${area.name}</div><${PopupEdit} onEdit=${onEdit} /></div>
      <${LocalName} name=${area.local_name} />
      <${PopupCategory} category=${area.category} />
      <${Status} done=${seen} label=${t(seen ? 'popup.visited' : 'popup.want')} area=${true} />
    </div>
  </div>`}>
    <div class="popup-area-counts">
      <span class="popup-area-places"><${AreaCount} text=${placeCount} items=${places} open=${open === 'places'} onToggle=${toggle('places')} /></span>
      ${routeItems === null ? null : html`<span class="popup-area-routes">${routeItems === undefined ? t('popup.countingRoutes')
        : html`<${AreaCount} text=${routeItems.length ? t('popup.areaRoutes', { count: routeItems.length, done: completed }) : t('popup.noRoutes')}
            items=${routeItems} open=${open === 'routes'} onToggle=${toggle('routes')} />`}</span>`}
    </div>
    <div class="popup-area-list" hidden=${!listed.length}>
      ${listed.map(item => html`<button type="button"
        class=${'popup-area-item' + (item.route ? ' route' : '') + (item.done ? ' done' : '')}
        onClick=${(/** @type {MouseEvent} */ e) => {
          // Closing detaches the popup, and Leaflet would take this for a map click.
          e.stopPropagation();
          close();
          item.go();
        }}>${item.label}</button>`)}
    </div>
  <//>`;
}
// POPUP-VIEWS-END

export { DIFFICULTIES, linkParts, shownDate };
