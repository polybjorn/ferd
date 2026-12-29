import { state } from '../core.js';
import { applyAuth, hasServer, isReadOnly } from '../server.js';
import {
  refreshMapFeatures, refreshOpenPlacePopup, refreshPlaceMarkerIcons, refreshTrailWeights, setTilePicker, swapPlaceClusterGroup,
  syncCountriesOnMap,
} from '../map/index.js';
import {
  BASE_LAYER_NAMES, applyControlVisibility, featureVisible, getClusterPlaces,
  getDefaultShow, getDefaultTileLayer, getRememberView, getShowExpandButton, getShowField,
  applyLanguage, getLanguage, getPlaceCards, getRoutePictures, getShowFilterPanel, getShowTilePicker, getShowZoomControls, getUnits, logsAvailable,
  placesAvailable, placesEnabled, refreshTabVisibility, routesAvailable, routesEnabled,
  setFeatureHidden, setFeatureVisible, setPref, zoomControlsKey,
} from '../prefs.js';
import { reloadCatalogCache } from '../places-list.js';
import {
  MODES, THEMES, applyTheme, applyTileFilter, getMarkerSizeKey, getPinStyle, getStoredMode,
  getStoredTheme, getTileFilter, getTrailWeightKey,
} from '../theme.js';
import { api, apiUrl, refreshAuthState, renderAuthWidget } from '../auth.js';
import { LANGUAGES, apiError, t } from '../i18n.js';
import { localBackup } from '../backup.js';
import { closeModal } from '../modal.js';
import { warn } from '../notice.js';
import { saveDownload } from '../download.js';
import { openManageCategoriesModal } from './categories.js';
import { settingsPages } from './pages.js';
import { openManageRegionsModal } from './regions.js';
import { openMarkedCountriesModal } from './countries.js';
import {
  AdminCatalog, AdminStats, AdminUsers, Sessions, Tokens, renderAdminCatalog,
} from './account.js';
import { enhanceSelectsIn, openConfirmModal } from '../select.js';
import { sync } from '../store.js';
import {
  CopyButton, DialogHead, ErrorBox, Field, RadioPills, Toggle, html, openViewModal, useEffect, useRef, usePhone, useState,
} from '../view.js';
import { wrappedRouter } from '../router.js';
import { listColumnOpen } from '../list-column.js';

