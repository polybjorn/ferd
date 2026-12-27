import { state } from '../core.js';
import { api } from '../auth.js';
import { t } from '../i18n.js';
import { Row, Section, deviceLabel, shortDate, timeAgo } from './settings.js';
import { openCatalogManager, openCatalogPicker } from './catalog.js';
import { warn } from '../notice.js';
import { openConfirmModal } from '../select.js';
import { html, useEffect, useFetch, useState } from '../view.js';

/**
 * One entry of `GET /sessions`.
 * @typedef {object} SessionData
 * @property {string} id the session's 12-character prefix, for revoking
 * @property {boolean} current
 * @property {string | null} ip
 * @property {string | null} user_agent
 * @property {number} last_seen_at 0 before the first request after login
 * @property {number} created_at
 * @property {number} expires_at
 */

/**
 * One entry of `GET /me/tokens`. Never carries the secret.
 * @typedef {object} TokenData
 * @property {string} id the token's 12-character prefix, for revoking
 * @property {string} name
 * @property {string} scope
 * @property {number} created_at
 * @property {number | null} last_used_at
 * @property {number | null} expires_at
 */

/**
 * One entry of `GET /admin/users`.
 * @typedef {object} AdminUserData
 * @property {number} id
 * @property {string} username
 * @property {boolean} is_admin
 * @property {boolean} published
 * @property {number} created_at
 * @property {number} sessions
 * @property {number} places
 * @property {number} routes
 */

/**
 * The `GET /admin/stats` response.
 * @typedef {object} AdminStats
 * @property {number} users
 * @property {number} published_users
 * @property {number} places
 * @property {number} routes
 * @property {number} db_bytes
 * @property {number} data_bytes
 */

/**
 * What a row action shows in its confirm dialog, the call it makes, and the
 * string for when that fails.
 * @typedef {object} UserAction
 * @property {string} title
 * @property {string} body
 * @property {string} confirmLabel
 * @property {boolean} [danger]
 * @property {string} failed
 * @property {() => Promise<unknown>} run
 */

// `version` comes from Settings, which bumps it after a password change.
/** @param {{ version: number }} props */
export function Sessions({ version }) {
  /** @type {[number, (next: number | ((n: number) => number)) => void]} */
  const [own, setOwn] = useState(0);
  const reload = () => setOwn(n => n + 1);
  const res = useFetch(() => api('GET', '/sessions'), [version, own]);
  const [revoking, setRevoking] = useState(false);
  const sessions = res.status === 'ok' ? res.data.sessions || [] : [];
  const others = sessions.filter((/** @type {SessionData} */ s) => !s.current);
  const revokeOthers = () => {
    openConfirmModal({
      title: t('security.signOutOthersTitle'),
      body: t('security.signOutOthersBody'),
      confirmLabel: t('security.signOutOthers'),
      danger: true,
    }).then(ok => {
      if (!ok) return;
      setRevoking(true);
      api('POST', '/sessions/revoke-others')
        .then(reload)
        .catch(err => warn(t('security.signOutOthersFailed', { message: err.message })))
        .finally(() => setRevoking(false));
    });
  };
  let body = html`<p class="ui-hint">${t('common.loading')}</p>`;
  if (res.status === 'error') body = html`<p class="ui-hint">${t('security.couldNotLoadSessions')}</p>`;
  else if (res.status === 'ok' && !sessions.length) body = html`<p class="ui-hint">${t('security.noSessions')}</p>`;
  else if (res.status === 'ok') body = sessions.map((/** @type {SessionData} */ s) => html`<${SessionRow} key=${s.id} s=${s} onRevoked=${reload} />`);
  return html`<${Section} title=${t('security.sessions')}
    action=${html`<button type="button" class="ui-button" id="s-revoke-others" hidden=${!others.length} disabled=${revoking} onClick=${revokeOthers}>${t('security.signOutOthers')}</button>`}>
    <div id="s-sessions" role="list">${body}</div>
  <//>`;
}

/** @param {{ s: SessionData, onRevoked: () => void }} props */
function SessionRow({ s, onRevoked }) {
  const [busy, setBusy] = useState(false);
  const ip = s.ip || '?';
  const device = deviceLabel(s.user_agent);
  const revoke = () => {
    setBusy(true);
    api('POST', '/sessions/revoke', { id: s.id })
      .then(onRevoked)
      .catch(err => { setBusy(false); warn(t('security.signOutFailed', { device, message: err.message })); });
  };
  return html`<div role="listitem" class="session-row">
    <${Row} label=${device} hint=${s.current ? ip : ip + ', ' + t('security.active', { ago: timeAgo(s.last_seen_at || s.created_at) })}>
      ${s.current
        ? html`<span class="settings-note">${t('security.thisDevice')}</span>`
        : html`<button type="button" class="ui-button session-revoke" data-id=${s.id} aria-label=${t('auth.signOut') + ', ' + device} disabled=${busy} onClick=${revoke}>${t('auth.signOut')}</button>`}
    <//>
  </div>`;
}

