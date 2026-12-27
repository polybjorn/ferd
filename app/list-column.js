import { setActiveTab, setCrumb, state } from './core.js';
import {
  applyMapFilters, cleanupMap, fillMapAdd, homeMapMounted, liftPlace, renderUnifiedMap, setMapCover, showOnMap,
} from './map/index.js';
import { parseFocus, wrappedRouter } from './router.js';
import { t } from './i18n.js';
import { html } from './view.js';
import { render } from 'preact';

// On a wide window a list opens as a column over the map it lists. A
// narrower one would leave too little map beside it, so there, and on a
// phone, a list is a page of its own.
const wide = window.matchMedia('(min-width: 1180px)');
const LISTS = ['#/places', '#/routes', '#/areas', '#/history'];
const column = () => document.getElementById('list-column');

/** The list the column shows, '' while it is closed. */
export function listColumnOpen() { return column()?.dataset.kind || ''; }

// For a page that builds its own #app: nothing narrows or covers its map.
export function dropListColumn() {
  column()?.remove();
  state._listFilter = null;
  setMapCover(0);
}

/** @param {string} kind @param {string} title */
export function prepareListColumn(kind, title) {
  if (!wide.matches) { dropListColumn(); return; }
  if (!homeMapMounted() || !state._navByHash) { dropListColumn(); renderUnifiedMap(null); }
  let el = column();
  if (!el) {
    el = document.createElement('section');
    el.id = 'list-column';
    el.setAttribute('aria-labelledby', 'list-column-title');
    render(html`<div class="list-column-head">
        <h2 id="list-column-title"></h2>
        <a class="ui-button ui-button-quiet" id="list-column-close" href="#/" aria-label=${t('common.close')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </a>
      </div>
      <div id="list-column-body"></div>`, el);
    document.getElementById('app')?.append(el);
  }
  el.dataset.kind = kind;
  const heading = el.querySelector('#list-column-title');
  if (heading) heading.textContent = title;
  if (state._listFilter) { state._listFilter = null; applyMapFilters(); }
  liftPlace(null);
  setMapCover(el.offsetWidth);
  setActiveTab(kind, 'map');
  setCrumb('');
}

export function closeListColumn() {
  const filtered = !!state._listFilter;
  dropListColumn();
  if (filtered) applyMapFilters();
  liftPlace(null);
  fillMapAdd();
  setActiveTab('map');
  setCrumb('');
}

/** What each list page does first, whichever way it is shown. @param {string} kind @param {string} title */
export function enterList(kind, title) {
  if (listColumnOpen()) return;
  setActiveTab(kind);
  setCrumb(title);
  cleanupMap();
}

/** Follows a link to the map, on the map beside the list when it is there. @param {string} href */
export function openEntry(href) {
  const focus = listColumnOpen() ? parseFocus(href) : null;
  if (!focus || !showOnMap(focus)) location.hash = href;
}

wide.addEventListener('change', () => {
  if (LISTS.includes((location.hash || '#/').split('?')[0])) wrappedRouter();
});
