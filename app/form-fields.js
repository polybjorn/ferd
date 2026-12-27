import { html, STAR_PATH, Toggle, useEffect, useRef, useState } from './view.js';
import { t } from './i18n.js';
import { getShowField } from './prefs.js';
import { wireCountryPicker, countryShown } from './countries.js';
import { sortedCategorySlugs } from './core.js';
import { areas, places } from './store.js';

// The pieces the place, area and route forms share. Each control keeps its
// value in the form's state and reports changes up, so a payload is built
// from that state and never read back out of the DOM.

export const NEW_CHOICE = '__new__';

// The longest category and note the server takes on a place or an area. It
// refuses the whole item over one field, so a form must not let more through.
export const CATEGORY_MAX = 64;
export const NOTE_MAX = 2000;

// FORM-FIELDS-BEGIN
/** @typedef {{ sel: string, text: string }} Choice */

/**
 * The state of a select-or-new control: a current value that is not in the
 * list opens "+ Add new" with the value in its text input.
 * @param {string | null | undefined} current
 * @param {string[]} options
 * @returns {Choice}
 */
export function choiceFrom(current, options) {
  if (current == null || current === '') return { sel: '', text: '' };
  if (options.includes(current)) return { sel: current, text: '' };
  return { sel: '__new__', text: current };
}

/** @param {Choice} choice */
export function choiceValue(choice) {
  return choice.sel === '__new__' ? choice.text.trim() : choice.sel;
}

/** @param {string} text One URL per line. */
export function sourcesFromText(text) {
  const raw = text.trim();
  return raw ? raw.split('\n').map(s => s.trim()).filter(Boolean) : [];
}

// Five decimals is about a metre; anything beyond is float noise that would
// pollute the stored JSON, and the marker is a 30 px dot anyway.
/** @param {number} n */
export function roundCoord(n) {
  return Math.round(n * 1e5) / 1e5;
}
// FORM-FIELDS-END

/** @param {Event} e */
const valueOf = e => /** @type {HTMLInputElement} */ (e.currentTarget).value;

/**
 * Clickable 1-5 stars; a second click on the chosen star clears it. Filled
 * and outlined stars differ in shape, so the state reads without colour.
 * Only a mouse previews: a touch leaves no hover to end it.
 * @param {{ name: string, value: number, onChange: (n: number) => void }} props
 */
export function StarRating({ name, value, onChange }) {
  const [hover, setHover] = useState(0);
  return html`<div class="star-rating" role="group" aria-label=${t('form.rating')} data-name=${name} data-value=${value ? String(value) : ''}>
    ${[1, 2, 3, 4, 5].map(i => html`<button type="button" key=${i}
      class=${'star' + (!hover && i <= value ? ' filled' : '') + (hover && i <= hover ? ' preview' : '')}
      data-v=${i} aria-label=${t('lists.stars', { count: i })} aria-pressed=${i === value ? 'true' : 'false'}
      onPointerEnter=${(/** @type {PointerEvent} */ e) => { if (e.pointerType === 'mouse') setHover(i); }} onPointerLeave=${() => setHover(0)}
      onClick=${() => onChange(value === i ? 0 : i)}><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d=${STAR_PATH} /></svg></button>`)}
    <button type="button" class="star-clear" onClick=${() => onChange(0)}>${t('form.clear')}</button>
  </div>`;
}

/**
 * A select with a "+ Add new" entry that reveals a text input. By default the
 * empty option is hidden from the list, so a blank select means no choice;
 * `emptyLabel` shows it as a pickable entry instead.
 * @param {{ id: string, options: string[], labelOf?: (v: string) => string, value: Choice,
 *   onChange: (c: Choice) => void, newPlaceholder: string, emptyLabel?: string,
 *   addLabel?: string, focusNew?: boolean, maxLength?: number }} props
 */
export function SelectOrNew({ id, options, labelOf, value, onChange, newPlaceholder, emptyLabel, addLabel, focusNew, maxLength }) {
  const adding = value.sel === NEW_CHOICE;
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => {
    if (adding && focusNew && input.current) input.current.focus();
  }, [adding]);
  return html`<div class="select-or-new" data-id=${id}>
    <select id=${id} value=${value.sel} onChange=${(/** @type {Event} */ e) => onChange({ sel: valueOf(e), text: value.text })}>
      <option value="" hidden=${emptyLabel == null}>${emptyLabel || ''}</option>
      ${options.map(o => html`<option key=${o} value=${o}>${labelOf ? labelOf(o) : o}</option>`)}
      <option value=${NEW_CHOICE}>${addLabel || t('form.addNew')}</option>
    </select>
    <input type="text" class="new-input" id=${id + '-new'} ref=${input} placeholder=${newPlaceholder} value=${value.text}
      maxlength=${maxLength} hidden=${!adding} required=${adding} onInput=${(/** @type {Event} */ e) => onChange({ sel: value.sel, text: valueOf(e) })} />
  </div>`;
}

