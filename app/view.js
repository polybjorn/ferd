import { cloneElement, createContext, h, render, Fragment } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { openModal, phoneQuery } from './modal.js';
import { t } from './i18n.js';
import { isDefaultHidden, setDefaultHidden } from './prefs.js';

// The view layer: Preact components written as htm templates, so there is no
// build step. index.html maps the bare names to vendor/.
export { Fragment, useEffect, useLayoutEffect, useRef, useState };
export const html = htm.bind(h);

// Preact owns every child of the dialog, so a view renders its own head and
// .ui-dialog-body, and a sheet would render its own handle. Unmounting on
// close runs the effects' cleanups.
// onClose replaces the default close, as it does for openModal.
/**
 * @param {any} view
 * @param {import('./modal.js').ModalOptions} [opts]
 * @param {(() => void) | null} [onClose]
 */
export function openViewModal(view, opts, onClose) {
  return openModal((/** @type {HTMLDialogElement} */ dialog) => {
    dialog.replaceChildren();
    render(view, dialog);
    dialog.addEventListener('close', () => render(null, dialog));
  }, onClose, opts);
}

// Replaces everything in `el` with a view: what was there goes, Preact's or not, with the listeners on it. For markup that
// imperative code redraws whole and flips in place between redraws.
/** @param {any} view @param {Element} el */
export function renderFresh(view, el) {
  render(null, el);
  el.replaceChildren();
  render(view, el);
}

// A page is one Preact tree under #app. The router unmounts it before any
// page writes #app, so effects clean up and a page that replaces #app never
// sits on top of a live tree.
//
// A list page is kept instead: leaving it moves its tree into a detached
// host, and the next visit puts the host back and renders over what it drew,
// so the page returns where it was scrolled, with its images and route
// outlines in place and no entrance replayed. Detached rather than hidden,
// because the pages share element ids.
let pageMounted = false;
/** @type {Map<string, { host: HTMLElement, scroll: number }>} */
const kept = new Map();
/** @type {{ host: HTMLElement, scroll: number } | null} */
let shown = null;
let visits = 0;
// Counts mounts, so an effect a kept page must redo on each visit (its Add in
// the nav, which the router clears) can depend on it. Handed down as context
// rather than read from the counter: a kept page re-renders in its detached
// host when its signals change, and a counter read then would take the newer
// visit of whatever page is showing and redo the effect over that page.
const Visit = createContext(0);
export function usePageVisit() { return useContext(Visit); }

function leaveKept() {
  if (!shown) return;
  if (shown.host.parentElement) shown.scroll = shown.host.parentElement.scrollTop;
  shown.host.remove();
  shown = null;
}

/** @param {any} view @param {string} [keep] the name a list page is kept under */
export function mountPage(view, keep) {
  const app = document.getElementById('app');
  if (!app) return;
  visits++;
  if (!keep) {
    leaveKept();
    if (!pageMounted) app.replaceChildren();
    render(h(Visit.Provider, { value: visits }, view), app);
    pageMounted = true;
    return;
  }
  if (pageMounted) { render(null, app); pageMounted = false; }
  let page = kept.get(keep);
  if (!page) {
    page = { host: document.createElement('div'), scroll: 0 };
    page.host.className = 'page-host';
    kept.set(keep, page);
  } else if (page !== shown) {
    page.host.dataset.returned = '';
  }
  const back = page !== shown;
  // A wide window shows a list in the column over the map.
  const target = document.getElementById('list-column-body') || app;
  if (back) { leaveKept(); target.replaceChildren(page.host); }
  // The signals integration skips a component whose props did not change, and
  // a visit must render: a setting may have changed while the page was away.
  render(h(Visit.Provider, { value: visits }, cloneElement(view, { visit: visits })), page.host);
  shown = page;
  if (back) {
    target.scrollTop = page.scroll;
    // bar-motion reads a scroll it did not see coming as the user's, and
    // would take a jump back down the list for a scroll down.
    target.dispatchEvent(new Event('scrollrestore'));
  }
}
// A view mounted inside imperative page markup (the route detail's meta
// panel). unmountPage tears these down with the page, because the router
// replaces #app's markup next and would otherwise strand their effects.
const extraRoots = new Set();
/** @param {any} view @param {Element} el */
export function mountExtra(view, el) {
  extraRoots.add(el);
  render(view, el);
}
export function unmountPage() {
  extraRoots.forEach(el => render(null, el));
  extraRoots.clear();
  const app = document.getElementById('app');
  leaveKept();
  if (!pageMounted) return;
  pageMounted = false;
  if (app) render(null, app);
}

