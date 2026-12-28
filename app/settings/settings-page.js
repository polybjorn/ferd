import { setActiveTab, setCrumb, state } from '../core.js';
import { hasServer, isCrossOrigin, serverHost } from '../server.js';
import { catalogCache, places } from '../store.js';
import { logsEnabled } from '../prefs.js';
import { cleanupMap } from '../map/index.js';
import { catalogUpdatesPending, openAboutModal, runMenuAction } from '../auth.js';
import { openSettingsModal } from '../lazy-open.js';
import { openSignInModal } from '../sign-in.js';
import { html, mountPage, usePhone } from '../view.js';
import { t } from '../i18n.js';
import { settingsPages } from './pages.js';

// The phone's Settings page: the list of settings pages, with what the wide
// screen's menu holds besides them. A visitor to a public map gets Sign in.
// A phone hides the nav brand, so the title, or the shared map line, is the
// page's h1. A wide screen shows the brand as its h1, so there it is not.
export function renderSettingsPage() {
  setActiveTab('settings');
  setCrumb(t(state.auth.authenticated ? 'auth.settings' : 'auth.signIn'));
  cleanupMap();
  mountPage(html`<${SettingsPage} />`, 'settings');
}

const USER = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 20a6 6 0 0 0-12 0"/><circle cx="12" cy="10" r="4"/><circle cx="12" cy="12" r="10"/></svg>`;
const CHEVRON = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`;

// Closing a dialog returns focus to what had it. Safari does not focus a
// pressed button, so the row takes it itself.
/** @param {{ label: string, about?: string, dot?: boolean, leads?: boolean, onPick: () => void } & Record<string, any>} props */
function ListRow({ label, about, dot, leads = true, onPick, ...rest }) {
  const press = (/** @type {MouseEvent} */ e) => {
    /** @type {HTMLElement} */ (e.currentTarget).focus();
    onPick();
  };
  return html`<button type="button" ...${rest} onClick=${press}>
    <span class="settings-row-text"><span class=${dot ? 'has-dot' : undefined}>${label}</span>${about && html`<small>${about}</small>`}</span>${leads && CHEVRON}
  </button>`;
}

function SettingsPage() {
  // Read for the subscription: the updates row follows the catalog.
  places.value; catalogCache.value;
  const heading = usePhone() ? 'h1' : 'div';
  if (!state.auth.authenticated) {
    return html`<div class="signin-page">
        ${USER}
        <${heading} class="signin-shared">${t('you.sharedMap')}</${heading}>
        <button type="button" class="ui-button ui-button-primary" id="page-signin" onClick=${() => openSignInModal()}>${t('auth.signIn')}</button>
      </div>
      <nav class="settings-nav settings-index" aria-label=${t('auth.about')}>
        <${ListRow} data-action="about" label=${t('auth.about')} about=${t('settings.about.app')} onPick=${openAboutModal} />
      </nav>`;
  }
  const local = !hasServer();
  const pages = settingsPages();
  const action = (/** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ about = '', dot = false) =>
    html`<${ListRow} key=${name} data-action=${name} label=${label} about=${about} dot=${dot} onPick=${() => runMenuAction(name)} />`;
  return html`<div class="settings-head">
      <${heading} class="settings-title">${t('auth.settings')}</${heading}>
      <span class="settings-account">${local ? t('you.noAccount') : state.auth.username}</span>
    </div>
    <nav class="settings-nav settings-index" aria-label=${t('auth.settings')}>
      ${catalogUpdatesPending() && html`${action('catalog-updates', t('auth.reviewUpdates'), t('settings.about.updates'), true)}<hr />`}
      ${pages.map((p, i) => html`
        ${i > 0 && pages[i - 1].group !== p.group && html`<hr key=${p.group} />`}
        <${ListRow} key=${p.name} data-page=${p.name} label=${t(p.label)} about=${t(p.about)} onPick=${() => openSettingsModal(p.name)} />`)}
      <hr />
      ${logsEnabled() && action('logs', t('auth.logs'))}
      ${action('about', t('auth.about'), t('settings.about.app'))}
      <div class="settings-end">
        ${local && action('connect', t('auth.connect'), t('auth.connectAbout'))}
        ${!local && html`<${ListRow} key="signout" data-action="signout" label=${t('auth.signOut')} about=${isCrossOrigin() ? serverHost() : undefined} leads=${false} onPick=${() => runMenuAction('signout')} />`}
      </div>
    </nav>`;
}
