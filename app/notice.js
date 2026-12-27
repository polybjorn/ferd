import { popoverHost } from './modal.js';
import { t } from './i18n.js';

// Short messages at the bottom of the screen, in place of the browser's own
// alert box. One element, so a new message replaces the last. ui.js has a toast
// too, but it lives in the body, where an open dialog covers it and makes it
// inert; this one mounts in the topmost dialog.
const NOTICE_MS = 4500;
// Text already in a live region when it arrives is often not announced.
const ANNOUNCE_MS = 100;
/** @type {HTMLElement | null} */
let current = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

function dismiss() {
  clearTimeout(timer);
  if (current) current.remove();
  current = null;
}

/** @param {HTMLElement} el */
function mount(el) {
  const host = popoverHost();
  host.appendChild(el);
  // A message outlives the dialog it was shown in.
  if (host !== document.body) host.addEventListener('close', () => { if (el === current) mount(el); }, { once: true });
}

/** @param {string} text @param {boolean} [keep] stays until closed */
function show(text, keep) {
  dismiss();
  const el = document.createElement('div');
  el.id = 'app-notice';
  el.className = 'ui-toast';
  el.setAttribute('role', keep ? 'alert' : 'status');
  el.hidden = true;
  current = el;
  mount(el);
  timer = setTimeout(() => {
    const span = document.createElement('span');
    span.textContent = text;
    el.append(span);
    if (keep) {
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ui-button ui-button-quiet';
      close.textContent = t('common.close');
      close.addEventListener('click', dismiss);
      el.append(close);
    }
    el.hidden = false;
    if (!keep) timer = setTimeout(dismiss, NOTICE_MS);
  }, ANNOUNCE_MS);
}

/** Says something that goes away by itself. @param {string} text */
export function notice(text) { show(text); }

/** Says something went wrong, and stays until closed. @param {string} text */
export function warn(text) { show(text, true); }