// `version` comes from the create form, which bumps it for each new token.
/** @param {{ version: number }} props */
export function Tokens({ version }) {
  /** @type {[number, (next: number | ((n: number) => number)) => void]} */
  const [own, setOwn] = useState(0);
  const reload = () => setOwn(n => n + 1);
  const res = useFetch(() => api('GET', '/me/tokens'), [version, own]);
  const tokens = res.status === 'ok' ? res.data.tokens || [] : [];
  let body = html`<p class="ui-hint">${t('common.loading')}</p>`;
  if (res.status === 'error') body = html`<p class="ui-hint">${t('security.couldNotLoadTokens')}</p>`;
  else if (res.status === 'ok' && !tokens.length) body = html`<p class="ui-hint">${t('security.noTokens')}</p>`;
  else if (res.status === 'ok') body = tokens.map((/** @type {TokenData} */ tok) => html`<${TokenRow} key=${tok.id} tok=${tok} onRevoked=${reload} />`);
  return html`<div id="s-tokens" role="list">${body}</div>`;
}

/** @param {{ tok: TokenData, onRevoked: () => void }} props */
function TokenRow({ tok, onRevoked }) {
  const [busy, setBusy] = useState(false);
  const used = tok.last_used_at ? t('security.used', { ago: timeAgo(tok.last_used_at) }) : t('security.neverUsed');
  const exp = tok.expires_at
    ? t('security.expiresOn', { date: shortDate(tok.expires_at) })
    : t('security.noExpiry');
  const revoke = () => {
    openConfirmModal({
      title: t('security.revokeTokenTitle'),
      body: t('security.revokeTokenBody'),
      confirmLabel: t('security.revoke'),
      danger: true,
    }).then(ok => {
      if (!ok) return;
      setBusy(true);
      api('POST', '/me/tokens/revoke', { id: tok.id })
        .then(onRevoked)
        .catch(err => { setBusy(false); warn(t('security.revokeTokenFailed', { name: tok.name, message: err.message })); });
    });
  };
  return html`<div role="listitem" class="session-row">
    <${Row} label=${tok.name} hint=${[t(tok.scope === 'readonly' ? 'security.scopeReadonly' : 'security.scopeFull'), used, exp].join(', ')}>
      <button type="button" class="ui-button session-revoke" data-id=${tok.id} aria-label=${t('security.revoke') + ', ' + tok.name} disabled=${busy} onClick=${revoke}>${t('security.revoke')}</button>
    <//>
  </div>`;
}

/** @param {number | null | undefined} n */
function formatBytes(n) {
  if (!n || n < 1024) return (n || 0) + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
}