/** @param {string | null | undefined} ua */
export function deviceLabel(ua) {
  if (!ua) return t('device.unknown');
  const s = ua.toLowerCase();
  if (s.includes('iphone')) return 'iPhone';
  if (s.includes('ipad')) return 'iPad';
  if (s.includes('android')) return 'Android';
  if (s.includes('mac os x') || s.includes('macintosh')) return 'macOS';
  if (s.includes('windows')) return 'Windows';
  if (s.includes('linux')) return 'Linux';
  if (s.startsWith('curl/')) return 'curl';
  return ua.slice(0, 32) + (ua.length > 32 ? '…' : '');
}
/** @param {number} unixSec */
export function timeAgo(unixSec) {
  const d = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (d < 60) return t('time.seconds', { n: d });
  if (d < 3600) return t('time.minutes', { n: Math.floor(d / 60) });
  if (d < 86400) return t('time.hours', { n: Math.floor(d / 3600) });
  if (d < 86400 * 30) return t('time.days', { n: Math.floor(d / 86400) });
  return shortDate(unixSec);
}
// "1 Mar 2027". English takes the British order, since the day-first form is
// the one Norwegian uses too.
/** @param {number} unixSec */
export function shortDate(unixSec) {
  const lang = getLanguage();
  return new Date(unixSec * 1000).toLocaleDateString(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** @type {Record<string, { path: string, fallbackName: string, mimeType: string }>} */
const EXPORT_FORMATS = {
  zip: {
    path: '/me/export',
    fallbackName: 'ferd-export.zip',
    mimeType: 'application/zip',
  },
  geojson: {
    path: '/me/export.geojson',
    fallbackName: 'ferd.geojson',
    mimeType: 'application/geo+json',
  },
};

/** @type {Record<string, string>} */
const MODE_LABELS = {
  dark: 'settings.appearance.modeDark', light: 'settings.appearance.modeLight', system: 'settings.appearance.modeSystem',
};
/** @type {Record<string, string>} */
const THEME_LABELS = {
  nord: 'Nord',
  solarized: 'Solarized',
  gruvbox: 'Gruvbox',
  catppuccin: 'Catppuccin',
  'rose-pine': 'Rosé Pine',
  'tokyo-night': 'Tokyo Night',
  dracula: 'Dracula',
};

/**
 * A computer has the list of pages beside the page. A phone has it as a page
 * of its own (settings-page.js), and opens the dialog on the one pressed.
 * @param {string} [page]
 */
export function openSettingsModal(page) {
  const pages = settingsPages();
  openViewModal(html`<${SettingsView} pages=${pages} first=${page || pages[0].name} />`, { phone: 'fullscreen' });
}

/**
 * @typedef {object} SettingsEnv
 * @property {boolean} local
 * @property {boolean} readOnly
 * @property {boolean} placesAvailable
 * @property {boolean} routesAvailable
 * @property {boolean} placesEnabled
 * @property {boolean} routesEnabled
 * @property {boolean} logsAvailable
 * @property {boolean} sharing
 */

/** @returns {SettingsEnv} */
const readEnv = () => ({
  local: !hasServer(),
  readOnly: isReadOnly(),
  placesAvailable: placesAvailable(),
  routesAvailable: routesAvailable(),
  placesEnabled: placesEnabled(),
  routesEnabled: routesEnabled(),
  logsAvailable: logsAvailable(),
  sharing: !!(state.auth.publishing_open || state.auth.is_admin),
});

const CHEVRON_LEFT = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;

/** @param {{ pages: import('./pages.js').SettingsPage[], first: string }} props */
function SettingsView({ pages, first }) {
  const phone = usePhone();
  const [tab, setTab] = useState(first);
  // Read as the dialog opens and after a reset: a toggle inside it changes
  // some of these, and the rows they decide stay put until then.
  const [env, setEnv] = useState(readEnv);
  // The header's Reset compares the page with its defaults, so any control
  // that changed draws it again.
  const [, setTouched] = useState(0);
  // Controls read their value once, so a reset mounts the page anew.
  const [resets, setResets] = useState(0);
  const [undo, setUndo] = useState(/** @type {Undo | null} */ (null));
  // A page mounts on its first visit and then stays, so the admin pages fetch
  // nothing until opened and a half-filled form survives a look elsewhere.
  const seen = useRef(/** @type {Set<string>} */ (new Set()));
  seen.current.add(tab);
  // The password form is on Account and the session list on Security.
  const [sessionsVersion, setSessionsVersion] = useState(0);
  // Bumped after a change that the user list and the stats both count.
  const [adminVersion, setAdminVersion] = useState(0);
  const adminChanged = () => setAdminVersion((/** @type {number} */ n) => n + 1);
  // Picking a language re-renders the dialog, whose text all comes from t().
  const [, setLanguageShown] = useState(getLanguage());
  /** @param {string} code */
  const pickLanguage = code => { switchLanguage(code).then(() => setLanguageShown(code)); };
  const back = useRef(/** @type {HTMLButtonElement | null} */ (null));
  // The dialog opens empty, before there is anything in it to focus.
  useEffect(() => { back.current?.focus(); }, []);
  const body = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    // A select a page renders after the dialog opened would keep the system
    // picker, so each page themes its own.
    enhanceSelectsIn(body.current);
    if (body.current) body.current.scrollTop = 0;
  }, [tab]);
  // A reset draws the page's selects again, and stays where it was scrolled.
  useEffect(() => { enhanceSelectsIn(body.current); }, [resets]);
  const current = /** @type {import('./pages.js').SettingsPage} */ (pages.find(p => p.name === tab));
  const pagePrefs = preferencesOn(tab, env, phone);
  const changed = pagePrefs.filter(p => p.get() !== p.def);
  const redrawn = () => { setEnv(readEnv()); setResets((/** @type {number} */ n) => n + 1); };
  const reset = () => {
    const values = changed.map(p => ({ p, value: p.get() }));
    values.forEach(({ p }) => p.set(p.def));
    setUndo({ page: tab, values });
    redrawn();
  };
  const undoReset = () => {
    /** @type {Undo} */ (undo).values.forEach(({ p, value }) => p.set(value));
    setUndo(null);
    redrawn();
  };
  // One button in one place: after a reset it takes it back, until the page
  // is changed again or left.
  const undoable = undo && undo.page === tab;
  const name = t(current.label);
  const lead = html`<div class="settings-lead">
    ${phone
      ? html`<h2 class="ui-dialog-title"><button type="button" class="ui-button ui-button-quiet settings-back" ref=${back} aria-label=${t('nav.back') + ', ' + name} onClick=${closeModal}>${CHEVRON_LEFT}<span>${name}</span></button></h2>`
      : html`<h2 class="ui-dialog-title settings-title">${t('auth.settings')}</h2><span class="settings-page-name">${name}</span>`}
    ${(undoable || changed.length > 0) && html`<button type="button" class="ui-button ui-button-quiet settings-reset" onClick=${undoable ? undoReset : reset}>${t(undoable ? 'settings.undoReset' : 'settings.reset')}</button>`}
  </div>`;
  /** @type {(name: string, body: () => any) => any} */
  const panel = (name, body) => seen.current.has(name) &&
    html`<div key=${name} data-panel=${name} hidden=${name !== tab}>${body()}</div>`;
  const touched = () => { setUndo(null); setTouched((/** @type {number} */ n) => n + 1); };
  return html`
    <${DialogHead} lead=${lead} />
    <div class="settings-cols" id="settings-body">
      ${!phone && html`<nav class="settings-nav" id="settings-nav" aria-label=${t('auth.settings')}>
        ${pages.map((p, i) => html`
          ${i > 0 && pages[i - 1].group !== p.group && html`<hr key=${p.group} />`}
          <button type="button" key=${p.name} data-page=${p.name} aria-current=${p.name === tab ? 'page' : undefined} onClick=${() => { setTab(p.name); setUndo(null); }}>
            ${t(p.label)}
          </button>`)}
      </nav>`}
      <div class="ui-dialog-body" ref=${body} onChange=${touched}>
        ${panel('general', () => html`<${GeneralPanel} key=${resets} env=${env} onLanguage=${pickLanguage} />`)}
        ${panel('appearance', () => html`<${AppearancePanel} key=${resets} env=${env} />`)}
        ${panel('map', () => html`<${MapPanel} key=${resets} />`)}
        ${panel('lists', () => html`<${ListsPanel} env=${env} />`)}
        ${panel('account', () => html`<${AccountPanel} env=${env} onPasswordChanged=${() => setSessionsVersion((/** @type {number} */ n) => n + 1)} />`)}
        ${panel('security', () => html`<${SecurityPanel} sessionsVersion=${sessionsVersion} />`)}
        ${panel('backup', () => (env.local ? html`<${LocalBackup} />` : html`<${ServerBackup} />`))}
        ${panel('server', () => html`<${ServerPanel} version=${adminVersion} onChanged=${adminChanged} />`)}
        ${panel('users', () => html`<${Section} title=${t('admin.users')}><${AdminUsers} version=${adminVersion} onChanged=${adminChanged} /><//>`)}
      </div>
    </div>`;
}

// A titled group of rows. `action` sits at the end of its heading.
/** @param {{ title: string, action?: any, children?: any }} props */
export function Section({ title, action, children }) {
  return html`<section class="settings-sec">
    <div class="settings-sec-head"><h3>${title}</h3>${action}</div>
    ${children}
  </section>`;
}

// A section of tick boxes, two to a row.
/** @param {{ title: string, children?: any }} props */
function CheckSection({ title, children }) {
  return html`<${Section} title=${title}><div class="settings-checks" role="group" aria-label=${title}>${children}</div><//>`;
}

