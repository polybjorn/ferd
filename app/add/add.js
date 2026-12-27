import { catalogEnabled, placesEnabled, routesEnabled } from '../prefs.js';
import { AddArea } from '../areas/add-area.js';
import { AddPlace } from '../places/add-place.js';
import { AddRoute } from '../routes/add-route.js';
import { enhanceSelectsIn } from '../select.js';
import { t } from '../i18n.js';
import { DialogHead, html, openViewModal, useEffect, useRef, useState } from '../view.js';
import { Browse } from './browse.js';
import { BrowseRoutes } from './browse-routes.js';
import { BrowseAreas } from './browse-areas.js';

/**
 * @typedef {'place' | 'route' | 'area'} AddKind
 * @typedef {'form' | 'catalog'} AddView
 * @typedef {{ lat: number, lng: number }} Coords
 */

const kindLabel = (/** @type {AddKind} */ kind) => ({ place: t('add.tabPlace'), route: t('add.tabRoute'), area: t('add.tabArea') })[kind];
/** @param {AddKind} kind @param {AddView} view */
const paneTitle = (kind, view) => (view === 'form'
  ? { place: t('add.titlePlace'), route: t('add.titleRoute'), area: t('add.titleArea') }
  : { place: t('add.titleBrowse'), route: t('add.titleBrowseRoutes'), area: t('add.titleBrowseAreas') })[kind];

const FORMS = { place: AddPlace, route: AddRoute, area: AddArea };
const CATALOGS = { place: Browse, route: BrowseRoutes, area: BrowseAreas };

/**
 * One form or catalogue per kind. A pane once shown stays mounted while
 * another is up, so typed text and ticked rows survive a look elsewhere.
 * @param {{ kinds: AddKind[], prefillCoords?: Coords | null, draft?: any,
 *   reopen: (coords: Coords, draft: any) => void }} props
 */
function AddDialog({ kinds, prefillCoords, draft, reopen }) {
  const [kind, setKind] = useState(kinds[0]);
  const [view, setView] = useState(/** @type {AddView} */ ('form'));
  const shown = `${kind}-${view}`;
  const [seen, setSeen] = useState([shown]);
  const body = useRef(/** @type {HTMLDivElement | null} */ (null));
  /** @param {AddKind} k @param {AddView} v */
  const show = (k, v) => {
    setKind(k);
    setView(v);
    setSeen((/** @type {string[]} */ prev) => (prev.includes(`${k}-${v}`) ? prev : [...prev, `${k}-${v}`]));
  };
  // A pane's selects appear after the dialog opened, so they get the themed
  // list here.
  useEffect(() => { enhanceSelectsIn(body.current); }, [shown]);
  // The button that switched the view is hidden now, so focus moves to the
  // one that leads back.
  const lastView = useRef(view);
  useEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    const back = /** @type {HTMLElement | null | undefined} */ (body.current?.querySelector('.add-pane:not([hidden]) [data-view]'));
    back?.focus({ preventScroll: true });
  }, [view]);
  const lead = kinds.length > 1
    ? html`<div class="ui-tabs" id="add-tabs">
        ${kinds.map(k => html`<button type="button" key=${k} data-tab=${k} class="ui-tab" aria-pressed=${String(k === kind)} onClick=${() => show(k, view)}>${kindLabel(k)}</button>`)}
      </div>`
    : null;
  // Catalogue reads the merged catalog in server mode and the bundled one
  // without a server (see fetchCatalog), and is gone when the feature is off.
  const hasCatalog = catalogEnabled();
  return html`<${DialogHead} title=${paneTitle(kind, view)} lead=${lead} />
    <div id="add-body" ref=${body}>
      ${seen.map((/** @type {string} */ key) => {
        const [k, v] = /** @type {[AddKind, AddView]} */ (key.split('-'));
        const Pane = v === 'form' ? FORMS[k] : CATALOGS[k];
        return html`<div class="add-pane" key=${key} hidden=${key !== shown}>
          ${v === 'form'
            ? html`<${Pane} onCatalog=${hasCatalog ? () => show(k, 'catalog') : null} prefillCoords=${prefillCoords} draft=${draft} reopen=${reopen} />`
            : html`<${Pane} onForm=${() => show(k, 'form')} />`}
        </div>`;
      })}
    </div>`;
}

/**
 * @param {Coords | null | undefined} prefillCoords A map pick to start from.
 * @param {'place' | 'route' | 'area' | null} [initialTab]
 * @param {any} [draft] Place fields to restore after a pick on the map.
 */
export function openAddModal(prefillCoords, initialTab = null, draft = undefined) {
  const showPlaces = placesEnabled();
  const showTrails = routesEnabled();
  if (!showPlaces && !showTrails) return;
  // The map's Add button offers every enabled kind; a list's offers its own.
  /** @type {AddKind[]} */
  let kinds = [];
  if (initialTab === 'route') kinds = ['route'];
  else if (initialTab === 'area' && showPlaces) kinds = ['area'];
  else if (initialTab === 'place') kinds = showPlaces ? ['place'] : ['route'];
  else {
    if (showPlaces) kinds.push('place');
    if (showTrails) kinds.push('route');
    if (showPlaces) kinds.push('area');
  }
  const reopen = (/** @type {Coords} */ coords, /** @type {any} */ snapshot) => openAddModal(coords, 'place', snapshot);
  openViewModal(html`<${AddDialog} kinds=${kinds} prefillCoords=${prefillCoords} draft=${draft} reopen=${reopen} />`, { phone: 'fullscreen' });
}