// The whole-page error state, in place of a page that could not load.
/** @param {{msg: string}} props */
export function AppError({ msg }) {
  return html`<div class="app-state"><p class="ui-hint ui-hint-error app-error" role="alert">${msg}</p></div>`;
}

// openModal wires .ui-dialog-close to its own close handling.
/** @param {{title?: string, lead?: any}} props */
export function DialogHead({ title, lead }) {
  return html`<div class="ui-dialog-head">
    ${lead || html`<h2 class="ui-dialog-title">${title}</h2>`}
    <button type="button" class="ui-button ui-button-quiet ui-dialog-close" aria-label=${t('common.close')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
  </div>`;
}

/** @param {{id?: string, label: any, required?: boolean, children?: any}} props */
export function Field({ id, label, required, children }) {
  const cls = 'ui-field-label' + (required ? ' ui-required' : '');
  return html`<div class="ui-field">
    ${id ? html`<label class=${cls} for=${id}>${label}</label>` : html`<span class=${cls}>${label}</span>`}
    ${children}
  </div>`;
}

/** @param {{id?: string, msg?: string}} props */
export function ErrorBox({ id, msg }) {
  /** @type {{current: HTMLDivElement | null}} */
  const ref = useRef(null);
  useEffect(() => {
    if (msg) /** @type {HTMLDivElement} */ (ref.current).scrollIntoView({ block: 'nearest' });
  }, [msg]);
  return html`<div class=${'form-error' + (msg ? ' visible' : '')} id=${id} ref=${ref}><p class="ui-hint ui-hint-error">${msg || ''}</p></div>`;
}

// Preact checks `checked` against the live element on every render, so a
// control whose state lived only in the DOM would snap back whenever a parent
// re-renders. Each control keeps its own state for that reason. onToggle gets
// the setter, so a failed save can put the switch back.
// `check` draws a tick box before the label, for a list of what to include.
/** @param {{id?: string, field?: string, label: any, initial?: boolean, title?: string, check?: boolean, onToggle?: Function}} props */
export function Toggle({ id, field, label, initial, title, check, onToggle }) {
  const [on, setOn] = useState(!!initial);
  const change = (/** @type {Event & {currentTarget: HTMLInputElement}} */ e) => {
    const v = e.currentTarget.checked;
    setOn(v);
    if (onToggle) onToggle(v, setOn);
  };
  if (check) {
    return html`<label class="check-row" title=${title}>
      <input type="checkbox" class="ui-check" id=${id} data-field=${field} checked=${on} onChange=${change} />
      <span>${label}</span>
    </label>`;
  }
  return html`<label class="ui-toggle-row" title=${title}>
    <span class="ui-toggle-text">${label}</span>
    <input type="checkbox" id=${id} data-field=${field} checked=${on} onChange=${change} />
  </label>`;
}

/** @param {{name: string, options: [string, any][], initial?: string, variant?: string, label?: string, onPick?: (value: string) => void}} props */
export function RadioPills({ name, options, initial, variant, label, onPick }) {
  const [value, setValue] = useState(initial);
  const pick = (/** @type {Event & {currentTarget: HTMLInputElement}} */ e) => {
    setValue(e.currentTarget.value);
    if (onPick) onPick(e.currentTarget.value);
  };
  return html`<div class=${'ui-choice-list ' + (variant === 'radio-segmented' ? 'ui-choice-segmented' : 'ui-choice-pills')} role="radiogroup" aria-label=${label}>
    ${options.map((/** @type {[string, any]} */ [v, l]) => html`<label class="ui-choice" key=${v}><input type="radio" name=${name} value=${v} checked=${value === v} onChange=${pick} />${l}</label>`)}
  </div>`;
}

/**
 * @template T
 * @typedef {{ status: 'loading' } | { status: 'ok', data: T } | { status: 'error' }} FetchResult
 */

// Data a component loads from the API. A reload keeps the last data on
// screen until the new answer arrives.
/**
 * @template T
 * @param {() => Promise<T>} load
 * @param {unknown[]} deps
 * @returns {FetchResult<T>}
 */