// A name at the start of the row and its control at the end. The name is no
// <label>: a control here takes its own aria-label.
/** @param {{ label: any, hint?: any, children?: any }} props */
export function Row({ label, hint, children }) {
  return html`<div class="settings-row">
    <div class="settings-row-text"><span>${label}</span>${hint && html`<small>${hint}</small>`}</div>
    ${children}
  </div>`;
}

/** @param {{ id: string, label?: string, options: string[][], initial: string, onPick: (v: string) => void }} props */
function Select({ id, label, options, initial, onPick }) {
  return html`<select id=${id} aria-label=${label} onChange=${(/** @type {any} */ e) => onPick(e.currentTarget.value)}>
    ${options.map(([v, l]) => html`<option key=${v} value=${v} selected=${v === initial}>${l}</option>`)}
  </select>`;
}

/** @param {{ id: string, label: string, options: string[][], initial: string, onPick: (v: string) => void }} props */
function SelectRow(props) {
  return html`<${Row} label=${props.label}><div class="ui-field"><${Select} ...${props} /></div><//>`;
}
/** @param {{ name: string, label: string, options: string[][], initial: string, onPick: (v: string) => void }} props */
function ChoiceRow(props) {
  return html`<${Row} label=${props.label}><${RadioPills} variant="radio-segmented" ...${props} /><//>`;
}

// A new language applies at once: the chrome and the page behind the dialog
// redraw in it. The home map keeps its layers and redraws only its panel and
// an open popup, as a feature toggle does, since a rebuild would blink.
/** @param {string} code */
async function switchLanguage(code) {
  setPref('lang', code);
  await applyLanguage();
  renderAuthWidget();
  const base = (location.hash || '#/').split('?')[0];
  const homeMap = base === '#/' || base === '#' || base === '#/map' || base.startsWith('#/place/') || base.startsWith('#/route/');
  if (homeMap && refreshMapFeatures()) refreshOpenPlacePopup();
  else wrappedRouter();
}

/** @param {{ id: string, label: string, hint: string, onOpen: () => void }} props */
function ManageRow({ id, label, hint, onOpen }) {
  return html`<${Row} label=${label} hint=${hint}>
    <button type="button" class="ui-button" id=${id} aria-label=${t('common.manage') + ' ' + label} onClick=${onOpen}>${t('common.manage')}</button>
  <//>`;
}

// Places and Routes. Layer groups are pre-built, so visibility applies in
// place instead of tearing down the map, which would blink while Settings is
// open. The filter panel is rebuilt so its tab row drops or adds the feature.
/**
 * @param {string} feat
 * @param {boolean} on
 */
function setMainFeature(feat, on) {
  setFeatureHidden(feat, !on);
  refreshTabVisibility();
  // Keeps the menu's phone Places/Routes section in sync.
  renderAuthWidget();
  // An open list belongs to the feature too, so it follows the switch.
  if (!refreshMapFeatures() || listColumnOpen()) wrappedRouter();
}

// Menu items and the Add modal's Browse tab, none of which touch the map.
/**
 * @param {string} feat
 * @param {boolean} on
 */
function setSecondaryFeature(feat, on) {
  setFeatureVisible(feat, on);
  renderAuthWidget();
  if (feat === 'history') refreshTabVisibility();
  if (feat === 'countries') syncCountriesOnMap();
  if (feat === 'history' && !on && (location.hash || '').startsWith('#/history')) {
    location.hash = '#/';
  }
}

// An optional field shows on place and route cards, map popups and the route
// detail page. The lists are redrawn so the change shows under Settings; the
// home map is not, since only its popups change and refreshOpenPlacePopup
// catches an open one.
/**
 * @param {string} key
 * @param {boolean} on
 */
function setOptionalField(key, on) {
  setPref('show-' + key, on ? 'true' : 'false');
  const hash = location.hash || '#/';
  if (hash.startsWith('#/places') || hash.startsWith('#/routes')) wrappedRouter();
  else refreshOpenPlacePopup();
}

const OPTIONAL_FIELDS = [
  ['date', 'settings.general.fieldDate'], ['image', 'settings.general.fieldImage'],
  ['local-name', 'settings.general.fieldLocalName'], ['note', 'settings.general.fieldNote'],
  ['rating', 'settings.general.fieldRating'], ['tags', 'settings.general.fieldTags'],
];

/** @param {{ env: SettingsEnv, onLanguage: (code: string) => void }} props */
function GeneralPanel({ env, onLanguage }) {
  /** @type {(feat: string, label: string, set: (feat: string, on: boolean) => void, isOn: boolean) => any} */
  const feature = (feat, label, set, isOn) => html`<${Toggle} check id=${'s-feat-' + feat} label=${label} initial=${isOn} onToggle=${(/** @type {boolean} */ on) => set(feat, on)} />`;
  const pe = env.placesEnabled, re = env.routesEnabled;
  return html`
    ${(env.placesAvailable || env.routesAvailable) && html`<${CheckSection} title=${t('settings.general.visibleFeatures')}>
      ${env.placesAvailable && feature('places', t('settings.general.places'), setMainFeature, pe)}
      ${env.routesAvailable && feature('routes', t('settings.general.routes'), setMainFeature, re)}
      ${(pe || re) && feature('history', t('settings.general.history'), setSecondaryFeature, featureVisible('history'))}
      ${pe && feature('catalog', t('settings.general.catalog'), setSecondaryFeature, featureVisible('catalog'))}
      ${env.logsAvailable && feature('logs', t('settings.general.logs'), setSecondaryFeature, featureVisible('logs'))}
      ${pe && feature('countries', t('settings.general.countries'), setSecondaryFeature, featureVisible('countries'))}
    <//>`}
    ${!env.readOnly && html`<${CheckSection} title=${t('settings.general.optionalFields')}>
      ${OPTIONAL_FIELDS.map(([key, label]) => html`<${Toggle} check key=${key} field=${key} label=${t(label)} initial=${getShowField(key)} onToggle=${(/** @type {boolean} */ on) => setOptionalField(key, on)} />`)}
    <//>`}
    <${Section} title=${t('settings.general.languageUnits')}>
      <${SelectRow} id="s-language" label=${t('settings.general.language')} options=${LANGUAGES} initial=${getLanguage()} onPick=${onLanguage} />
      <${ChoiceRow} name="units" label=${t('settings.general.units')} options=${[['imperial', t('settings.general.imperial')], ['metric', t('settings.general.metric')]]} ...${choice('units')} />
    <//>`;
}

