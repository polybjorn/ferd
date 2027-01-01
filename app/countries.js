import { state } from './core.js';
import { t, language, compareNames } from './i18n.js';
import { featureVisible, placesEnabled } from './prefs.js';
import { _selectCoarsePointer } from './select.js';
import { useEffect, useState } from './view.js';

/** @typedef {import('./core.js').Place} Place */
/** `name` is the listed (stored) English name, `label` what the user reads. @typedef {{ code: string, name: string, label: string }} Country */
/** Normalised country names and aliases, each to its ISO code. @typedef {Object<string, string>} CountryNames */
/** @typedef {{ countries: Country[], names: CountryNames }} CountryPick */
/** @typedef {{ shapes: object, names: CountryNames }} CountryData */

// Visited countries: an opt-in fill under the areas for each country that
// holds a visited place or that the user marked by hand. The boundaries
// (Natural Earth, about 650 KB gzipped) are fetched only once the layer is
// on; the service worker then keeps them like any other /vendor/ file. The country comes from the
// place's own country field, never from where its pin falls.
const COUNTRY_DATA_URL = '/vendor/natural-earth/';
export const COUNTRY_MAX_ZOOM = 6;
export function countriesEnabled() { return placesEnabled() && featureVisible('countries'); }
// COUNTRY-MATCH-BEGIN
// Mirrors normalise_country_name in tools/ferd_api/places.py.
/** @param {string} name */
function normCountryName(name) {
  let s = String(name).normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase();
  s = s.replace(/&/g, ' and ').replace(/[.'\u2019]/g, '').replace(/,/g, ' ').split(/\s+/).filter(Boolean).join(' ');
  return s.startsWith('the ') ? s.slice(4) : s;
}
// Aliases rank below every name match, so the rows read as names first,
// yet "Norge" or "USA" still find their country.
/**
 * @param {string} query
 * @param {Country[]} countries
 * @param {CountryNames} names
 * @returns {Country[]}
 */
function countryMatches(query, countries, names) {
  const q = normCountryName(query);
  if (!q) return countries;
  /** @type {Map<string, number>} */
  const rank = new Map();
  /** @param {string} code @param {number} r */
  const note = (code, r) => { const had = rank.get(code); if (had === undefined || had > r) rank.set(code, r); };
  if (names[q]) note(names[q], 0);
  for (const c of countries) {
    const n = normCountryName(c.label || c.name);
    const own = normCountryName(c.name);
    if (n.startsWith(q) || own.startsWith(q)) note(c.code, 1);
    else if (n.includes(' ' + q) || own.includes(' ' + q)) note(c.code, 2);
    else if (n.includes(q) || own.includes(q)) note(c.code, 3);
  }
  for (const key in names) if (key.startsWith(q)) note(names[key], 4);
  return countries.filter(c => rank.has(c.code)).sort((a, b) => (rank.get(a.code) ?? 0) - (rank.get(b.code) ?? 0));
}
/**
 * @param {string} value
 * @param {Country[]} countries
 * @param {CountryNames} names
 * @returns {string | null}
 */
function canonicalCountry(value, countries, names) {
  const hit = findCountry(value, countries, names);
  return hit ? hit.name : null;
}
/**
 * @param {string} value
 * @param {Country[]} countries
 * @param {CountryNames} names
 * @returns {string | null}
 */
function countryCodeOf(value, countries, names) {
  const hit = findCountry(value, countries, names);
  return hit ? hit.code : null;
}
/**
 * @param {string} value
 * @param {Country[]} countries
 * @param {CountryNames} names
 * @returns {Country | undefined}
 */
function findCountry(value, countries, names) {
  const q = normCountryName(value);
  return countries.find(c => c.code === names[q] || normCountryName(c.name) === q || (!!c.label && normCountryName(c.label) === q));
}
// COUNTRY-MATCH-END
export { countryCodeOf };
/** @type {Intl.DisplayNames | null} */
let displayNames = null;
let displayNamesFor = '';
/** The country's name in the active language by ISO code, or `fallback`. @param {string} code @param {string} fallback */
export function countryLabel(code, fallback) {
  if (!code) return fallback;
  try {
    if (displayNamesFor !== language()) {
      displayNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([language()], { type: 'region', fallback: 'none' }) : null;
      displayNamesFor = language();
    }
    return (displayNames && displayNames.of(code.toUpperCase())) || fallback;
  } catch { return fallback; }
}
/** @type {CountryNames | null} */
let knownNames = null;
/**
 * A stored country as shown: translated by its code, or by a name the loaded
 * list knows, else as stored. The stored value itself never changes.
 * @param {string | undefined} name @param {string} [code]
 */
export function countryShown(name, code) {
  if (!name) return '';
  const c = code || (knownNames ? knownNames[normCountryName(name)] : '');
  return c ? countryLabel(c, name) : name;
}
/** Comparison of two stored countries by what the user reads. @param {string} a @param {string} b */
export function compareCountries(a, b) { return compareNames(countryShown(a), countryShown(b)); }
// A list can be on screen before any form has loaded the picker, and only the
// name map lets it translate a country stored without a code.
export function useCountryNames() {
  const [, setLoaded] = useState(!!knownNames);
  useEffect(() => {
    if (knownNames) return;
    fetchCountryFile('country-names.json').then(names => { knownNames = names; setLoaded(true); })
      .catch(err => console.warn('[ferd] country names:', err.message));
  }, []);
}
/** @param {string} f @returns {Promise<any>} */
function fetchCountryFile(f) {
  return fetch(COUNTRY_DATA_URL + f).then(r => {
    if (!r.ok) throw new Error(f + ': HTTP ' + r.status);
    return r.json();
  });
}
/** @returns {Promise<CountryPick>} */
export function loadCountryPick() {
  if (state._countryPickLang !== language()) { state._countryPick = null; }
  if (!state._countryPick) {
    state._countryPickLang = language();
    state._countryPick = Promise.all(['country-list.json', 'country-names.json'].map(fetchCountryFile))
      .then(([list, names]) => {
        knownNames = names;
        return {
          names,
          countries: Object.entries(list).map(([code, name]) => ({ code, name, label: countryLabel(code, name) }))
            .sort((a, b) => compareNames(a.label, b.label)),
        };
      });
    state._countryPick.catch(() => { state._countryPick = null; });
  }
  return state._countryPick;
}
// A field whose list cannot load stays plain text, since the server takes
// any country and a failed fetch must not block saving a place.
/** @param {string} id */
export function wireCountryPicker(id) {
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
  if (!input) return;
  loadCountryPick().then(pick => { if (input.isConnected) mountCountryPicker(input, pick); })
    .catch(err => console.warn('[ferd] country list:', err.message));
}
/**
 * @param {HTMLInputElement} input
 * @param {CountryPick} pick
 */
function mountCountryPicker(input, { countries, names }) {
  // An older place can hold a name off the list; it stays until replaced.
  let accepted = input.value.trim();
  // The field shows the name in the active language; the form is handed the listed one.
  const shownOf = (/** @type {string} */ v) => { const c = countries.find(x => x.name === v); return c ? c.label : v; };
  const storedOf = (/** @type {string} */ v) => { const c = countries.find(x => x.label === v); return c ? c.name : v; };
  if (input.value) input.value = shownOf(input.value);
  /** @type {Country[]} */
  let rows = [];
  let active = -1;
  const list = document.createElement('div');
  list.id = input.id + '-list';
  list.className = 'select-popover country-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  input.after(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  /** @param {number} i */
  const setActive = i => {
    const els = list.querySelectorAll('[role="option"]');
    if (els[active]) els[active].classList.remove('active');
    active = i;
    if (els[i]) {
      els[i].classList.add('active');
      els[i].scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', els[i].id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };
  /** @param {Country} c @param {number} i @param {string} typed */
  const optionEl = (c, i, typed) => {
    const el = document.createElement('div');
    el.id = list.id + '-' + c.code;
    el.className = 'select-option';
    el.setAttribute('role', 'option');
    el.dataset.index = String(i);
    const at = typed ? c.label.toLowerCase().indexOf(typed) : -1;
    if (at < 0) {
      el.textContent = c.label;
    } else {
      const strong = document.createElement('strong');
      strong.textContent = c.label.slice(at, at + typed.length);
      el.append(c.label.slice(0, at), strong, c.label.slice(at + typed.length));
    }
    return el;
  };
  /** @param {boolean} browse */
  const render = browse => {
    const typed = input.value.trim().toLowerCase();
    rows = browse ? countries : countryMatches(input.value, countries, names);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    if (rows.length) {
      list.replaceChildren(...rows.map((c, i) => optionEl(c, i, rows === countries ? '' : typed)));
    } else {
      const none = document.createElement('div');
      none.className = 'select-option disabled';
      none.textContent = t('countries.noMatch');
      list.replaceChildren(none);
    }
  };
  /** @param {boolean} browse */
  const open = browse => {
    const opening = list.hidden;
    render(browse);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (!_selectCoarsePointer) list.scrollIntoView({ block: 'nearest' });
    else if (opening) lift();
  };
  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  /** @param {string} name */
  const accept = name => {
    const changed = input.value !== name;
    accepted = name;
    // The form reads the listed name from this event, then renders it back as the label.
    input.value = name;
    if (changed) input.dispatchEvent(new Event('input', { bubbles: true }));
    input.value = shownOf(name);
  };
  // Text that names no country reverts, so a form never holds an unlisted
  // name the user typed, and saving needs no extra check.
  const commit = () => {
    const typed = input.value.trim();
    if (storedOf(typed) === accepted) { input.value = shownOf(accepted); return; }
    accept(typed ? canonicalCountry(typed, countries, names) ?? accepted : '');
  };
  // scrollIntoView would pan the whole page, map included, since a modal
  // is fixed to the viewport. Only the modal's own scroll moves here.
  const lift = () => {
    const modal = input.closest('.ui-dialog-body');
    if (!modal) return;
    modal.scrollTop += input.getBoundingClientRect().top - modal.getBoundingClientRect().top - 40;
  };
  input.addEventListener('focus', () => { if (_selectCoarsePointer) lift(); });
  // The browser's own focus pans the page to reveal a field the keyboard
  // will cover. Lifting the field first leaves it nothing to reveal.
  let touchY = 0;
  input.addEventListener('touchstart', e => { touchY = e.touches[0].clientY; }, { passive: true });
  input.addEventListener('touchend', e => {
    if (document.activeElement === input || Math.abs(e.changedTouches[0].clientY - touchY) > 10) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
  });
  input.addEventListener('input', e => {
    if (!e.isTrusted) return;
    if (input.value.trim()) open(false);
    else close();
  });
  input.addEventListener('blur', () => { commit(); close(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // A saved name would filter the list down to itself; show every choice.
      if (list.hidden) open(storedOf(input.value.trim()) === accepted);
      if (rows.length) setActive((active + (e.key === 'ArrowDown' ? 1 : rows.length - 1 + (active < 0 ? 1 : 0))) % rows.length);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter') {
      // While the list is open Enter answers the list, not the form.
      if (!list.hidden) e.preventDefault();
      if (!list.hidden && rows[active]) accept(rows[active].name);
      else commit();
      close();
    }
  });
  // Keeps focus in the input, so a tap on a row is not a blur first.
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const el = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[role="option"]'));
    if (!el) return;
    accept(rows[Number(el.dataset.index)].name);
    close();
  });
  if (document.activeElement === input && input.value.trim()) open(false);
}
/** @returns {Promise<CountryData>} */
export function loadCountryData() {
  if (!state._countryData) {
    state._countryData = Promise.all(['countries.geo.json', 'country-names.json'].map(fetchCountryFile))
      .then(([shapes, names]) => ({ shapes, names }));
    state._countryData.catch(() => { state._countryData = null; });
  }
  return state._countryData;
}
// COUNTRY-CODES-BEGIN
// The server stores country_code; the name lookup covers local mode and
// edits still queued offline, which have not been through the server.
/**
 * @param {Place} p
 * @param {CountryNames} names
 * @returns {string | null}
 */
export function placeCountryCode(p, names) {
  return p.country_code || (p.country ? names[normCountryName(p.country)] : null) || null;
}
// The countries to fill: those of visited places plus the ones marked by hand.
/**
 * @param {Place[]} places
 * @param {Iterable<string>} marked
 * @param {CountryNames} names
 * @returns {Set<string>}
 */
export function filledCountryCodes(places, marked, names) {
  const codes = new Set(marked);
  for (const p of places) {
    if (!p.visited) continue;
    const code = placeCountryCode(p, names);
    if (code) codes.add(code);
  }
  return codes;
}
// COUNTRY-CODES-END
