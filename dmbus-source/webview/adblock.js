// dmbus.cc Ad-Removal Script — injectionTime: documentStart
// Scope: All WebView navigation stages (search / episodes / video), including third-party player iframes.
//
// Targets for removal/blocking:
//   1. Announcement pop-ups (#notice / .notice_box) and their associated overlays (#mask).
//   2. The persistent QR code displayed on the desktop version (#qrcode).
//   3. The malicious mobile-redirect script "8H3D5J2K0A.js," injected via `document.write` by `get_mm()`.
//      (This script injects 40 fixed-position ad layers with `opacity: 0.01`, triggering a redirect to a third-party domain when the bottom of the screen is tapped.)
//   4. Analytics/tracking scripts such as Google Tag Manager.
//
// The system automatically wraps this file in an IIFE (Immediately Invoked Function Expression) at runtime; the additional wrapper here is included solely for readability.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-dmbus-adblock';

  var AD_SELECTORS = [
    '#notice', '#mask', '#qrcode', '.notice_box', '.mask', '#gbook_pop',
    '[id^="agtjlion"]', '[class^="agtjlion"]',
    'div[style*="opacity:0.01"]',
    'iframe[src*="qiq15od"]', 'iframe[src*="0v3xzl6"]',
    'iframe[src*="ut8hmb"]', 'iframe[src*="u5ztyuu"]'
  ];
  var SELECTOR = AD_SELECTORS.join(',');

  // Pre-configure the cookie: `DmJs.Notice.Show()` in `main.js` reads the `notice_show` cookie to determine whether to display the announcement.
  try {
    document.cookie = 'notice_show=1; max-age=86400; path=/';
  } catch (e) {}

  // Intercept `document.write` and strip out malicious script tags during the `get_mm()` write operation.
  // This prevents the scripts from being loaded or executed altogether—a more thorough approach than removing nodes after the fact.
  try {
    var nativeWrite = document.write;
    if (typeof nativeWrite === 'function') {
      document.write = function () {
        var args = [];
        for (var i = 0; i < arguments.length; i++) {
          var chunk = arguments[i];
          if (typeof chunk === 'string') {
            chunk = chunk.replace(/<script\b[^>]*8H3D5J2K0A\b[^>]*>\s*<\/script\s*>/gi, '');
            chunk = chunk.replace(/<script\b[^>]*8063gc\.qiq15od\.com\b[^>]*>\s*<\/script\s*>/gi, '');
          }
          args.push(chunk);
        }
        return nativeWrite.apply(document, args);
      };
      document.writeln = function () {
        var a = Array.prototype.slice.call(arguments);
        a.push('\n');
        return document.write.apply(document, a);
      };
    }
  } catch (e) {}

  function removeMatches(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes;
    try {
      nodes = root.querySelectorAll(SELECTOR);
    } catch (e) {
      return;
    }
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.parentNode) n.parentNode.removeChild(n);
    }
  }

  function isAdScript(node) {
    return node.tagName === 'SCRIPT' && node.src &&
      /qiq15od|0v3xzl6|ut8hmb|u5ztyuu|8H3D5J2K0A|googletagmanager/i.test(node.src);
  }

  function init() {
    // CSS fallback: Since the `<head>` or `<body>` may not yet exist during the `documentStart` phase, attach it to `documentElement`.
    try {
      if (!document.querySelector('style[' + STYLE_ATTR + ']')) {
        var css = [
          '#notice,#mask,#qrcode,.notice_box,.mask,#gbook_pop{display:none!important}',
          '[id^="agtjlion"],[class^="agtjlion"]{display:none!important}',
          'div[style*="opacity:0.01"]{display:none!important}',
          'body{position:static!important;min-height:0!important;padding-bottom:0!important}'
        ].join('\n');
        var style = document.createElement('style');
        style.setAttribute(STYLE_ATTR, '1');
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);
      }
    } catch (e) {}

    removeMatches(document);

    // Continuously clean up ad nodes that are dynamically inserted later.
    try {
      var observer = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var added = records[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node.nodeType !== 1) continue;
            if (isAdScript(node)) {
              if (node.parentNode) node.parentNode.removeChild(node);
              continue;
            }
            if (node.matches && node.matches(SELECTOR)) {
              if (node.parentNode) node.parentNode.removeChild(node);
              continue;
            }
            removeMatches(node);
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}

    document.addEventListener('DOMContentLoaded', function () { removeMatches(document); });
    window.addEventListener('load', function () { removeMatches(document); });
  }

  if (document.documentElement) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init);
  }
})();