/** @param {{ env: SettingsEnv }} props */
function ListsPanel({ env }) {
  return html`<${Section} title=${t('settings.general.yourLists')}>
    ${env.placesAvailable && html`<${ManageRow} id="s-manage-cats" label=${t('settings.general.categories')} hint=${t('settings.general.categoriesHint')} onOpen=${openManageCategoriesModal} />`}
    ${env.routesAvailable && html`<${ManageRow} id="s-manage-regions" label=${t('settings.general.regions')} hint=${t('settings.general.regionsHint')} onOpen=${openManageRegionsModal} />`}
    ${env.placesEnabled && html`<${ManageRow} id="s-manage-countries" label=${t('settings.general.markedCountries')} hint=${t('settings.general.markedCountriesHint')} onOpen=${openMarkedCountriesModal} />`}
  <//>`;
}

// The on/off preferences on Appearance and Map, and what each changes right away.
// Only the default tile layer needs the map rebuilt, which blinks it.
/**
 * @param {string} key
 * @param {boolean} on
 */
function setSwitchPref(key, on) {
  setPref(key, on ? 'true' : 'false');
  if (key === 'remember-view') {
    // Read on the next navigation only.
    if (!on) {
      try { localStorage.removeItem('last-view'); } catch {}
    }
    return;
  }
  if (key === 'cluster-places') {
    swapPlaceClusterGroup();
    return;
  }
  if (key === 'tile-picker') {
    setTilePicker(on);
    return;
  }
  // The filter panel, zoom and expand controls hide through body classes.
  applyControlVisibility();
}

// The durable default, plus the session's state so the next map navigation
// follows it.
const DEFAULT_SHOW = [
  ['s-def-visited', 'visited', 'showVisited', 'settings.appearance.visited'],
  ['s-def-want', 'want', 'showWant', 'settings.appearance.want'],
  ['s-def-completed', 'completed', 'showCompleted', 'settings.appearance.completed'],
  ['s-def-planned', 'planned', 'showPlanned', 'settings.appearance.planned'],
];

/** @param {string} status @param {string} stateKey @param {boolean} on */
function setDefaultShow(status, stateKey, on) {
  setPref('default-show-' + status, on ? 'true' : 'false');
  /** @type {any} */ (state)[stateKey] = on;
}

/** @type {(id: string, key: string, label: string, initial: boolean, check?: boolean) => any} */
const prefToggle = (id, key, label, initial, check = false) =>
  html`<${Toggle} check=${check} id=${id} label=${label} initial=${initial} onToggle=${(/** @type {boolean} */ on) => setSwitchPref(key, on)} />`;
const prefCheck = (/** @type {string} */ id, /** @type {string} */ key, /** @type {string} */ label, /** @type {boolean} */ initial) => prefToggle(id, key, label, initial, true);

// The pages with route pictures, redrawn so a pick shows under Settings.
const ROUTE_PICTURE_PAGES = ['#/routes', '#/history'];

/**
 * A preference as Settings handles it. `set` saves the value and applies it.
 * @typedef {{ def: string, get: () => string, set: (v: string) => void }} Preference
 */
/** @typedef {{ page: string, values: { p: Preference, value: string }[] }} Undo */

/** @type {(key: string, def: string, get: () => string, apply?: (v: string) => void) => Preference} */
const saved = (key, def, get, apply) => ({ def, get, set: v => { setPref(key, v); if (apply) apply(v); } });

// Those picked from a list of values.
/** @type {Record<string, Preference>} */
const CHOICES = {
  units: saved('units', 'metric', getUnits),
  theme: saved('theme', 'nord', getStoredTheme, v => applyTheme(v, getStoredMode())),
  mode: saved('mode', 'system', getStoredMode, v => applyTheme(getStoredTheme(), v)),
  'pin-style': saved('pin-style', 'ring', getPinStyle, () => refreshPlaceMarkerIcons()),
  'marker-size': saved('marker-size', 'default', getMarkerSizeKey, () => refreshPlaceMarkerIcons()),
  'route-weight': saved('route-weight', 'default', getTrailWeightKey, () => refreshTrailWeights()),
  'place-cards': saved('place-cards', 'bottom', getPlaceCards),
  'route-pictures': saved('route-pictures', 'muted', getRoutePictures, () => {
    if (ROUTE_PICTURE_PAGES.includes((location.hash || '').split('?')[0])) wrappedRouter();
  }),
  'tile-layer': saved('tile-layer', BASE_LAYER_NAMES[0], getDefaultTileLayer, () => wrappedRouter()),
  'tile-filter': saved('tile-filter', 'none', getTileFilter, applyTileFilter),
};
const choice = (/** @type {string} */ key) => ({ initial: CHOICES[key].get(), onPick: CHOICES[key].set });

/** @type {(def: boolean, get: () => boolean, set: (on: boolean) => void) => Preference} */
const onOff = (def, get, set) => ({ def: String(def), get: () => String(get()), set: v => set(v === 'true') });

