import { t } from '../i18n.js';
import { isDefaultHidden, setDefaultHidden } from '../prefs.js';
import { Toggle, html, useEffect, useRef, useState } from '../view.js';

const HIDDEN = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c7 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
const CHEVRON = html`<svg class="edit-row-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const TRASH = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;

// A category or region in its Manage dialog: a line that opens its fields
// below it. `lead` goes before the line's button and `dot` inside it.
// `hiddenSet` is the session's set, updated along with the saved preference
// so the next map visit follows the tick box, which has no wait for Save.
/**
 * @param {{
 *   id: string, name: string, count: number, countTitle: string, dirty: boolean,
 *   open: boolean, fresh?: boolean, onOpen: () => void,
 *   prefKey: string, hiddenSet: Set<string>, removeLabel: string, onRemove: () => void,
 *   className: string, lead?: any, dot?: any, children?: any,
 * }} props
 */
export function EditRow({ id, name, count, countTitle, dirty, open, fresh, onOpen, prefKey, hiddenSet, removeLabel, onRemove, className, lead, dot, children }) {
  const [hidden, setHidden] = useState(() => isDefaultHidden(prefKey, id));
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (open || fresh) /** @type {HTMLElement} */ (ref.current).scrollIntoView({ block: 'nearest' });
  }, [open]);
  const show = (/** @type {boolean} */ on) => {
    setDefaultHidden(prefKey, id, !on);
    if (on) hiddenSet.delete(id); else hiddenSet.add(id);
    setHidden(!on);
  };
  return html`<div class=${'edit-row ' + className + (open ? ' open' : '')} data-id=${id} ref=${ref}>
    <div class="edit-row-line">
      ${lead}
      <button type="button" class="edit-row-open" aria-expanded=${open} onClick=${onOpen}>
        ${dot}
        <span class="edit-row-name">${name}</span>
        ${hidden && html`<span class="edit-row-hidden" role="img" aria-label=${t('common.hiddenByDefault')} title=${t('common.hiddenByDefault')}>${HIDDEN}</span>`}
        <span class=${'edit-row-count' + (dirty ? ' dirty' : '')} title=${dirty ? undefined : countTitle}>${dirty ? t('common.edited') : count || t('common.unused')}</span>
        ${CHEVRON}
      </button>
    </div>
    ${open && html`<div class="edit-row-body">
      ${children}
      <div class="edit-row-foot">
        <${Toggle} check field="shown" label=${t('common.shownByDefault')} initial=${!hidden} onToggle=${show} />
        <button type="button" class="ui-button ui-button-quiet edit-row-remove" aria-label=${removeLabel} onClick=${onRemove}>${TRASH}${t('common.remove')}</button>
      </div>
    </div>`}
  </div>`;
}
