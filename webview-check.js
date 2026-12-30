// Shows the update notice on a browser without cascade layers (before Chrome
// 99) or import maps (before Safari 16.4), where the app would never start.
// Kept a classic script in plain ES5 so that browser still runs it.
if (!('CSSLayerBlockRule' in window) || !HTMLScriptElement.supports || !HTMLScriptElement.supports('importmap')) {
  document.getElementById('webview-notice').hidden = false;
}
