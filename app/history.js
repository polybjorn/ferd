import { state } from './core.js';
import { isReadOnly } from './server.js';
import { places, routes } from './store.js';
import { deletePlaceItem, deleteRouteItem, liftPlace } from './map/index.js';
import { getPref, getShowField, placesEnabled, routesEnabled } from './prefs.js';
import { openEditTrailMetadataModal } from './routes/route-meta.js';
import { RoutePictureCredit, RouteThumb } from './routes/route-picture.js';
import { openEditPlaceModal } from './places/edit-place.js';
import { nameCollator, findCatalogUpdate, openCatalogUpdateModal } from './places-list.js';
import { focusHash } from './router.js';
import { enterList, openEntry } from './list-column.js';
import { attachContextMenu } from './context-menu.js';
import { openAddModal } from './lazy-open.js';
import { EmptyList, FilterSelect, GroupHeading, IndexControls, ListTop, useFilters, useNavAdd, withCurrent } from './list-controls.js';
import { Fragment, Stars, html, mountPage, useEffect, useRef } from './view.js';
import { language, t } from './i18n.js';

const FOCUS_RE = /^(top|bottom|center|left|right|\d{1,3}%\s+\d{1,3}%)$/;
const RATINGS = ['unrated', '1', '2', '3', '4', '5'];

export function renderHistoryIndex() {
  enterList('history', t('history.title'));
  mountPage(html`<${HistoryIndex} />`, 'history');
}

// A phone hides the nav brand, the wide screen's h1, and holds History on the
// You page, so this title only shows on a phone that opens #/history. The
// props carry mountPage's visit count down, which makes each visit render.
/** @param {Record<string, any>} props */
function HistoryIndex(props) {
  return html`<${HistoryPage} ...${props} head=${html`<h1 class="phone-title">${t('history.title')}</h1>`} />`;
}

/**
 * Visited places and completed routes as history entries.
 * @param {boolean} wantPlaces @param {boolean} wantRoutes
 */
function historyEntries(wantPlaces, wantRoutes) {
  const all = /** @type {any[]} */ ([]);
  if (wantPlaces) {
    for (const p of (state.places || [])) {
      if (!p.visited) continue;
      all.push({
        kind: 'place',
        key: 'place:' + (p.id || p._slug || p.name),
        date: p.date_visited || '',
        name: p.name,
        image: p.image || '',
        image_focus: p.image_focus,
        note: p.note || '',
        rating: p.rating,
        href: focusHash('place', p._slug || p.name),
        place: p,
      });
    }
  }
  if (wantRoutes && state.manifest) {
    for (const region of state.manifest.regions) {
      for (const r of region.routes) {
        if (!r.completed) continue;
        all.push({
          kind: 'route',
          key: 'route:' + r.key,
          date: r.date_completed || '',
          name: r.name,
          image: '',
          note: r.notes || '',
          rating: r.rating,
          href: '#/routes/route/' + encodeURIComponent(r.key),
          route: r,
          region: region.name,
        });
      }
    }
  }
  return all;
}

/**
 * Whether an entry passes the page's search and filters.
 * @param {any} e
 * @param {any} f The page's filters: search, kind, year, rating.
 * @param {boolean} byKind Whether the Type filter is offered; without it a
 *   kind remembered from before applies nowhere.
 */
function entryMatches(e, f, byKind) {
  const q = f.search.trim().toLowerCase();
  if (q && !e.name.toLowerCase().includes(q) && !(e.note && e.note.toLowerCase().includes(q))) return false;
  if (byKind && f.kind !== 'all' && e.kind !== f.kind) return false;
  if (f.year === 'none' && e.date) return false;
  if (f.year !== 'all' && f.year !== 'none' && e.date.slice(0, 4) !== f.year) return false;
  if (f.rating === 'unrated' && e.rating) return false;
  if (f.rating !== 'all' && f.rating !== 'unrated' && String(e.rating || '') !== f.rating) return false;
  return true;
}