// What a reset of the page covers: what the page shows, but for the language,
// since the page would turn into one the reader may not know.
/** @param {string} page @param {SettingsEnv} env @param {boolean} phone @returns {Preference[]} */
function preferencesOn(page, env, phone) {
  /** @type {(on: boolean, prefs: Preference[]) => Preference[]} */
  const when = (on, prefs) => (on ? prefs : []);
  /** @type {(feat: string, def?: boolean) => Preference} */
  const secondary = (feat, def = true) => onOff(def, () => featureVisible(feat), on => setSecondaryFeature(feat, on));
  if (page === 'general') {
    return [
      ...when(env.placesAvailable, [onOff(true, placesEnabled, on => setMainFeature('places', on))]),
      ...when(env.routesAvailable, [onOff(true, routesEnabled, on => setMainFeature('routes', on))]),
      ...when(env.placesAvailable || env.routesAvailable, [secondary('history')]),
      ...when(env.placesAvailable, [secondary('catalog'), secondary('countries', false)]),
      ...when(env.logsAvailable, [secondary('logs', false)]),
      ...when(!env.readOnly, OPTIONAL_FIELDS.map(([key]) => onOff(true, () => getShowField(key), on => setOptionalField(key, on)))),
      CHOICES.units,
    ];
  }
  if (page === 'appearance') {
    return [
      CHOICES.theme, CHOICES.mode, CHOICES['pin-style'], CHOICES['marker-size'], CHOICES['route-weight'],
      ...when(env.placesAvailable, [onOff(true, getClusterPlaces, on => setSwitchPref('cluster-places', on))]),
      ...when(phone, [CHOICES['place-cards']]),
      ...when(env.routesAvailable, [CHOICES['route-pictures']]),
    ];
  }
  if (page === 'map') {
    return [
      ...DEFAULT_SHOW.map(([, status, stateKey]) => onOff(true, () => getDefaultShow(status), on => setDefaultShow(status, stateKey, on))),
      CHOICES['tile-layer'], CHOICES['tile-filter'],
      onOff(true, getRememberView, on => setSwitchPref('remember-view', on)),
      onOff(true, getShowTilePicker, on => setSwitchPref('tile-picker', on)),
      onOff(true, getShowFilterPanel, on => setSwitchPref('map-filter', on)),
      onOff(zoomControlsKey() === 'map-zoom', getShowZoomControls, on => setSwitchPref(zoomControlsKey(), on)),
      onOff(true, getShowExpandButton, on => setSwitchPref('map-expand', on)),
    ];
  }
  return [];
}

/** @param {{ env: SettingsEnv }} props */
function AppearancePanel({ env }) {
  const phone = usePhone();
  return html`
    <${Section} title=${t('settings.appearance.theme')}>
      <${SelectRow} id="s-theme" label=${t('settings.appearance.theme')} options=${THEMES.map(v => [v, THEME_LABELS[v] || v])} ...${choice('theme')} />
      <${SelectRow} id="s-mode" label=${t('settings.appearance.mode')} options=${MODES.map(v => [v, t(MODE_LABELS[v])])} ...${choice('mode')} />
    <//>
    <${Section} title=${t('settings.appearance.markers')}>
      <${SelectRow} id="s-pin-style" label=${t('settings.appearance.pinStyle')} options=${[['dot', t('settings.appearance.pinDot')], ['tag', t('settings.appearance.pinFlag')], ['pin', t('settings.appearance.pinPin')], ['ring', t('settings.appearance.pinRing')]]} ...${choice('pin-style')} />
      ${env.placesAvailable && prefToggle('s-cluster', 'cluster-places', t('settings.appearance.cluster'), getClusterPlaces())}
      <${ChoiceRow} name="marker-size" label=${t('settings.appearance.markerSize')} options=${[['small', t('settings.appearance.small')], ['default', t('settings.appearance.default')], ['large', t('settings.appearance.large')]]} ...${choice('marker-size')} />
      <${ChoiceRow} name="route-weight" label=${t('settings.appearance.routeWeight')} options=${[['thin', t('settings.appearance.thin')], ['default', t('settings.appearance.default')], ['thick', t('settings.appearance.thick')]]} ...${choice('route-weight')} />
      ${phone && html`<${ChoiceRow} name="place-cards" label=${t('settings.appearance.placeCards')} options=${[['bottom', t('settings.appearance.cardsBottom')], ['pin', t('settings.appearance.cardsPin')]]} ...${choice('place-cards')} />`}
      ${env.routesAvailable && html`<${SelectRow} id="s-route-pictures" label=${t('settings.appearance.routePictures')} options=${[['color', t('settings.appearance.picturesColor')], ['muted', t('settings.appearance.picturesMuted')], ['line', t('settings.appearance.picturesLine')]]} ...${choice('route-pictures')} />`}
    <//>`;
}

function MapPanel() {
  return html`
    <${CheckSection} title=${t('settings.appearance.defaultVisibility')}>
      ${DEFAULT_SHOW.map(([id, status, stateKey, label]) => html`<${Toggle} check key=${id} id=${id} label=${t(label)} initial=${getDefaultShow(status)} onToggle=${(/** @type {boolean} */ on) => setDefaultShow(status, stateKey, on)} />`)}
    <//>
    <${Section} title=${t('settings.appearance.map')}>
      <${SelectRow} id="s-tile" label=${t('settings.appearance.tileLayer')} options=${BASE_LAYER_NAMES.map(n => [n, n])} ...${choice('tile-layer')} />
      <${SelectRow} id="s-tile-filter" label=${t('settings.appearance.tileStyle')} options=${[['none', t('settings.appearance.tileNone')], ['contrast', t('settings.appearance.tileContrast')], ['grayscale', t('settings.appearance.tileGrayscale')], ['muted', t('settings.appearance.tileMuted')], ['sepia', t('settings.appearance.tileSepia')]]} ...${choice('tile-filter')} />
      ${prefToggle('s-remember-view', 'remember-view', t('settings.appearance.rememberView'), getRememberView())}
    <//>
    <${CheckSection} title=${t('settings.appearance.controls')}>
      ${prefCheck('s-tile-picker', 'tile-picker', t('settings.appearance.tilePicker'), getShowTilePicker())}
      ${prefCheck('s-map-filter', 'map-filter', t('settings.appearance.filterPanel'), getShowFilterPanel())}
      ${prefCheck('s-map-zoom', zoomControlsKey(), t('settings.appearance.zoomButtons'), getShowZoomControls())}
      ${prefCheck('s-map-expand', 'map-expand', t('settings.appearance.expandButton'), getShowExpandButton())}
    <//>`;
}