export function useFetch(load, deps) {
  /** @type {[FetchResult<T>, (next: FetchResult<T>) => void]} */
  const [res, setRes] = useState({ status: 'loading' });
  useEffect(() => {
    let live = true;
    load().then(
      (/** @type {T} */ data) => { if (live) setRes({ status: 'ok', data }); },
      () => { if (live) setRes({ status: 'error' }); });
    return () => { live = false; };
  }, deps);
  return res;
}

// Whether the phone layout applies, kept current as the width crosses 600px.
export function usePhone() {
  const [phone, setPhone] = useState(phoneQuery.matches);
  useEffect(() => {
    const update = () => setPhone(phoneQuery.matches);
    phoneQuery.addEventListener('change', update);
    return () => phoneQuery.removeEventListener('change', update);
  }, []);
  return phone;
}

// Copies the value of the input `target` points at. The fallback covers a
// browser without clipboard access, such as an insecure origin.
/** @param {{target: {current: HTMLInputElement | null}} & Record<string, unknown>} props */
export function CopyButton({ target, ...rest }) {
  const [copied, setCopied] = useState(false);
  /** @type {{current: ReturnType<typeof setTimeout> | null}} */
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(/** @type {number | undefined} */ (timer.current)), []);
  const copy = () => {
    const input = target.current;
    if (!input) return;
    const done = () => {
      setCopied(true);
      clearTimeout(/** @type {number | undefined} */ (timer.current));
      timer.current = setTimeout(() => setCopied(false), 1500);
    };
    navigator.clipboard.writeText(input.value).then(done).catch(() => {
      input.select();
      document.execCommand('copy');
      done();
    });
  };
  return html`<button type="button" class="ui-button ui-button-primary" ...${rest} onClick=${copy}>${copied ? t('common.copied') : t('common.copy')}</button>`;
}

export const STAR_PATH = 'm12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z';
/** A rating out of five, the missing stars faded. @param {{ rating: number }} props */
export function Stars({ rating }) {
  return html`<svg class="stars" viewBox="0 0 120 24" role="img" fill="currentColor"><title>${t('lists.stars', { count: rating })}</title>${[0, 1, 2, 3, 4].map(i =>
    html`<path key=${i} class=${i < rating ? '' : 'star-off'} transform=${'translate(' + i * 24 + ')'} d=${STAR_PATH} />`)}</svg>`;
}

const EYE_SHOWN = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_HIDDEN = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c7 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

// The span keeps the SVG from being a direct flex child of the button, where
// it collapses to no width.
/** @param {{hidden?: boolean}} props */
export function EyeIcon({ hidden }) {
  return html`<span class="eye-wrap">${hidden ? EYE_HIDDEN : EYE_SHOWN}</span>`;
}

// The eye on a category or region row: whether it starts hidden on the map.
// It saves on its own, apart from the dialog's Save, and updates the
// session's set so the next map navigation follows it. `attrs` carries the
// row's data attribute.
/** @param {{prefKey: string, id: string, hiddenSet: Set<string>, className: string, attrs?: Record<string, unknown>}} props */
export function HideToggle({ prefKey, id, hiddenSet, className, attrs }) {
  const [hidden, setHidden] = useState(() => isDefaultHidden(prefKey, id));
  const toggle = () => {
    const now = !hidden;
    setDefaultHidden(prefKey, id, now);
    if (now) hiddenSet.add(id); else hiddenSet.delete(id);
    setHidden(now);
  };
  return html`<button type="button" ...${attrs} class=${className + ' ui-button ui-button-icon btn-x' + (hidden ? ' is-hidden' : '')} aria-label=${t('common.defaultVisibility')}
    title=${hidden ? t('common.hiddenByDefault') : t('common.shownByDefault')} onClick=${toggle}><${EyeIcon} hidden=${hidden} /></button>`;
}

// The small tag at the end of an editable row: "edited", or a note on its
// state such as "unused". Empty text hides it through [hidden].
/** @param {{text?: string, dirty?: boolean, inInput?: boolean}} props */
export function RowTag({ text, dirty, inInput }) {
  return html`<span class=${'ui-badge tag-end' + (inInput ? ' tag-inside' : '') + (dirty ? ' tag-dirty' : '')} hidden=${!text}>${text}</span>`;
}
