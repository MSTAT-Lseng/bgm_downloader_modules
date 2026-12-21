// next.xifanacg.com — documentStart ad / tracking blocker
//
// IMPORTANT: this script must never mutate the DOM tree of the page. The site is a
// React 19 / Next.js App Router application; removing nodes or patching
// Node.prototype.appendChild while React hydrates makes the app router fall back to its
// error boundary ("This page couldn't load"). Therefore everything here is either
//   a) a stylesheet rule (CSS never interferes with hydration), or
//   b) a network level block that answers with a harmless empty response.
//
// Every hiding rule is emitted as its own rule (instead of one big selector list) and is
// checked with CSS.supports() first: a single unsupported selector would otherwise drop
// the whole stylesheet and leave every advertisement on the page.
//
// Purpose:
//   1. Hide every advertising slot (top bar text ads, banner creatives, App download
//      buttons) before the first paint.
//   2. Block advertisement creatives that are requested through fetch/XHR.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-xifanacg-adblock';

  // Hosts that only serve advertising or tracking for this site.
  var BLOCKED_HOSTS = [
    'tiktok.naooo.vip',
    's.tb.cn',
    'qyadteltyqgqavxjbpfiupzth.com',
    'genrati.xyz',
    'kjncr.com',
    'rqdqftigcm2rmn.com',
    'vod2.moedot.net',
    'tomatov2.buzz'
  ];

  // URL fragments that must never be requested (advertisement creatives).
  // The analytics endpoint (/api/op/) is deliberately NOT blocked: the vendor SDK crashes
  // when it receives a synthetic response, and a third party exception inside the page is
  // exactly what we want to avoid.
  var BLOCKED_PATHS = [
    '/images/ad/',
    '/images/adnew/'
  ];

  // Elements that belong to an advertisement.
  var HIDDEN_SELECTORS = [
    // Top bar advertising slot of the site ("顶栏广告").
    'div[aria-label="顶栏广告"]',
    'button[aria-label="查看推广广告"]',
    // Banner creatives: the grid that owns the "关闭广告" buttons and every single cell.
    'div.grid:has(button[aria-label="关闭广告"])',
    'div:has(> button[aria-label="关闭广告"])',
    // Advertisement images.
    'img[src*="/images/ad/"]',
    'img[src*="/images/adnew/"]',
    'img[src*="play.xfvod.pro/images/ad"]',
    // Advertisement landing pages.
    'a[href*="naooo.vip"]',
    'a[href*="s.tb.cn"]',
    'a[href*="qyadteltyqgqavxjbpfiupzth.com"]',
    'a[href*="genrati.xyz"]',
    'a[href*="kjncr.com"]',
    'a[href*="rqdqftigcm2rmn.com"]',
    'a[href*="vod2.moedot.net"]',
    'a[href*="tomatov2.buzz"]',
    // "Download App" buttons and the floating bubble.
    'a[href="/download"]',
    '[data-mobile-download-fab]'
  ];

  // CSS.supports('selector(...)') only accepts a single complex selector, so a rule with
  // a comma separated selector list has to be checked part by part.
  function isSelectorSupported(selectorList) {
    try {
      if (window.CSS && typeof CSS.supports === 'function') {
        var parts = String(selectorList).split(',');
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
    var rules = [];
    for (var i = 0; i < HIDDEN_SELECTORS.length; i++) {
      var selector = HIDDEN_SELECTORS[i];
      if (!isSelectorSupported(selector)) continue;
      rules.push(selector + '{display:none!important}');
    }
    return rules.join('\n');
  }

  function injectCss() {
    try {
      if (!document.head && !document.documentElement) return false;
      if (document.querySelector('style[' + STYLE_ATTR + ']')) return true;
      var style = document.createElement('style');
      style.setAttribute(STYLE_ATTR, '1');
      style.textContent = buildCss();
      (document.head || document.documentElement).appendChild(style);
      return true;
    } catch (e) {
      return false;
    }
  }

  if (!injectCss()) {
    // At documentStart the <head> may not exist yet.
    document.addEventListener('DOMContentLoaded', injectCss, { once: true });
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

  watchRouteChanges();

  // ---------------------------------------------------------------------------
  // Network level blocking (answers with an empty success, never rejects)
  // ---------------------------------------------------------------------------
  function isBlockedUrl(rawUrl) {
    if (!rawUrl) return false;
    var lower = String(rawUrl).toLowerCase();
    for (var i = 0; i < BLOCKED_HOSTS.length; i++) {
      if (lower.indexOf(BLOCKED_HOSTS[i]) !== -1) return true;
    }
    for (var j = 0; j < BLOCKED_PATHS.length; j++) {
      if (lower.indexOf(BLOCKED_PATHS[j]) !== -1) return true;
    }
    return false;
  }

  function emptyResponse() {
    try {
      if (typeof Response === 'function') {
        return new Response('', { status: 200, statusText: 'OK' });
      }
    } catch (e) { /* fall through */ }
    // Minimal duck typed response for engines without the Response constructor.
    return {
      ok: true, status: 200, statusText: 'OK', body: '', bodyUsed: false,
      headers: { get: function () { return null; } },
      text: function () { return Promise.resolve(''); },
      json: function () { return Promise.resolve({}); },
      clone: function () { return this; }
    };
  }

  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch;
    try {
      // A Proxy keeps every custom property of the original function intact.
      window.fetch = new Proxy(nativeFetch, {
        apply: function (target, thisArg, args) {
          try {
            var input = args && args[0];
            var requestUrl = typeof input === 'string' ? input : (input && input.url) || '';
            if (isBlockedUrl(requestUrl)) {
              return Promise.resolve(emptyResponse());
            }
          } catch (e) { /* ignore */ }
          return target.apply(thisArg, args);
        }
      });
    } catch (e) {
      // Fallback: plain wrapper.
      window.fetch = function (input, init) {
        try {
          var requestUrl = typeof input === 'string' ? input : (input && input.url) || '';
          if (isBlockedUrl(requestUrl)) return Promise.resolve(emptyResponse());
        } catch (e2) { /* ignore */ }
        return nativeFetch.call(this, input, init);
      };
    }
  }
})();
