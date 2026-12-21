// next.xifanacg.com — documentEnd layout polish
//
// IMPORTANT: like adblock.js this script must not touch the DOM structure. The site runs
// on React 19 / Next.js; removing or moving nodes while React hydrates the tree triggers
// the app router error boundary ("This page couldn't load"). The cleanup is therefore done
// purely with CSS rules, which are invisible to React and therefore hydration safe.
//
// Every rule is emitted on its own (and validated with CSS.supports) so that one
// unsupported selector can never drop the whole stylesheet.
//
// What it does:
//   1. Hides the leftovers of the advertising slots (padding of the banner grid).
//   2. Hides the "下载 App" buttons / floating bubble.
//   3. Gives the player and the episode list a comfortable phone layout.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-xifanacg-beautify';

  var RULES = [
    'html,body{margin:0!important;padding:0!important;}',
    // Banner grid of the advertisements: keep no empty gap when every creative is hidden.
    'div.grid:has(button[aria-label="关闭广告"]){display:none!important;}',
    // Top bar advertising slot.
    'div[aria-label="顶栏广告"]{display:none!important;}',
    'button[aria-label="查看推广广告"]{display:none!important;}',
    // "Download App" entries.
    'a[href="/download"]{display:none!important;}',
    '[data-mobile-download-fab]{display:none!important;}',
    // Player: use the whole width of the screen.
    'media-player,media-artwork{display:block!important;width:100%!important;max-width:100%!important;}',
    'media-player video,video{display:block!important;width:100%!important;max-width:100%!important;}',
    // The bottom navigation overlaps the content on small screens.
    'main{padding-bottom:calc(6rem + env(safe-area-inset-bottom))!important;}'
  ];

  // CSS.supports('selector(...)') only accepts a single complex selector, so a rule with
  // a comma separated selector list has to be checked part by part.
  function isSelectorSupported(rule) {
    try {
      if (window.CSS && typeof CSS.supports === 'function') {
        var parts = String(rule).split('{')[0].split(',');
        for (var i = 0; i < parts.length; i++) {
          var part = parts[i].trim();
          if (!part) continue;
          if (!CSS.supports('selector(' + part + ')')) return false;
        }
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  function buildCss() {
    var out = [];
    for (var i = 0; i < RULES.length; i++) {
      if (!isSelectorSupported(RULES[i])) continue;
      out.push(RULES[i]);
    }
    return out.join('\n');
  }

  function injectCss() {
    try {
      if (document.querySelector('style[' + STYLE_ATTR + ']')) return;
      var style = document.createElement('style');
      style.setAttribute(STYLE_ATTR, '1');
      style.textContent = buildCss();
      (document.head || document.documentElement || document.body).appendChild(style);
    } catch (e) { /* ignore */ }
  }

  // The Next.js router swaps parts of the document on client side navigation, which
  // removes the injected <style> elements. Re-inject them whenever that happens.
  // Only a <style> element is created, never a node of the React tree.
  function ensureStyle() {
    try {
      if (!document.querySelector('style[' + STYLE_ATTR + ']')) injectCss();
    } catch (e) { /* ignore */ }
  }

  function watchRouteChanges() {
    try {
      var nativePush = history.pushState;
      var nativeReplace = history.replaceState;
      if (nativePush) {
        history.pushState = function () {
          var result = nativePush.apply(this, arguments);
          setTimeout(ensureStyle, 0);
          return result;
        };
      }
      if (nativeReplace) {
        history.replaceState = function () {
          var result = nativeReplace.apply(this, arguments);
          setTimeout(ensureStyle, 0);
          return result;
        };
      }
      window.addEventListener('popstate', function () { setTimeout(ensureStyle, 0); });
    } catch (e) { /* ignore */ }
    function startRootObserver() {
      try {
        var root = document.documentElement;
        if (!root) return;
        // A replaced <head> is a child list change of <html>.
        var rootObserver = new MutationObserver(function () { setTimeout(ensureStyle, 0); });
        rootObserver.observe(root, { childList: true });
      } catch (e) { /* ignore */ }
    }
    if (document.documentElement) startRootObserver();
    else document.addEventListener('DOMContentLoaded', startRootObserver, { once: true });
  }

  injectCss();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectCss, { once: true });
  }
  window.addEventListener('load', injectCss, { once: true });

  watchRouteChanges();

})();