// A zip import. `run` resolves to the message to show and whether the page is
// about to reload, in which case the button stays busy.
/**
 * @typedef {object} ImportResult
 * @property {string} message
 * @property {boolean} [reloading]
 */

/**
 * The `POST /api/me/import` response. `manifest` reports the manifest_cmd run.
 * @typedef {object} ImportResponse
 * @property {true} ok
 * @property {'replace' | 'merge' | 'prefs'} mode
 * @property {{ places: number, areas: number, gpx: number, metadata: number, prefs: number }} imported
 * @property {{ ran: boolean, reason?: string, exit_code?: number, stderr_tail?: string }} manifest
 */

/**
 * The `POST /api/me/tokens` response, the one place the secret is shown.
 * @typedef {object} NewToken
 * @property {string} token
 * @property {string} name
 * @property {string} scope
 * @property {number | null} expires_at
 */

/**
 * @param {{
 *   ids: Record<string, string>,
 *   modeName: string,
 *   modes: string[][],
 *   replaceBody: string,
 *   run: (file: File, mode: string) => Promise<ImportResult>,
 * }} props
 */
function ImportSection({ ids, modeName, modes, replaceBody, run }) {
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const picked = () => {
    const f = fileRef.current.files && fileRef.current.files[0];
    setFileName(f ? f.name : '');
    setDone('');
  };
  const start = () => {
    const file = fileRef.current.files && fileRef.current.files[0];
    setError('');
    if (!file) return;
    const go = () => {
      setBusy(true);
      run(file, mode).then(res => {
        setDone(res.message);
        if (res.reloading) return;
        fileRef.current.value = '';
        setFileName('');
        setBusy(false);
      }).catch(err => {
        setBusy(false);
        setError(err.message);
      });
    };
    if (mode !== 'replace') { go(); return; }
    openConfirmModal({ title: t('transfer.replaceTitle'), body: replaceBody, confirmLabel: t('transfer.replace'), danger: true })
      .then(ok => { if (ok) go(); });
  };
  return html`
    <div class="settings-row">
      <div class="settings-row-text"><span>${t('transfer.fromExport')}</span><small id=${ids.name}>${fileName || t('transfer.noFile')}</small></div>
      <input type="file" id=${ids.file} tabindex="-1" aria-label=${t('transfer.chooseFile')} accept=".zip,application/zip" class="file-input-hidden" ref=${fileRef} onChange=${picked} />
      <button type="button" class="ui-button" id=${ids.pick} onClick=${() => fileRef.current.click()}>${t('transfer.chooseFile')}</button>
    </div>
    <div class="settings-row settings-row-wrap">
      <${RadioPills} name=${modeName} label=${t('transfer.import')} options=${modes} initial="merge" variant="radio-segmented" onPick=${setMode} />
      <div class="settings-form-end"><button type="button" class="ui-button ui-button-primary" id=${ids.start} disabled=${busy || !fileName} onClick=${start}>${busy ? t('transfer.importing') : t('transfer.import')}</button></div>
    </div>
    <${ErrorBox} id=${ids.error} msg=${error} />
    <div class="success-box" id=${ids.success} hidden=${!done}>${done}</div>`;
}

// Without a server, the export is the only durable copy.
function LocalBackup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const exportZip = () => {
    setError('');
    setBusy(true);
    localBackup.exportZip()
      .then(blob => saveDownload(blob, 'ferd-local-export.zip', 'application/zip'))
      .catch(e => setError(t('backup.exportFailed', { message: t(e.message) })))
      .finally(() => setBusy(false));
  };
  /**
   * @param {File} file
   * @param {string} mode
   */
  const runImport = (file, mode) => localBackup.importZip(file, mode).then(res => {
    setTimeout(() => location.reload(), 900);
    return {
      message: importedList({ places: res.places, areas: res.areas, gpx: res.routes })
        ? t('backup.imported', { list: importedList({ places: res.places, areas: res.areas, gpx: res.routes }) })
        : t('account.nothingImported'),
      reloading: true,
    };
  }, e => { throw new Error(t('backup.importFailed', { message: t(e.message) })); });
  return html`
    <${Section} title=${t('backup.export')}>
      <${Row} label=${t('transfer.everything')} hint=${t('transfer.everythingHint')}>
        <button type="button" class="ui-button" id="s-local-export" disabled=${busy} onClick=${exportZip}>${busy ? t('backup.exporting') : t('transfer.downloadZip')}</button>
      <//>
      <${ErrorBox} id="s-local-export-error" msg=${error} />
    <//>
    <${Section} title=${t('backup.import')}>
      <${ImportSection}
        ids=${{ file: 's-local-import-file', pick: 's-local-import-pick', name: 's-local-import-name', start: 's-local-import-btn', error: 's-local-import-error', success: 's-local-import-success' }}
        modeName="local-import-mode" modes=${[['merge', t('transfer.merge')], ['replace', t('transfer.replaceAll')]]}
        replaceBody=${t('backup.replaceBody')}
        run=${runImport} />
    <//>`;
}

