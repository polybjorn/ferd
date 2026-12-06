// The one place app code turns a string into markup or a script URL. The
// server sends `require-trusted-types-for 'script'; trusted-types ferd`, so
// every such string has to come out of the `ferd` policy below. Browsers
// without Trusted Types (Firefox, Safari) get the same strings, cleaned the
// same way, as plain strings.

// The tags markup may keep, each with the attributes it may keep. Attribution
// markup from the map layers and the site config needs no more than this.
/** @type {Record<string, string[]>} */
const KEEP_TAGS = {
  a: ['href', 'title'], abbr: ['title'], b: [], br: [], em: [], i: [],
  small: [], span: [], strong: [], sub: [], sup: [],
};
const SAFE_URL = /^(?:https?:|mailto:|\/(?!\/)|#)/i;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*\/?>/g;
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g;

/** Escapes text for markup, leaving character references such as &copy; whole.
 * @param {string} s */
function escapeText(s) {
  return s.replace(/&(?!(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Markup with every tag but KEEP_TAGS, every attribute they do not list and
 * every link that is not http(s), mailto or same-site escaped or dropped. It
 * works on the string rather than parsing it, since parsing a string as markup
 * is itself a Trusted Types sink.
 * @param {string} input
 */
export function cleanMarkup(input) {
  const s = String(input);
  let out = '';
  let last = 0;
  for (const m of s.matchAll(TAG)) {
    const at = /** @type {number} */ (m.index);
    out += escapeText(s.slice(last, at));
    last = at + m[0].length;
    const name = m[2].toLowerCase();
    const keep = KEEP_TAGS[name];
    if (!keep) { out += escapeText(m[0]); continue; }
    if (m[1]) { out += `</${name}>`; continue; }
    let attrs = '';
    for (const a of m[3].matchAll(ATTR)) {
      const key = a[1].toLowerCase();
      const value = (a[2] ?? a[3] ?? a[4] ?? '').trim();
      if (!keep.includes(key)) continue;
      if (key === 'href' && !SAFE_URL.test(value)) continue;
      attrs += ` ${key}="${escapeText(value)}"`;
    }
    out += `<${name}${attrs}>`;
  }
  return out + escapeText(s.slice(last));
}

/** A same-origin script URL, or an error for any other.
 * @param {string} src */
function sameOriginScript(src) {
  const url = new URL(src, location.href);
  if (url.origin !== location.origin) throw new TypeError(`script from another origin: ${src}`);
  return url.href;
}

const XML = 'xml';

/** @type {any} */
const ferdPolicy = (() => {
  const tt = /** @type {any} */ (globalThis).trustedTypes;
  if (!tt || typeof tt.createPolicy !== 'function') return null;
  try {
    return tt.createPolicy('ferd', {
      // An XML document from DOMParser runs no script, so GPX passes as is.
      /** @param {string} s @param {string} [kind] */
      createHTML: (s, kind) => (kind === XML ? s : cleanMarkup(s)),
      createScriptURL: sameOriginScript,
    });
  } catch {
    return null;
  }
})();

/** The script that handed a string to the sink: the first URL on the stack
 * past this file, which every engine's stack format writes as url:line:col.
 * @param {string} stack */
export function sinkCaller(stack) {
  for (const m of stack.matchAll(/(https?:\/\/[^\s()@]+?):\d+:\d+/g)) {
    if (!m[1].split('?')[0].endsWith('/app/trusted-types.js')) return m[1];
  }
  return '';
}

// Leaflet and its plugins write their own markup strings. The default policy
// lets those through when the sink was called from a vendored library, and
// leaves any other string to be refused and reported, as app code has to use
// `ferd`. Preact is left out: its only sink is dangerouslySetInnerHTML, which
// app code feeds.
/** @param {string} caller */
function vendorCaller(caller) {
  const base = `${location.origin}/vendor/`;
  return caller.startsWith(base) && !caller.startsWith(`${base}preact/`);
}

(() => {
  const tt = /** @type {any} */ (globalThis).trustedTypes;
  if (!ferdPolicy || typeof tt.createPolicy !== 'function') return;
  /** @template T @param {(s: string) => T} pass */
  const fromVendor = pass => (/** @type {string} */ s) =>
    (vendorCaller(sinkCaller(new Error().stack || '')) ? pass(s) : undefined);
  try {
    tt.createPolicy('default', {
      createHTML: fromVendor(s => s),
      createScriptURL: fromVendor(s => {
        try { return sameOriginScript(s); } catch { return undefined; }
      }),
    });
  } catch {
    // A default policy already exists, so vendor strings are its to judge.
  }
})();

/** Markup for dangerouslySetInnerHTML: a TrustedHTML where the browser has
 * Trusted Types, else the cleaned string.
 * @param {string} s @returns {string} */
export function trustedHtml(s) {
  return ferdPolicy ? ferdPolicy.createHTML(s) : cleanMarkup(s);
}

/** A script URL for script.src or serviceWorker.register.
 * @param {string} src @returns {string} */
export function trustedScriptUrl(src) {
  return ferdPolicy ? ferdPolicy.createScriptURL(src) : src;
}

/** DOMParser.parseFromString for an XML document, through the policy.
 * @param {string} text @param {DOMParserSupportedType} type @returns {Document} */
export function parseXml(text, type) {
  return new DOMParser().parseFromString(ferdPolicy ? ferdPolicy.createHTML(text, XML) : text, type);
}

/** The text of a markup string, parsed through the policy, which runs nothing.
 * @param {string} s */
export function markupText(s) {
  return new DOMParser().parseFromString(trustedHtml(s), 'text/html').body.textContent || '';
}
