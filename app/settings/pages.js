import { state } from '../core.js';
import { hasServer, isReadOnly } from '../server.js';
import { placesAvailable, routesAvailable } from '../prefs.js';

// Every page in list order. `about` is its line in the phone's list, and a
// divider goes where the group changes.
/** @typedef {{ name: string, group: string, label: string, about: string }} SettingsPage */
/** @type {SettingsPage[]} */
const PAGES = [
  { name: 'general', group: 'app', label: 'settings.tab.general', about: 'settings.about.general' },
  { name: 'appearance', group: 'app', label: 'settings.tab.appearance', about: 'settings.about.appearance' },
  { name: 'map', group: 'app', label: 'settings.tab.map', about: 'settings.about.map' },
  { name: 'lists', group: 'app', label: 'settings.tab.lists', about: 'settings.about.lists' },
  { name: 'account', group: 'account', label: 'settings.tab.account', about: 'settings.about.account' },
  { name: 'security', group: 'account', label: 'settings.tab.security', about: 'settings.about.security' },
  { name: 'backup', group: 'account', label: 'settings.tab.backup', about: 'settings.about.backup' },
  { name: 'server', group: 'server', label: 'settings.tab.server', about: 'settings.about.server' },
  { name: 'users', group: 'server', label: 'settings.tab.users', about: 'settings.about.users' },
];

/** The pages this account and server offer. @returns {SettingsPage[]} */
export function settingsPages() {
  const isAdmin = !!state.auth.is_admin;
  /** @type {Record<string, boolean>} */
  const offered = {
    lists: !isReadOnly() && (placesAvailable() || routesAvailable()),
    account: hasServer(),
    security: hasServer(),
    server: isAdmin,
    users: isAdmin,
  };
  return PAGES.filter(p => offered[p.name] !== false);
}