function PublicSharing() {
  const [linkOpen, setLinkOpen] = useState(!!state.auth.published);
  const urlRef = useRef(null);
  /**
   * @param {boolean} wanted
   * @param {(on: boolean) => void} set
   */
  const toggle = (wanted, set) => {
    api('POST', '/me/publish', { published: wanted })
      .then(() => { setLinkOpen(wanted); return refreshAuthState(); })
      .catch(err => { warn(t(wanted ? 'account.publishFailed' : 'account.unpublishFailed', { message: err.message })); set(!wanted); });
  };
  return html`
    <${Section} title=${t('account.publicSharing')}>
      <${Toggle} id="s-publish" label=${t('account.makePublic')} initial=${state.auth.published} onToggle=${toggle} />
      <div id="s-publish-link" class=${'ui-collapse' + (linkOpen ? ' open' : '')}>
        <div class="ui-collapse-body">
          <div class="settings-fields">
            <${Field} id="s-publish-url" label=${t('account.publicLink')}>
              <div class="ui-control-row">
                <input type="text" id="s-publish-url" readonly value=${location.origin + '/u/' + (state.auth.username || '') + '/'} ref=${urlRef} />
                <${CopyButton} id="s-publish-copy" class="ui-button" target=${urlRef} />
              </div>
              <p class="ui-hint">${t('account.publicLinkHint')}</p>
            <//>
          </div>
        </div>
      </div>
    <//>`;
}

function ServerBackup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** @param {string} format */
  const start = format => {
    const f = EXPORT_FORMATS[format];
    setError('');
    setBusy(true);
    fetch(apiUrl(f.path), applyAuth({})).then(async r => {
      if (!r.ok) {
        let msg = 'HTTP ' + r.status;
        try { const j = await r.json(); if (j && j.error) msg = apiError(j, r.status); } catch {}
        throw new Error(msg);
      }
      const m = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '');
      await saveDownload(await r.blob(), m ? m[1] : f.fallbackName, f.mimeType);
    }).catch(err => setError(err.message))
      .finally(() => setBusy(false));
  };
  return html`
    <${Section} title=${t('account.export')}>
      <${Row} label=${t('transfer.everything')} hint=${t('transfer.everythingHint')}>
        <button type="button" class="ui-button" id="s-export" disabled=${busy} onClick=${() => start('zip')}>${t('transfer.downloadZip')}</button>
      <//>
      <${Row} label=${t('transfer.mapData')} hint=${t('transfer.mapDataHint')}>
        <button type="button" class="ui-button" id="s-export-geojson" disabled=${busy} onClick=${() => start('geojson')}>${t('transfer.downloadGeojson')}</button>
      <//>
      <${ErrorBox} id="s-export-error" msg=${error} />
    <//>
    <${Section} title=${t('account.import')}>
      <${ImportSection}
        ids=${{ file: 's-import-file', pick: 's-import-pick', name: 's-import-name', start: 's-import', error: 's-import-error', success: 's-import-success' }}
        modeName="import-mode" modes=${[['merge', t('transfer.merge')], ['replace', t('transfer.replaceAll')], ['prefs', t('transfer.prefsOnly')]]}
        replaceBody=${t('account.replaceBody')}
        run=${runServerImport} />
    <//>`;
}

/**
 * @param {File} file
 * @param {string} mode
 * @returns {Promise<ImportResult>}
 */
function runServerImport(file, mode) {
  return fetch(apiUrl('/me/import?mode=' + mode), applyAuth({
    method: 'POST',
    headers: { 'Content-Type': 'application/zip' },
    body: file,
  })).then(async r => {
    const data = await r.json().catch(/** @returns {null} */ () => null);
    if (!r.ok) throw new Error(apiError(data, r.status));
    const c = /** @type {ImportResponse} */ (data).imported || {};
    const list = importedList(c);
    sync().then(() => { wrappedRouter(); });
    return { message: list ? t('account.imported', { list }) : t('account.nothingImported') };
  });
}

// "1 place, 2 routes" from import counts, each with its own plural form;
// empty when nothing was imported.
/** @param {{ places?: number, areas?: number, gpx?: number }} c */
function importedList(c) {
  const parts = [];
  if (c.places) parts.push(t('account.importedPlaces', { count: c.places }));
  if (c.areas) parts.push(t('account.importedAreas', { count: c.areas }));
  if (c.gpx) parts.push(t('account.importedRoutes', { count: c.gpx }));
  return parts.join(', ');
}

/** @param {{ onChanged: () => void }} props */
function PasswordForm({ onChanged }) {
  const current = useRef(null);
  const next = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const submit = (/** @type {any} */ e) => {
    e.preventDefault();
    setBusy(true);
    api('POST', '/change-password', { current_password: current.current.value, new_password: next.current.value })
      .then(() => {
        current.current.value = '';
        next.current.value = '';
        setBusy(false);
        setDone(t('account.passwordChanged'));
        setError('');
        onChanged();
      })
      .catch(err => {
        setBusy(false);
        setError(err.message);
        setDone('');
      });
  };
  return html`<form id="settings-pw-form" class="settings-fields" onSubmit=${submit}>
    <${Field} id="s-current" label=${t('account.currentPassword')}>
      <input type="password" id="s-current" autocomplete="current-password" required ref=${current} />
    <//>
    <${Field} id="s-new" label=${t('account.newPassword')}>
      <input type="password" id="s-new" autocomplete="new-password" required ref=${next} />
    <//>
    <div class="settings-form-end">
      <button type="submit" class="ui-button ui-button-primary" id="s-submit" disabled=${busy}>${t('account.changePassword')}</button>
    </div>
    <${ErrorBox} id="s-error" msg=${error} />
    <div class="success-note" id="s-pw-success" hidden=${!done}>${done}</div>
  </form>`;
}

/** @param {{ env: SettingsEnv, onPasswordChanged: () => void }} props */
function AccountPanel({ env, onPasswordChanged }) {
  return html`
    ${env.sharing && html`<${PublicSharing} />`}
    <${Section} title=${t('account.password')}><${PasswordForm} onChanged=${onPasswordChanged} /><//>`;
}

