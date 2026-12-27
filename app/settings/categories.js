import { COLORS, categoryFallbackLabel, plainLetters, state } from '../core.js';
import { dataLayer } from '../store.js';
import { t, tx, compareNames } from '../i18n.js';
import { refreshPlacesPresentation } from '../map/index.js';
import { openConfirmModal } from '../select.js';
import { closeTopModal } from '../modal.js';
import {
  DialogHead, ErrorBox, HideToggle, RowTag, html, openViewModal, useRef, useState,
} from '../view.js';

// The server refuses a longer label (tools/ferd_api/labels.py).
const LABEL_MAX = 80;

// Places and areas share the categories.
const categorized = () => /** @type {{ category?: string }[]} */ ([...(state.places || []), ...(state.areas || [])]);

/**
 * One editable line of the dialog. `original*` hold the values the dialog
 * opened with, which is how a row knows it is edited.
 * @typedef {object} CategoryRowData
 * @property {string} slug
 * @property {string} display
 * @property {string} original
 * @property {number} color index into COLORS
 * @property {number} originalColor
 * @property {number} originalOrder
 * @property {number} count
 */

/** @param {string | null | undefined} s */
function slugifyCategory(s) {
  return plainLetters(s || '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/**
 * @param {CategoryRowData} r
 * @param {number} i
 */
const rowDirty = (r, i) => r.display !== r.original || r.color !== r.originalColor || r.originalOrder !== i;

/**
 * @param {{
 *   r: CategoryRowData, index: number, open: boolean,
 *   onToggleSwatches: () => void, onColor: (ci: number) => void,
 *   onDisplay: (v: string) => void, onRemove: () => void,
 *   onDragStart: (e: PointerEvent, index: number) => void,
 * }} props
 */
function CategoryRow({ r, index, open, onToggleSwatches, onColor, onDisplay, onRemove, onDragStart }) {
  const labelDirty = r.display !== r.original;
  const dirty = rowDirty(r, index);
  const tag = dirty ? t('common.edited') : r.count === 0 ? t('categories.unused') : '';
  return html`<div class="cat-row" data-i=${index} style="margin-top:var(--ui-space-2)">
    <div style="display:flex;gap:var(--ui-space-2);align-items:center">
      <button type="button" class="ui-button ui-button-icon cat-drag btn-x" data-i=${index} aria-label=${t('categories.drag')} title=${t('categories.drag')}
        style="flex:0 0 auto;cursor:grab;touch-action:none" onPointerDown=${(/** @type {PointerEvent} */ e) => onDragStart(e, index)}><span class="grip-wrap"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="5" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="15" cy="19" r="1.6"/></svg></span></button>
      <button type="button" class=${'cat-color-dot' + (open ? ' open' : '')} data-i=${index} title=${t('categories.changeColor')}
        style=${'background:' + COLORS[r.color % COLORS.length]} onClick=${onToggleSwatches}></button>
      <span class="cat-input-wrap" style="position:relative;flex:1;min-width:0;display:block">
        <input type="text" data-i=${index} class=${'cat-display' + (labelDirty ? ' dirty' : '')} value=${r.display} maxlength=${LABEL_MAX}
          placeholder=${t('categories.labelPlaceholder')} title=${t('categories.slugTitle', { slug: r.slug })} style="width:100%"
          onInput=${(/** @type {Event} */ e) => onDisplay(/** @type {HTMLInputElement} */ (e.currentTarget).value)} />
        <${RowTag} text=${tag} dirty=${dirty} inInput />
      </span>
      <${HideToggle} prefKey="default-hidden-categories" id=${r.slug} hiddenSet=${state.hiddenCategories} className="cat-hide" attrs=${{ 'data-slug': r.slug }} />
      <button type="button" data-i=${index} class="ui-button ui-button-icon cat-remove btn-x x-icon" aria-label=${t('common.remove')} title=${t('common.remove')}
        style="flex:0 0 auto" onClick=${onRemove}></button>
    </div>
    <div class=${'cat-swatches' + (open ? ' open' : '')}>
      ${COLORS.map((c, ci) => html`<button type="button" key=${ci} class=${'cat-swatch' + (ci === r.color ? ' active' : '')} data-i=${index} data-ci=${ci}
        style=${'background:' + c} title=${t('categories.color', { n: ci + 1 })} onClick=${() => onColor(ci)}></button>`)}
    </div>
  </div>`;
}

// Drags a row by DOM transforms while the pointer is down, and hands the
// final position to `commit`. Preact never sees the live moves, so the rows
// go back to their rendered order and lose the drag styles first; the state
// change then reorders them.
/**
 * @param {PointerEvent} ev
 * @param {number} startIdx
 * @param {HTMLElement} container
 * @param {() => void} onStart
 * @param {(from: number, to: number) => void} commit
 */
function dragRow(ev, startIdx, container, onStart, commit) {
  ev.preventDefault();
  const rowEls = /** @type {HTMLElement[]} */ (Array.from(container.querySelectorAll('.cat-row')));
  const rowEl = rowEls[startIdx];
  if (!rowEl) return;
  const rendered = rowEls.slice();
  const handle = /** @type {HTMLElement} */ (ev.currentTarget);
  const offsetY = ev.clientY - rowEl.getBoundingClientRect().top;
  let curIdx = startIdx;
  onStart();
  rowEl.classList.add('dragging');
  rowEl.style.position = 'relative';
  rowEl.style.zIndex = '5';
  rowEl.style.pointerEvents = 'none';
  rowEl.style.opacity = '0.85';
  handle.style.cursor = 'grabbing';
  document.body.style.cursor = 'grabbing';
  /** @param {PointerEvent} e */
  function onMove(e) {
    // Compare the cursor against the adjacent neighbour's centre.
    let newIdx = curIdx;
    if (curIdx > 0) {
      const prev = rowEls[curIdx - 1].getBoundingClientRect();
      if (e.clientY < prev.top + prev.height / 2) newIdx = curIdx - 1;
    }
    if (newIdx === curIdx && curIdx < rowEls.length - 1) {
      const next = rowEls[curIdx + 1].getBoundingClientRect();
      if (e.clientY > next.top + next.height / 2) newIdx = curIdx + 1;
    }
    if (newIdx !== curIdx) {
      // FLIP: record the displaced rows' tops, swap, then animate from the
      // old position.
      const lo = Math.min(curIdx, newIdx);
      const hi = Math.max(curIdx, newIdx);
      /** @type {{ el: HTMLElement, oldTop: number }[]} */
      const affected = [];
      for (let k = lo; k <= hi; k++) {
        if (k === curIdx) continue;
        affected.push({ el: rowEls[k], oldTop: rowEls[k].getBoundingClientRect().top });
      }
      const ref = newIdx > curIdx ? rowEls[newIdx].nextSibling : rowEls[newIdx];
      container.insertBefore(rowEl, ref);
      rowEls.splice(curIdx, 1);
      rowEls.splice(newIdx, 0, rowEl);
      curIdx = newIdx;
      for (const a of affected) {
        const dy = a.oldTop - a.el.getBoundingClientRect().top;
        if (!dy) continue;
        a.el.style.transition = 'none';
        a.el.style.transform = 'translateY(' + dy + 'px)';
        requestAnimationFrame(() => {
          a.el.style.transition = '';
          a.el.style.transform = '';
        });
      }
    }
    // After any reorder, so the row never paints in its new slot without the
    // lift transform.
    rowEl.style.transform = '';
    const natural = rowEl.getBoundingClientRect();
    rowEl.style.transform = 'translateY(' + (e.clientY - offsetY - natural.top) + 'px)';
  }
  function onUp() {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    document.body.style.cursor = '';
    handle.style.cursor = '';
    rendered.forEach(el => container.appendChild(el));
    for (const p of /** @type {const} */ (['position', 'zIndex', 'pointerEvents', 'opacity', 'transform'])) rowEl.style[p] = '';
    rowEl.classList.remove('dragging');
    commit(startIdx, curIdx);
  }
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}

/** @param {{ initial: CategoryRowData[], inUse: Set<string> }} props */
function CategoriesView({ initial, inUse }) {
  /** @type {[CategoryRowData[], (next: CategoryRowData[] | ((list: CategoryRowData[]) => CategoryRowData[])) => void]} */
  const [rows, setRows] = useState(initial);
  const [initialKeys] = useState(() => new Set(initial.map(r => r.slug)));
  // In-use slugs the user removed, bulk-cleared on Save.
  /** @type {[string[], (next: string[] | ((list: string[]) => string[])) => void]} */
  const [cleared, setCleared] = useState([]);
  /** @type {[string | null, (next: string | null) => void]} */
  const [openSwatch, setOpenSwatch] = useState(null);
  const [newText, setNewText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(/** @type {HTMLElement | null} */ (null));
  const newSlug = slugifyCategory(newText);
  const changed = cleared.length > 0 || rows.length !== initialKeys.size ||
    rows.some((r, i) => !initialKeys.has(r.slug) || rowDirty(r, i));
  const lost = cleared.length ? categorized().filter(p => cleared.includes(/** @type {string} */ (p.category))).length : 0;
  /** @type {(slug: string, fields: Partial<CategoryRowData>) => void} */
  const patch = (slug, fields) => setRows(list => list.map(r => (r.slug === slug ? { ...r, ...fields } : r)));

  const add = () => {
    const display = newText.trim();
    setError('');
    if (!display) { setError(t('categories.labelRequired')); return; }
    const slug = slugifyCategory(display);
    if (!slug) { setError(t('categories.noSlug')); return; }
    if (rows.some(r => r.slug === slug)) { setError(t('categories.slugExists', { slug })); return; }
    setRows(list => list.concat({ slug, display, original: '', color: 0, originalColor: 0, originalOrder: list.length, count: 0 }));
    setNewText('');
  };
  /** @param {string} slug */
  const remove = slug => {
    if (inUse.has(slug)) setCleared(list => list.concat(slug));
    setRows(list => list.filter(r => r.slug !== slug));
  };
  // Colours run 0..n-1 in the current display order, so reordering decides
  // which category gets which palette slot.
  const resetColors = () => {
    setRows(list => list.map((r, i) => ({ ...r, color: i % COLORS.length })));
    setOpenSwatch(null);
  };
  /** @type {(from: number, to: number) => void} */
  const reorder = (from, to) => {
    if (from === to) return;
    setRows(list => {
      const next = list.slice();
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  };

  const doSave = () => {
    setBusy(true);
    /** @type {Record<string, { label: string, color: number, order: number }>} */
    const payload = {};
    rows.forEach((r, i) => {
      // The server drops an entry without a label, colour and order included.
      payload[r.slug] = { label: r.display.trim() || categoryFallbackLabel(r.slug), color: r.color, order: i };
    });
    // A failed clear aborts the save so the label map and the places don't
    // drift apart.
    Promise.all(cleared.map(slug => dataLayer.clearCategory({ category: slug })))
      .then(() => dataLayer.putCategoryLabels({ category_labels: payload }))
      .then(res => {
        state.config.category_labels = res.category_labels || payload;
        refreshPlacesPresentation();
        closeTopModal();
      })
      .catch(err => { setBusy(false); setError(err.message); });
  };
  const save = () => {
    setError('');
    if (!cleared.length) { doSave(); return; }
    openConfirmModal({
      title: t('categories.confirmTitle', { count: cleared.length }),
      body: t('categories.confirmBody', { count: lost, slugs: cleared.map(s => '"' + s + '"').join(', ') }),
      confirmLabel: t('common.save'),
      danger: true,
    }).then(ok => { if (ok) doSave(); });
  };

  return html`
    <${DialogHead} title=${t('categories.title')} />
    <div class="ui-dialog-body">
      <h3 class="settings-h">${t('categories.add')}</h3>
      <div class="row" style="margin-top:var(--ui-space-1)">
        <div class="ui-field"><input type="text" id="cat-new-display" maxlength=${LABEL_MAX} placeholder=${t('categories.newPlaceholder')} value=${newText} onInput=${(/** @type {Event} */ e) => setNewText(/** @type {HTMLInputElement} */ (e.currentTarget).value)} /></div>
        <button type="button" class="ui-button ui-button-primary" id="cat-add" style="flex:0 0 auto" onClick=${add}>${t('categories.add')}</button>
      </div>
      <div class="hint" id="cat-new-slug-preview" hidden=${!newSlug}>${newSlug && tx('categories.slugPreview', { slug: html`<code>${newSlug}</code>` })}</div>
      <${ErrorBox} id="cat-error" msg=${error} />
      <h3 class="settings-h" style="margin-top:var(--ui-space-5);display:flex;align-items:baseline;gap:var(--ui-space-2)">${t('categories.heading')}
        <span id="cat-clear-warning" class="action-warning" style="margin-left:auto;text-align:right" hidden=${!lost}>${lost ? t('categories.clearWarning', { count: lost }) : ''}</span></h3>
      <div id="cat-rows" ref=${listRef}>
        ${rows.length ? rows.map((r, i) => html`<${CategoryRow} key=${r.slug} r=${r} index=${i} open=${openSwatch === r.slug}
          onToggleSwatches=${() => setOpenSwatch(openSwatch === r.slug ? null : r.slug)}
          onColor=${(/** @type {number} */ ci) => { patch(r.slug, { color: ci }); setOpenSwatch(null); }}
          onDisplay=${(/** @type {string} */ v) => patch(r.slug, { display: v })}
          onRemove=${() => remove(r.slug)}
          onDragStart=${(/** @type {PointerEvent} */ e, /** @type {number} */ idx) => dragRow(e, idx, /** @type {HTMLElement} */ (listRef.current), () => setOpenSwatch(null), reorder)} />`)
          : html`<div class="hint">${t('categories.empty')}</div>`}
      </div>
    </div>
    <div class="ui-dialog-actions">
      <button type="button" class="ui-button ui-button-quiet" id="cat-reset-colors" onClick=${resetColors}>${t('categories.resetColors')}</button>
      <span class="action-spacer"></span>
      <button type="button" class="ui-button ui-button-primary" id="cat-save" disabled=${busy || !changed} onClick=${save}>${t('common.save')}</button>
    </div>`;
}

export function openManageCategoriesModal() {
  /** @type {Record<string, { label?: string, color?: number, order?: number }>} */
  const labels = state.config.category_labels || {};
  // Uncategorized ('') isn't a manageable slug, so it is dropped.
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const { category } of categorized()) if (category) counts.set(category, (counts.get(category) || 0) + 1);
  const allSlugs = [...new Set([...Object.keys(labels), ...counts.keys()])];
  // A stored `order` wins; entries without one go last, alphabetical by slug,
  // so the dialog stays deterministic.
  allSlugs.sort((a, b) => {
    const oa = labels[a] && typeof labels[a].order === 'number' ? labels[a].order : Infinity;
    const ob = labels[b] && typeof labels[b].order === 'number' ? labels[b].order : Infinity;
    if (oa !== ob) return oa - ob;
    return compareNames(a, b);
  });
  const categoryColors = /** @type {Record<string, string>} */ (state.categoryColors);
  /** @type {CategoryRowData[]} */
  const initial = allSlugs.map((slug, i) => {
    const display = (labels[slug] && labels[slug].label) || '';
    // Without a stored colour the dot shows the one the map currently uses.
    let color = (labels[slug] && typeof labels[slug].color === 'number') ? labels[slug].color : -1;
    if (color < 0) {
      const cur = categoryColors && categoryColors[slug];
      color = cur ? COLORS.indexOf(cur) : 0;
      if (color < 0) color = 0;
    }
    return { slug, display, original: display, color, originalColor: color, originalOrder: i, count: counts.get(slug) || 0 };
  });
  openViewModal(html`<${CategoriesView} initial=${initial} inUse=${new Set(counts.keys())} />`, { phone: 'fullscreen' });
}
