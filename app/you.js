import { setActiveTab, setCrumb, state } from './core.js';
import { hasServer } from './server.js';
import { catalogCache, places } from './store.js';
import { historyEnabled } from './prefs.js';
import { cleanupMap } from './map/index.js';
import { HistoryPage } from './history.js';
import { ListTop } from './list-controls.js';
import { catalogUpdatesPending, openAboutModal, openAccountSheet } from './auth.js';
import { openSignInModal } from './sign-in.js';
import { html, mountPage, usePhone } from './view.js';
import { t } from './i18n.js';

// The phone's You page: History, with the account's name and a gear for what
// the wide screen's menu holds. A visitor to a public map gets Sign in.
// A phone hides the nav brand, so the title, or the shared map line, is the
// page's h1. A wide screen shows the brand as its h1, so there it is not.
export function renderYouPage() {
  const signedIn = !!(state.auth && state.auth.authenticated);
  setActiveTab(signedIn && historyEnabled() ? 'history' : 'you');
  setCrumb(t('you.title'));
  cleanupMap();
  mountPage(html`<${YouPage} />`, 'you');
}

const ICON = /** @param {any} paths */ paths => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const GEAR = html`<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>`;
const USER = html`<path d="M18 20a6 6 0 0 0-12 0"/><circle cx="12" cy="10" r="4"/><circle cx="12" cy="12" r="10"/>`;

function YouPage() {
  // Read for the subscription: the gear's dot follows pending catalog updates.
  places.value; catalogCache.value;
  const heading = usePhone() ? 'h1' : 'div';
  if (!(state.auth && state.auth.authenticated)) {
    return html`<div class="you-signin">
        ${ICON(USER)}
        <${heading} class="you-shared">${t('you.sharedMap')}</${heading}>
        <button type="button" class="ui-button ui-button-primary" id="you-signin" onClick=${() => openSignInModal()}>${t('you.signIn')}</button>
      </div>
      <div class="you-rows"><button type="button" id="you-about" onClick=${() => openAboutModal()}>${t('you.about')}</button></div>`;
  }
  const name = hasServer() ? state.auth.username : t('you.noAccount');
  const history = historyEnabled();
  const head = html`<div class="you-head">
      <${heading} class="you-title">${t(history ? 'history.title' : 'you.title')}</${heading}>
      <button type="button" class=${'you-gear' + (catalogUpdatesPending() ? ' has-dot' : '')} id="you-gear"
        title=${t('you.settings')} aria-label=${t('you.settings') + ', ' + name} onClick=${() => openAccountSheet()}><span>${name}</span>${ICON(GEAR)}</button>
    </div>`;
  return history ? html`<${HistoryPage} head=${head} />` : html`<${ListTop}>${head}<//>`;
}