/** The right-click / long-press menu, matching the Places and Routes cards. */
/** @param {any} e */
function menuItems(e) {
  const items = /** @type {any[]} */ ([]);
  const canEdit = !isReadOnly() && state.auth && state.auth.authenticated;
  if (e.kind === 'place') {
    const place = e.place;
    items.push({ label: t('lists.openOnMap'), onClick: () => { openEntry('#/?focus=place:' + encodeURIComponent(place.name)); } });
    if (Array.isArray(place.sources) && place.sources.length) {
      items.push({ label: t('lists.openSource'), onClick: () => { window.open(place.sources[0], '_blank', 'noopener'); } });
    }
    if (canEdit) items.push({ label: t('lists.edit'), onClick: () => { openEditPlaceModal(place); } });
    if (place.from_catalog && findCatalogUpdate(place)) {
      items.push({ label: t('lists.applyCatalogUpdate'), onClick: () => { openCatalogUpdateModal(place); } });
    }
    if (canEdit) {
      items.push(null);
      items.push({ label: t('common.delete'), danger: true, onClick: () => { deletePlaceItem(place, {}); } });
    }
  } else {
    const route = e.route;
    items.push({ label: t('lists.openOnMap'), onClick: () => { openEntry('#/?focus=route:' + encodeURIComponent(route.key)); } });
    items.push({ label: t('lists.openDetail'), onClick: () => { location.hash = '#/routes/route/' + encodeURIComponent(route.key); } });
    if (route.source) items.push({ label: t('lists.openSource'), onClick: () => { window.open(route.source, '_blank', 'noopener'); } });
    if (canEdit) items.push({ label: t('lists.edit'), onClick: () => { openEditTrailMetadataModal(route, e.region); } });
    if (canEdit) {
      items.push(null);
      items.push({ label: t('common.delete'), danger: true, onClick: () => { deleteRouteItem(route, e.region, () => {}); } });
    }
  }
  return items;
}

/** The part of a date its year heading leaves out: "2 June", or "June" for a month alone. @param {string} date YYYY, YYYY-MM or YYYY-MM-DD */
function dayInYear(date) {
  const [year, month, day] = date.split('-').map(Number);
  if (!month) return '';
  return new Intl.DateTimeFormat(language() === 'en' ? 'en-GB' : language(), day ? { day: 'numeric', month: 'long' } : { month: 'long' }).format(new Date(year, month - 1, day || 1));
}

/** @param {{ e: any, view: string, show: Record<string, boolean> }} props */
function HistoryCard({ e, view, show }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const cur = useRef(e);
  cur.current = e;
  useEffect(() => { if (ref.current) attachContextMenu(ref.current, () => menuItems(cur.current)); }, []);
  const route = e.route;
  const date = !!e.date && show.date;
  const stars = !!e.rating && show.rating;
  if (view === 'grid') {
    return html`<div class="history-card" ref=${ref} onClick=${() => openEntry(e.href)}
    onMouseEnter=${() => liftPlace(e.kind === 'place' ? e.place.id : null)} onMouseLeave=${() => liftPlace(null)}>
      <span class="history-name">${e.name}</span>
      ${stars && html`<span class="history-stars"><${Stars} rating=${e.rating} /></span>`}
      <span class="row-info history-day">${date && dayInYear(e.date)}</span>
    </div>`;
  }
  let media;
  if (e.kind === 'place' && e.image && show.image) {
    const focus = typeof e.image_focus === 'string' && FOCUS_RE.test(e.image_focus.trim()) ? e.image_focus.trim() : '';
    media = html`<img class="history-image" src=${e.image} alt="" style=${focus ? 'object-position:' + focus : undefined} loading="lazy"
      decoding="async" fetchpriority="low" referrerpolicy="no-referrer"
      onError=${(/** @type {Event} */ ev) => { /** @type {HTMLElement} */ (ev.currentTarget).style.display = 'none'; }} />`;
  } else if (route) {
    // Routes have no photo; draw the GPX track, like the Routes list.
    media = html`<${RouteThumb} className="history-image" file=${route.file} view=${view} />`;
  } else {
    // Reserves the thumbnail's width (compact only) so the text lines up
    // with entries that have one.
    media = html`<div class="history-image-spacer"></div>`;
  }
  return html`<div class="history-card" ref=${ref} onClick=${() => openEntry(e.href)}
    onMouseEnter=${() => liftPlace(e.kind === 'place' ? e.place.id : null)} onMouseLeave=${() => liftPlace(null)}>
    ${media}
    <div class="history-body">
      <div class="history-head">
        <span class="history-name">${e.name}</span>
        <span class="ui-badge ui-badge-pill history-kind">${e.kind === 'place' ? t('history.place') : t('history.route')}</span>
      </div>
      ${(date || stars) && html`<div class="history-meta">
        ${date && html`<span>${e.date}</span>`}
        ${stars && html`<span class="history-stars"><${Stars} rating=${e.rating} /></span>`}
      </div>`}
      ${!!e.note && show.note && html`<div class="history-note">${e.note}</div>`}
    </div>
  </div>`;
}

