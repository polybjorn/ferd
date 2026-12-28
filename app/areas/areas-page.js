import { displayCategory, manifestRoutes, state } from '../core.js';
import { isReadOnly } from '../server.js';
import { areas, labels, places, routes } from '../store.js';
import { placesInArea } from '../area-geo.js';
import { areaAllowed, routesInArea, showResultOnMap } from '../map/index.js';
import { routesEnabled, setPref } from '../prefs.js';
import { groupAndSort } from '../places-list.js';
import { enterList, listColumnOpen } from '../list-column.js';
import { attachContextMenu } from '../context-menu.js';
import { openEditAreaModal } from './edit-area.js';
import { openAddModal } from '../lazy-open.js';
import { categoryColour, EmptyList, FilterSelect, GroupHeading, HiddenOnMap, IndexControls, ListTabs, ListTop, Tick, useFilters, useMapFilter, useNavAdd, withCurrent } from '../list-controls.js';
import { Fragment, html, mountPage, useEffect, useRef, useState } from '../view.js';
import { t } from '../i18n.js';

export function renderAreasIndex() {
  enterList('areas', t('lists.areas'));
  setPref('lists-tab', 'areas');
  mountPage(html`<${AreasPage} />`, 'areas');
}

/**
 * @typedef {{ count: number, done: number }} RouteCount
 */

// The same hand-off as a search pick: the map shows the area and opens its
// popup once it is up.
/** @param {any} area */
const showOnMap = area => showResultOnMap({ type: 'area', id: String(area.id) });

/** @param {any} area */
function menuItems(area) {
  const items = /** @type {any[]} */ ([{ label: t('lists.openOnMap'), onClick: () => showOnMap(area) }]);
  if (!isReadOnly() && state.auth && state.auth.authenticated) items.push({ label: t('lists.edit'), onClick: () => openEditAreaModal(area) });
  return items;
}

/** @param {{ a: any, visited: boolean, note: string }} props */
function AreaCard({ a, visited, note }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const area = useRef(a);
  area.current = a;
  useEffect(() => { if (ref.current) attachContextMenu(ref.current, () => menuItems(area.current)); }, []);
  return html`<div class="place-card area-card" ref=${ref} data-area-id=${a.id} onClick=${() => showOnMap(a)}>
    <div class="name">${a.name}</div>
    ${note && html`<div class="row-info">${note}</div>`}
    <${Tick} on=${visited} label=${t('lists.visited')} />
  </div>`;
}