/** @param {{ onCreated: (token: string) => void }} props */
function TokenForm({ onCreated }) {
  const form = useRef(null);
  const nameRef = useRef(null);
  const [scope, setScope] = useState('readonly');
  const [expiry, setExpiry] = useState('365');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    enhanceSelectsIn(form.current);
    nameRef.current.focus();
  }, []);
  const submit = (/** @type {any} */ e) => {
    e.preventDefault();
    /** @type {{ name: string, scope: string, expires_in_days?: number }} */
    const body = { name: nameRef.current.value.trim(), scope };
    if (expiry) body.expires_in_days = parseInt(expiry, 10);
    setBusy(true);
    setError('');
    api('POST', '/me/tokens', body).then((/** @type {NewToken} */ res) => onCreated(res.token)).catch(err => {
      setBusy(false);
      setError(err.message);
    });
  };
  return html`<form id="s-token-form" class="settings-fields" ref=${form} onSubmit=${submit}>
    <div class="ui-field-row">
      <${Field} id="s-token-name" label=${t('security.tokenName')}>
        <input type="text" id="s-token-name" maxlength="100" placeholder=${t('security.tokenNamePlaceholder')} required ref=${nameRef} />
      <//>
      <${Field} id="s-token-expiry" label=${t('security.expires')}>
        <${Select} id="s-token-expiry" options=${[['30', t('security.days30')], ['90', t('security.days90')], ['365', t('security.year1')], ['', t('security.never')]]} initial="365" onPick=${setExpiry} />
      <//>
    </div>
    <${Field} label=${t('security.scope')}>
      <${RadioPills} name="s-token-scope" label=${t('security.scope')} options=${[['readonly', t('security.scopeReadonly')], ['full', t('security.scopeFull')]]} initial="readonly" variant="radio-segmented" onPick=${setScope} />
    <//>
    <${ErrorBox} id="s-token-error" msg=${error} />
    <div class="settings-form-end">
      <button type="submit" class="ui-button ui-button-primary" id="s-token-create" disabled=${busy}>${t('security.createToken')}</button>
    </div>
  </form>`;
}

/** @param {{ sessionsVersion: number }} props */
function SecurityPanel({ sessionsVersion }) {
  const [tokensVersion, setTokensVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [token, setToken] = useState('');
  const valueRef = useRef(null);
  const opener = useRef(null);
  const open = () => { setToken(''); setAdding(true); };
  // The form had focus and goes away with it.
  const close = () => { setAdding(false); opener.current.focus(); };
  const created = (/** @type {string} */ secret) => {
    setToken(secret);
    setTokensVersion((/** @type {number} */ n) => n + 1);
    close();
  };
  return html`
    <${Sessions} version=${sessionsVersion} />
    <${Section} title=${t('security.apiTokens')}
      action=${html`<button type="button" class="ui-button" id="s-token-open" ref=${opener} aria-expanded=${String(adding)} onClick=${adding ? close : open}>${adding ? t('common.close') : t('security.newToken')}</button>`}>
      ${adding && html`<${TokenForm} onCreated=${created} />`}
      ${token && html`<div id="s-token-new" class="success-box settings-fields">
        <${Field} id="s-token-value" label=${t('security.tokenCreated')}>
          <div class="ui-control-row">
            <input type="text" id="s-token-value" readonly value=${token} ref=${valueRef} />
            <${CopyButton} id="s-token-copy" target=${valueRef} />
          </div>
        <//>
      </div>`}
      <${Tokens} version=${tokensVersion} />
    <//>`;
}

/** @param {{ version: number, onChanged: () => void }} props */
function ServerPanel({ version, onChanged }) {
  /**
   * @param {boolean} wanted
   * @param {(on: boolean) => void} set
   */
  const setRegistration = (wanted, set) => {
    api('POST', '/settings/registration', { mode: wanted ? 'open' : 'closed' })
      .then(() => refreshAuthState())
      .catch(err => { warn(t(wanted ? 'admin.openRegistrationFailed' : 'admin.closeRegistrationFailed', { message: err.message })); set(!wanted); });
  };
  /**
   * @param {boolean} wanted
   * @param {(on: boolean) => void} set
   */
  const setPublishing = (wanted, set) => {
    const apply = () => api('POST', '/admin/settings/publishing', { mode: wanted ? 'open' : 'closed' })
      .then(() => refreshAuthState())
      .then(onChanged)
      .catch(err => { warn(t(wanted ? 'admin.enablePublishingFailed' : 'admin.disablePublishingFailed', { message: err.message })); set(!wanted); });
    if (wanted) { apply(); return; }
    // Closing the gate also force-unpublishes anyone currently public.
    openConfirmModal({
      title: t('admin.disablePublishingTitle'),
      body: t('admin.disablePublishingBody'),
      confirmLabel: t('admin.disablePublishingTitle'),
      danger: true,
    }).then(ok => {
      if (!ok) { set(true); return; }
      api('POST', '/admin/unpublish-all').then(apply).catch(err => {
        warn(t('admin.disablePublishingFailed', { message: err.message }));
        set(true);
      });
    });
  };
  /**
   * @param {boolean} wanted
   * @param {(on: boolean) => void} set
   */
  const setBaseline = (wanted, set) => {
    api('POST', '/admin/settings/catalog-baseline', { mode: wanted ? 'open' : 'closed' })
      .then(() => { state.auth.catalog_baseline_open = wanted; /** @type {any} */ (state)._catalogCache = null; renderAdminCatalog(); reloadCatalogCache(); })
      .catch(err => { warn(t(wanted ? 'admin.includeShippedFailed' : 'admin.excludeShippedFailed', { message: err.message })); set(!wanted); });
  };
  return html`
    <${Section} title=${t('admin.instance')}><${AdminStats} version=${version} /><//>
    <${Section} title=${t('admin.access')}>
      <${Toggle} id="s-reg" label=${t('admin.allowRegistration')} initial=${state.auth.registration_open} onToggle=${setRegistration} />
      <${Toggle} id="s-publishing" label=${t('admin.allowPublishing')} initial=${state.auth.publishing_open} onToggle=${setPublishing} />
    <//>
    <${Section} title=${t('admin.catalog')}>
      <${Toggle} id="s-catalog-baseline" label=${t('admin.includeShipped')} initial=${state.auth.catalog_baseline_open} onToggle=${setBaseline} />
      <${AdminCatalog} />
    <//>`;
}