/** @param {{ head?: any }} props what stands above the controls */
export function HistoryPage({ head }) {
  // Read for the subscription; state.places and state.manifest are the
  // store's copies.
  places.value; routes.value;
  const [f, patch] = useFilters(state.historyFilters);
  const wantPlaces = placesEnabled();
  const wantRoutes = routesEnabled();
  const byKind = wantPlaces && wantRoutes;
  const addLabel = byKind ? t('history.addEither') : (wantPlaces ? t('place.add') : t('add.titleRoute'));
  const canAdd = useNavAdd('hist-add-btn', addLabel, () => openAddModal(null));
  if ((wantPlaces && !state.places) || (wantRoutes && !state.manifest)) return html`<${ListTop}>${head}<//><div class="app-state" aria-busy="true"><p class="ui-hint" role="status">${t('history.loading')}</p></div>`;

  const all = historyEntries(wantPlaces, wantRoutes);
  if (!all.length) return html`<${ListTop}>${head}<//><div class="history-list"><${EmptyList} text=${t('history.empty')} action=${addLabel} onAction=${canAdd && (() => openAddModal(null))} /></div>`;

  const view = listView('history');
  const show = { image: getShowField('image'), note: getShowField('note'), rating: getShowField('rating'), date: getShowField('date') };
  const years = withCurrent(
    [...new Set(all.filter(e => e.date).map(e => e.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a)),
    f.year === 'none' ? 'all' : f.year
  );
  const undated = f.year === 'none' || all.some(e => !e.date);

  const shown = all.filter(e => entryMatches(e, f, byKind));
  const dated = shown.filter(e => e.date).sort((a, b) => b.date.localeCompare(a.date));
  const groups = /** @type {{ label: string, items: any[] }[]} */ ([]);
  for (const e of dated) {
    const year = e.date.slice(0, 4);
    if (!groups.length || groups[groups.length - 1].label !== year) groups.push({ label: year, items: [] });
    groups[groups.length - 1].items.push(e);
  }
  const noDate = shown.filter(e => !e.date).sort((a, b) => nameCollator().compare(a.name, b.name));
  if (noDate.length) groups.push({ label: t('history.noDate'), items: noDate });

  const filterCount = (byKind && f.kind !== 'all' ? 1 : 0) + (f.year !== 'all' ? 1 : 0) + (f.rating !== 'all' ? 1 : 0);
  const clear = () => {
    if (!f.search && !filterCount) return;
    patch({ search: '', kind: 'all', year: 'all', rating: 'all' });
  };

  return html`<${ListTop}>${head}<${IndexControls} placeholder=${t('history.filter')} search=${f.search} onSearch=${(/** @type {string} */ v) => patch({ search: v })}
    count=${shown.length} kind="history" onView=${() => patch({})} active=${filterCount > 0} onClear=${clear}
    filterChildren=${html`<${Fragment}>
      ${byKind && html`<${FilterSelect} id="filter-kind" value=${f.kind} label=${t('history.type')} onChange=${(/** @type {string} */ v) => patch({ kind: v })}>
        <option value="place">${t('lists.places')}</option>
        <option value="route">${t('lists.routes')}</option>
      <//>`}
      <${FilterSelect} id="filter-year" value=${f.year} label=${t('history.year')} onChange=${(/** @type {string} */ v) => patch({ year: v })}>
        ${years.map((/** @type {string} */ y) => html`<option key=${y} value=${y}>${y}</option>`)}
        ${undated && html`<option value="none">${t('history.noDate')}</option>`}
      <//>
      <${FilterSelect} id="filter-rating" value=${f.rating} label=${t('lists.rating')} onChange=${(/** @type {string} */ v) => patch({ rating: v })}>
        ${RATINGS.map(v => html`<option key=${v} value=${v}>${v === 'unrated' ? t('lists.unrated') : t('lists.stars', { count: Number(v) })}</option>`)}
      <//>
    <//>`} /><//>
    ${groups.length
      ? html`<div class=${'history-list ' + (view === 'grid' ? 'list-rows' : view)}>
          ${groups.map(g => html`<div class="history-group fade-in" key=${g.label}>
            <${GroupHeading} className="history-year">${g.label}<//>
            <div class=${view === 'grid' ? 'row-list' : 'history-cards'}>
              ${g.items.map(e => html`<${HistoryCard} key=${e.key} e=${e} view=${view} show=${show} />`)}
            </div>
          </div>`)}
          ${view !== 'grid' && shown.some(e => e.route) && html`<${RoutePictureCredit} />`}
        </div>`
      : html`<div class="history-list"><${EmptyList} text=${t('history.noMatches')} action=${t('lists.clearFilters')} onAction=${(!!f.search || filterCount > 0) && clear} /></div>`}`;
}

// [value, label key]; the labels are looked up when asked for.
const LIST_VIEWS = [['grid', 'lists.viewGrid'], ['compact', 'lists.viewCompact'], ['gallery', 'lists.viewGallery']];
/** The layouts a list page offers as [value, label], its default first. */
export function listViewOptions() {
  return LIST_VIEWS.map(([v, key]) => [v, t(key)]);
}

// Layout for a list page, from its `<kind>-view` pref: 'grid' (one line an
// entry), 'compact' (single-column cards) or
// 'gallery' (single column, media on top).
/** @param {string} kind 'places', 'routes' or 'history' */
export function listView(kind) {
  const opts = listViewOptions();
  const v = getPref(kind + '-view', opts[0][0]);
  return opts.some(o => o[0] === v) ? v : opts[0][0];
}