/** @param {{ version: number }} props */
export function AdminStats({ version }) {
  const res = useFetch(() => api('GET', '/admin/stats'), [version]);
  if (res.status !== 'ok') return html`<div id="s-admin-stats"><p class="ui-hint">${t(res.status === 'loading' ? 'common.loading' : 'admin.couldNotLoadStats')}</p></div>`;
  const s = /** @type {AdminStats} */ (res.data);
  /** @type {[string, string | number][]} */
  const stats = [
    [t('admin.statUsers'), s.users],
    [t('admin.statPlaces'), s.places],
    [t('admin.statFiles'), formatBytes(s.data_bytes)],
    [t('admin.statPublished'), s.published_users],
    [t('admin.statRoutes'), s.routes],
    [t('admin.statDatabase'), formatBytes(s.db_bytes)],
  ];
  return html`<dl class="settings-stats" id="s-admin-stats">${stats.map(([label, value]) => html`<div key=${label}><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`;
}

// `onChanged` reloads the users and the stats, which count them.
/** @param {{ version: number, onChanged: () => void }} props */
export function AdminUsers({ version, onChanged }) {
  const res = useFetch(() => api('GET', '/admin/users'), [version]);
  if (res.status !== 'ok') return html`<p class="ui-hint" id="s-admin-users">${t(res.status === 'loading' ? 'common.loading' : 'admin.couldNotLoadUsers')}</p>`;
  const meName = state.auth.username;
  // Current user first, then other admins, then everyone else by id.
  /** @type {AdminUserData[]} */
  const users = [...res.data.users || []].sort((a, b) => {
    if (a.username === meName) return -1;
    if (b.username === meName) return 1;
    if (a.is_admin !== b.is_admin) return a.is_admin ? -1 : 1;
    return a.id - b.id;
  });
  return html`<ul class="settings-list" id="s-admin-users">
    ${users.map(u => html`<${UserRow} key=${u.id} u=${u} isSelf=${u.username === meName} onChanged=${onChanged} />`)}
  </ul>`;
}

// The confirm for each row action, and the call it makes.
/** @type {Record<string, (u: AdminUserData) => UserAction>} */
const USER_ACTIONS = {
  unpublish: u => ({
    title: t('admin.unpublishTitle', { name: u.username }),
    body: t('admin.unpublishBody', { name: u.username }),
    confirmLabel: t('admin.unpublish'),
    failed: 'admin.unpublishFailed',
    run: () => api('POST', '/admin/users/' + u.id + '/unpublish'),
  }),
  revoke: u => ({
    title: t('admin.revokeTitle', { name: u.username }),
    body: t('admin.revokeBody', { name: u.username }),
    confirmLabel: t('admin.revoke'),
    failed: 'admin.revokeFailed',
    run: () => api('POST', '/admin/users/' + u.id + '/revoke-sessions'),
  }),
  role: u => {
    const promote = !u.is_admin;
    return {
      title: t(promote ? 'admin.promoteTitle' : 'admin.demoteTitle', { name: u.username }),
      body: t(promote ? 'admin.promoteBody' : 'admin.demoteBody', { name: u.username }),
      confirmLabel: t(promote ? 'admin.promote' : 'admin.demote'),
      failed: promote ? 'admin.promoteFailed' : 'admin.demoteFailed',
      run: () => api('POST', '/admin/users/' + u.id + '/role', { is_admin: promote }),
    };
  },
  delete: u => ({
    title: t('admin.deleteTitle', { name: u.username }),
    body: t('admin.deleteBody', { name: u.username }),
    confirmLabel: t('admin.deleteConfirm'),
    failed: 'admin.deleteFailed',
    danger: true,
    run: () => api('DELETE', '/admin/users/' + u.id).then(resp => {
      if (resp && resp.cleanup_warning) {
        warn(t('admin.cleanupWarning', { warning: resp.cleanup_warning }));
      }
    }),
  }),
};

const DOTS = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;

/** @param {{ u: AdminUserData, isSelf: boolean, onChanged: () => void }} props */
function UserRow({ u, isSelf, onChanged }) {
  // Stays busy after a change until the reloaded list brings a new `u`.
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [u]);
  /** @param {string} name */
  const act = name => {
    const { run, failed, ...confirm } = USER_ACTIONS[name](u);
    openConfirmModal(confirm).then(ok => {
      if (!ok) return;
      setBusy(true);
      run().then(onChanged).catch(err => { setBusy(false); warn(t(failed, { name: u.username, message: err.message })); });
    });
  };
  /** @type {{ label: string, onClick: () => void, danger?: boolean }[]} */
  const items = [];
  const menuId = 'user-menu-' + u.id;
  if (u.published) items.push({ label: t('admin.unpublish'), onClick: () => act('unpublish') });
  if (u.sessions) items.push({ label: t('admin.revoke'), onClick: () => act('revoke') });
  if (!isSelf) {
    items.push({ label: t(u.is_admin ? 'admin.demote' : 'admin.promote'), onClick: () => act('role') });
    items.push({ label: t('admin.delete'), danger: true, onClick: () => act('delete') });
  }
  const summary = [
    u.is_admin && t('admin.roleAdmin'),
    u.published && t('admin.publicMap'),
    u.sessions > 0 && t('admin.sessions', { count: u.sessions }),
    t('admin.places', { count: u.places }),
    t('admin.routes', { count: u.routes }),
  ].filter(Boolean).join(', ');
  return html`<li class=${'account-row' + (isSelf ? ' self' : '')} data-uid=${u.id} data-uname=${u.username}>
    <${Row} label=${u.username} hint=${summary}>
      ${items.length > 0 && html`<div class="ui-menu-anchor">
        <button type="button" class="ui-button ui-button-quiet settings-dots" aria-haspopup="menu" aria-expanded="false" aria-controls=${menuId} aria-label=${t('admin.actions', { name: u.username })} disabled=${busy}>${DOTS}</button>
        <div class="ui-menu ui-menu-end" id=${menuId} role="menu" aria-label=${t('admin.actions', { name: u.username })} hidden>
          ${items.map(item => html`<button type="button" key=${item.label} role="menuitem" class=${'ui-menu-item' + (item.danger ? ' ui-menu-item-danger' : '')} onClick=${item.onClick}>${item.label}</button>`)}
        </div>
      </div>`}
    <//>
  </li>`;
}

// The catalog editors in catalog.js call renderAdminCatalog after a
// change, so the Admin row reloads under them.
/** @type {(() => void) | null} */
let reloadAdminCatalog = null;
export function renderAdminCatalog() {
  if (reloadAdminCatalog) reloadAdminCatalog();
}

export function AdminCatalog() {
  /** @type {[number, (next: number | ((n: number) => number)) => void]} */
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const reload = () => setVersion(n => n + 1);
    reloadAdminCatalog = reload;
    return () => { if (reloadAdminCatalog === reload) reloadAdminCatalog = null; };
  }, []);
  const res = useFetch(() => api('GET', '/catalog'), [version]);
  if (res.status !== 'ok') return html`<p class="ui-hint" id="s-admin-catalog">${t(res.status === 'loading' ? 'common.loading' : 'admin.couldNotLoadCatalog')}</p>`;
  const own = Array.isArray(res.data) && res.data.length > 0;
  return html`<div id="s-admin-catalog">
    <${Row} label=${t('admin.ownEntries')} hint=${t('admin.catalogHint')}>
      ${own && html`<button type="button" class="ui-button" id="s-catalog-manage" onClick=${openCatalogManager}>${t('common.manage')}</button>`}
      <button type="button" class="ui-button" id="s-catalog-add" onClick=${openCatalogPicker}>${t('common.add')}</button>
    <//>
  </div>`;
}
