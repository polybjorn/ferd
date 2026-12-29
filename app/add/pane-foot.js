import { t } from '../i18n.js';
import { html } from '../view.js';

const CATALOG = 'M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z';

/**
 * The footer of a form in the Add dialog. The button at the start opens the
 * catalogue; `onCatalog` is null when the catalogue is turned off.
 * @param {{ onCatalog: (() => void) | null, children?: any }} props
 */
export function PaneFoot({ onCatalog, children }) {
  return html`<div class="ui-dialog-actions">
    ${onCatalog && html`<button type="button" class="ui-button ui-button-quiet" data-view="catalog" onClick=${onCatalog}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${CATALOG} /></svg>
      ${t('add.toCatalog')}
    </button>`}
    <span class="action-spacer"></span>
    ${children}
  </div>`;
}