/**
 * The expanding block under a toggle.
 * @param {{ id?: string, open: boolean, children?: any }} props
 */
export function Collapsible({ id, open, children }) {
  return html`<div class=${'ui-collapse' + (open ? ' open' : '')} id=${id}>
    <div class="ui-collapse-body"><div class="collapse-inner">${children}</div></div>
  </div>`;
}

/**
 * A toggle for "visited" or "completed" with the date and rating that go
 * with it. The extras follow Settings > Optional fields.
 * @param {{ ids: { toggle: string, extras: string, date: string, rating: string }, label: string,
 *   dateLabel: string, on: boolean, onToggle: (on: boolean) => void, date: string,
 *   onDate: (s: string) => void, rating: number, onRating: (n: number) => void }} props
 */
export function DoneFields({ ids, label, dateLabel, on, onToggle, date, onDate, rating, onRating }) {
  const showDate = getShowField('date');
  const showRating = getShowField('rating');
  return html`<div>
    <${Toggle} id=${ids.toggle} label=${label} initial=${on} onToggle=${onToggle} />
    ${(showDate || showRating) && html`<${Collapsible} id=${ids.extras} open=${on}>
      <div class="form-pair">
        ${showDate && html`<div class="ui-field">
          <label class="ui-field-label" for=${ids.date}>${dateLabel}</label>
          <input type="date" id=${ids.date} value=${date} onInput=${(/** @type {Event} */ e) => onDate(valueOf(e))} />
        </div>`}
        ${showRating && html`<div class="ui-field">
          <span class="ui-field-label">${t('form.rating')}</span>
          <${StarRating} name=${ids.rating} value=${rating} onChange=${onRating} />
        </div>`}
      </div>
    <//>`}
  </div>`;
}

// The picker adds its list beside the input, so the input is the wrapper's
// only child and Preact never reorders around the list.
// `label` names an input that no <label> wraps or points at.
/** @param {{ id: string, value: string, onInput: (s: string) => void, label?: string }} props */
export function CountryInput({ id, value, onInput, label }) {
  useEffect(() => { wireCountryPicker(id); }, []);
  return html`<div><input type="text" id=${id} aria-label=${label} value=${countryShown(value)} onInput=${(/** @type {Event} */ e) => onInput(valueOf(e))} /></div>`;
}

/**
 * A file input behind a button.
 * @param {{ id: string, accept: string, required?: boolean, file: File | null,
 *   onFile: (f: File | null) => void }} props
 */
export function FilePick({ id, accept, required, file, onFile }) {
  const ref = useRef(/** @type {HTMLInputElement | null} */ (null));
  return html`<div class="ui-control-row">
    <input type="file" id=${id} ref=${ref} tabindex="-1" accept=${accept} class="file-input-hidden" required=${required}
      onChange=${(/** @type {Event} */ e) => { const files = /** @type {HTMLInputElement} */ (e.currentTarget).files; onFile(files && files[0] || null); }} />
    <button type="button" class="ui-button" id=${id + '-pick'} onClick=${() => ref.current && ref.current.click()}>${file ? t('form.changeFile') : t('form.chooseFile')}</button>
    <span class=${'ui-control-text' + (file ? ' has-file' : '')} id=${id + '-name'}>${file ? file.name : t('form.noFile')}</span>
  </div>`;
}

/** The difficulty choices of a route, in the order the form lists them. */
export function difficultyOptions() {
  return [
    ['', t('form.diffNone')], ['easy', t('form.diffEasy')], ['moderate', t('form.diffModerate')],
    ['hard', t('form.diffHard')], ['expert', t('form.diffExpert')],
  ];
}

// The categories places and areas use. "No category" is the blank option of
// the control, so the uncategorized bucket is not listed.
export function categorySlugs() {
  const used = new Set(places.value.concat(areas.value).map((/** @type {{category?: string}} */ p) => p.category));
  return sortedCategorySlugs([...used].filter(Boolean));
}
