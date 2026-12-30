// Shows the update notice on a browser without cascade layers (before Chrome
// 99) or import maps (before Safari 16.4), where the app would never start.
// Kept a classic script in plain ES5 so that browser still runs it.
(function () {
  var layers = 'CSSLayerBlockRule' in window;
  var importMaps = HTMLScriptElement.supports && HTMLScriptElement.supports('importmap');
  if (layers && importMaps) return;
  var agent = navigator.userAgent;
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  var ios = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  var device = ios ? 'ios' : /Android/.test(agent) ? 'android' : 'other';
  document.querySelector('#webview-notice [data-device="' + device + '"]').hidden = false;
  document.getElementById('webview-notice').hidden = false;
})();