function AreasPage() {
  // Read for the subscription; state.areas, state.places and state.manifest
  // are the store's copies.
  areas.value; places.value; routes.value; labels.value;
  const [f, patch] = useFilters(state.areaFilters);
  const withRoutes = routesEnabled();
  const canAdd = useNavAdd('add-area-btn', t('add.titleArea'), () => openAddModal(null, 'area'));
  // Only a route's track can tell whether it crosses an area, and tracks load
  // one by one, so route counts fill in after the list has drawn.
  const [routeCounts, setRouteCounts] = useState(/** @type {Map<string, RouteCount | null>} */ (new Map()));
  useEffect(() => {
    if (!withRoutes) return;
    let live = true;
    const all = manifestRoutes();
    for (const a of state.areas || []) {
      routesInArea(a, all).then(found => {
        if (!live) return;
        const done = found.filter((/** @type {any} */ r) => r.completed).length;
        setRouteCounts((/** @type {Map<any, any>} */ m) => new Map(m).set(a.id, { count: found.length, done }));
      }, () => {
        // A partial count would read as the real one, so a track that cannot
        // be read leaves the area without one, as its popup does.
        if (live) setRouteCounts((/** @type {Map<any, any>} */ m) => new Map(m).set(a.id, null));
      });
    }
    return () => { live = false; };
  }, [areas.value, routes.value, withRoutes]);

  const rows = (state.areas || []).map((/** @type {any} */ a) => {
    const inside = placesInArea(a.geometry, state.places || []);
    const placesDone = inside.filter((/** @type {any} */ p) => p.visited).length;
    const rc = routeCounts.get(a.id);
    return {
      a,
      visited: !!a.visited || placesDone > 0 || !!(rc && rc.done),
      // Only what the area holds: a list of "No places. No routes" says
      // less than the bare names.
      note: [
        inside.length ? t('areas.placesCount', { count: inside.length }) : '',
        withRoutes && rc && rc.count ? t('areas.routesCount', { count: rc.count }) : '',
      ].filter(Boolean).join(', '),
    };
  });

  const q = (f.search || '').toLowerCase().trim();
  const passing = rows.filter(r => {
    if (q && !(r.a.name.toLowerCase().includes(q) || (r.a.local_name && r.a.local_name.toLowerCase().includes(q)))) return false;
    if (f.status === 'visited' && !r.visited) return false;
    if (f.status === 'want' && r.visited) return false;
    if (f.category !== 'all' && r.a.category !== f.category) return false;
    return true;
  });
  const filterCount = /** @type {string[]} */ (['status', 'category']).filter(k => /** @type {Record<string, any>} */ (f)[k] !== 'all').length;
  const filtered = listColumnOpen() === 'areas' ? passing.filter(r => areaAllowed(r.a, r.visited)) : passing;
  useMapFilter('areas', q || filterCount ? filtered.map(r => r.a.id) : null);
  const cats = withCurrent([...new Set(rows.map(r => r.a.category).filter(Boolean))].sort(), f.category);
  const { grouped, keys } = groupAndSort(filtered, (/** @type {any} */ r) => r.a.category, (/** @type {any} */ r) => r.a.name, false);

  const clear = () => {
    if (!f.search && !filterCount) return;
    patch({ search: '', status: 'all', category: 'all' });
  };

  return html`<${ListTop}><${ListTabs} current="areas" />
    <${IndexControls} placeholder=${t('areas.filter')} search=${f.search} onSearch=${(/** @type {string} */ v) => patch({ search: v })}
      count=${filtered.length} kind="" active=${filterCount > 0} onClear=${clear}
      filterChildren=${html`<${Fragment}>
        <${FilterSelect} id="filter-status" value=${f.status} label=${t('lists.status')} onChange=${(/** @type {string} */ v) => patch({ status: v })}>
          <option value="visited">${t('lists.visited')}</option>
          <option value="want">${t('lists.want')}</option>
        <//>
        <${FilterSelect} id="filter-category" value=${f.category} label=${t('lists.category')} onChange=${(/** @type {string} */ v) => patch({ category: v })}>
          ${cats.map((/** @type {string} */ c) => html`<option key=${c} value=${c}>${displayCategory(c)}</option>`)}
        <//>
      <//>`} /><//>
    <${HiddenOnMap} count=${passing.length - filtered.length} onShow=${() => patch({})} />
    <div class="category-grid list-rows" id="area-list">
      ${!rows.length && html`<${EmptyList} text=${t('areas.empty')} action=${t('add.titleArea')} onAction=${canAdd && (() => openAddModal(null, 'area'))} />`}
      ${rows.length > 0 && keys.length === 0 && html`<${EmptyList} text=${t('lists.noMatches')} action=${t('lists.clearFilters')} onAction=${(!!f.search || filterCount > 0) && clear} />`}
      ${keys.map(key => {
        const items = /** @type {Record<string, any[]>} */ (grouped)[key];
        return html`<div class="category-group fade-in" key=${key}>
          <${GroupHeading} className="category-label" colour=${categoryColour(key)}><span>${displayCategory(key)}</span><//>
          <div class="row-list">
            ${items.map(r => html`<${AreaCard} key=${r.a.id} a=${r.a} visited=${r.visited} note=${r.note} />`)}
          </div>
        </div>`;
      })}
    </div>`;
}
