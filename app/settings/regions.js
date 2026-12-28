import { state } from '../core.js';
import { dataLayer } from '../store.js';
import { t, compareNames } from '../i18n.js';
import { closeTopModal } from '../modal.js';
import { wrappedRouter } from '../router.js';
import { DialogHead, ErrorBox, Field, html, openViewModal, useState } from '../view.js';
import { EditRow } from './edit-row.js';

/** @typedef {import('../core.js').ManifestRegion} ManifestRegion */
/** A region as listed for editing: its saved name and how many routes it holds. @typedef {{ original: string, count: number }} RegionRowData */
/** @typedef {(next: (list: RegionRowData[]) => RegionRowData[]) => void} SetRegionRows */

/**
 * @param {{ index: number, region: RegionRowData, name: string, open: boolean, onOpen: () => void,
 *   onName: (name: string) => void, onRemove: () => void }} props
 */
function RegionRow({ index, region, name, open, onOpen, onName, onRemove }) {
  const dirty = name !== region.original;
  const field = 'rgn-name-' + index;
  return html`<${EditRow} className="rgn-row" id=${region.original} name=${name.trim() || region.original} count=${region.count}
    countTitle=${t('areas.routesCount', { count: region.count })} dirty=${dirty} open=${open} onOpen=${onOpen}
    prefKey="default-hidden-regions" hiddenSet=${state.hiddenRegions} removeLabel=${t('regions.remove')} onRemove=${onRemove}>
    <${Field} id=${field} label=${t('form.name')}>
      <input type="text" id=${field} class=${'rgn-name' + (dirty ? ' dirty' : '')} value=${name} onInput=${(/** @type {Event} */ e) => onName(/** @type {HTMLInputElement} */ (e.currentTarget).value)} />
    <//>
  <//>`;
}

// Empty regions are deleted on Save; non-empty ones are cleared, which moves
// their routes to "No region" and removes the directory.
/** @param {{ regions: ManifestRegion[] }} props */
function RegionsView({ regions }) {
  const [rows, setRows] = /** @type {[RegionRowData[], SetRegionRows]} */ (useState(() => regions
    .filter(r => r.name)
    .map(r => ({ original: r.name, count: r.routes.length }))
    .sort((a, b) => compareNames(a.original, b.original))));
  // Edited names, keyed by the region's saved name.
  const [names, setNames] = /** @type {[Object<string, string>, (next: (n: Object<string, string>) => Object<string, string>) => void]} */ (useState({}));
  const [removed, setRemoved] = /** @type {[RegionRowData[], SetRegionRows]} */ (useState([]));
  const [open, setOpen] = /** @type {[string | null, (next: string | null) => void]} */ (useState(null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** @param {RegionRowData} r */
  const nameOf = r => (r.original in names ? names[r.original] : r.original);
  const changed = removed.length > 0 || rows.some(r => nameOf(r) !== r.original);
  const lost = removed.filter(r => r.count > 0).reduce((n, r) => n + r.count, 0);
  /** @param {RegionRowData} region */
  const remove = region => {
    setRows(list => list.filter(r => r !== region));
    setRemoved(list => list.concat(region));
  };
  const save = () => {
    setError('');
    const current = rows.map(nameOf);
    if (new Set(current.map(n => n.trim().toLowerCase())).size !== rows.length) {
      setError(t('regions.duplicate'));
      return;
    }
    /** @type {{ from: string, to: string }[]} */
    const renames = [];
    for (const r of rows) {
      const trimmed = nameOf(r).trim();
      if (!trimmed) { setError(t('regions.nameRequired')); return; }
      if (trimmed !== r.original) renames.push({ from: r.original, to: trimmed });
    }
    setBusy(true);
    // Clears and deletes run first so a rename can reuse a freed name.
    Promise.all(removed.map(r => (r.count === 0
      ? dataLayer.deleteRegion({ name: r.original })
      : dataLayer.clearRegion({ name: r.original }))))
      .then(() => Promise.all(renames.map(r => dataLayer.renameRegion(r))))
      .then(() => { wrappedRouter(); closeTopModal(); })
      .catch((/** @type {Error} */ e) => { setBusy(false); setError(e.message); });
  };
  return html`
    <div class="ui-dialog-handle" aria-hidden="true"></div>
    <${DialogHead} title=${t('regions.title')} />
    <div class="ui-dialog-body">
      <div id="rgn-rows">${rows.map((r, i) => html`<${RegionRow} key=${r.original} index=${i} region=${r} name=${nameOf(r)}
        open=${open === r.original} onOpen=${() => setOpen(open === r.original ? null : r.original)}
        onName=${(/** @type {string} */ v) => setNames(n => ({ ...n, [r.original]: v }))} onRemove=${() => remove(r)} />`)}</div>
      <p id="rgn-clear-warning" class="action-warning" role="status" hidden=${!lost}>${lost ? t('regions.clearWarning', { count: lost }) : ''}</p>
      <div id="rgn-empty" class="hint" hidden=${rows.length > 0}>${t('regions.empty')}</div>
      <${ErrorBox} id="rgn-error" msg=${error} />
    </div>
    <div class="ui-dialog-actions">
      <button type="button" class="ui-button ui-button-primary" id="rgn-save" disabled=${busy || !changed} onClick=${save}>${t('common.save')}</button>
    </div>`;
}

export function openManageRegionsModal() {
  const regions = (state.manifest && state.manifest.regions) ? state.manifest.regions : [];
  openViewModal(html`<${RegionsView} regions=${regions} />`, { phone: 'sheet' }).classList.add('regions-dialog');
}
