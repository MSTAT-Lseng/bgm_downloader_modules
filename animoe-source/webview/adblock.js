// Animoe (animoe.org) ad blocker — injectionTime: documentStart
// Scope: every in-app WebView fallback stage (search / episodes / video) and
// third-party player frames. The runtime wraps this file in its own IIFE.
//
// What it handles:
//   1. The announcement popup (#popup / .popup-tips) and its mobile overlay.
//   2. Google Analytics and the Baidu / Toutiao indexing scripts injected by
//      js_push.js.
//   3. MacPlayer's five-second preroll: Show() assigns union.maccms.la to the
//      #buffer iframe, AdsStart() stacks it over the player, and Install()
//      shows the #install promo frame. Those ad methods are disabled while
//      Show() keeps writing the real player into #playleft.
//   4. The mobile-only union.maccms.la/html/top10.js appended by Show().
//   5. Ad resources and popups requested from the union pages themselves.
//   6. The footer "机场" promotion and Cloudflare Insights analytics.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-animoe-adblock';
  var POLICY_ATTR = 'data-animoe-adblock-policy';
  var started = false;

  var BLOCKED_URL_PARTS = [
    'googletagmanager.com',
    'google-analytics.com',
    'cloudflareinsights.com',
    'bdstatic.com/linksubmit',
    'push.zhanzhang.baidu.com',
    'pstatp.com/goofy/ttzz',
    'union.maccms.la',
    'union.dplayerstatic.com',
    'cdn.data-2920.com'
  ];

  var BLOCKED_SELECTORS = [
    '#popup',
    '.popup-tips',
    '#buffer',
    '#install',
    '.foot-copyright a[href*="sakuran.net"]',
    'iframe[src*="union.maccms.la"]',
    'iframe[src*="union.dplayerstatic.com"]'
  ];

  var BLOCKED_SELECTOR = BLOCKED_SELECTORS.join(',');

  var CSS = [
    '#popup,.popup-tips{display:none!important;visibility:hidden!important;pointer-events:none!important}',
    '#buffer,#install{display:none!important;width:0!important;height:0!important;pointer-events:none!important}',
    '.foot-copyright a[href*="sakuran.net"]{display:none!important}',
    'iframe[src*="union.maccms.la"],iframe[src*="union.dplayerstatic.com"]{display:none!important;pointer-events:none!important}'
  ].join('\n');

  // Parser-inserted analytics scripts start fetching before a MutationObserver
  // can remove them. A document policy stops those hosts while allowing every
  // script required by the site and its AssPlayer frame.
  var SCRIPT_POLICY = "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: " +
    'https://cdn.bytedance.com https://lib.baomitu.com https://github.elemecdn.com';

  function isBlockedUrl(url) {
    if (!url) return false;
    var value = String(url).toLowerCase();
    for (var i = 0; i < BLOCKED_URL_PARTS.length; i++) {
      if (value.indexOf(BLOCKED_URL_PARTS[i]) !== -1) return true;
    }
    return false;
  }

  function resourceUrl(node) {
    if (!node || node.nodeType !== 1) return '';
    var tag = node.tagName;
    if (tag !== 'SCRIPT' && tag !== 'IFRAME' && tag !== 'IMG' && tag !== 'LINK') return '';
    return node.getAttribute('src') || node.getAttribute('href') || '';
  }

  function shouldDrop(node) {
    return isBlockedUrl(resourceUrl(node));
  }

  function injectPolicy() {
    try {
      if (document.querySelector('meta[' + POLICY_ATTR + ']')) return;
      var policy = document.createElement('meta');
      policy.setAttribute(POLICY_ATTR, '1');
      policy.setAttribute('http-equiv', 'Content-Security-Policy');
      policy.setAttribute('content', SCRIPT_POLICY);
      var parent = document.head || document.documentElement;
      if (parent) parent.insertBefore(policy, parent.firstChild);
    } catch (e) { /* the document root is not ready yet */ }
  }

  // Drop blocked resources before the browser starts fetching them.
  try {
    var nativeAppendChild = Node.prototype.appendChild;
    Node.prototype.appendChild = function (child) {
      if (shouldDrop(child)) return child;
      return nativeAppendChild.call(this, child);
    };

    var nativeInsertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (child, reference) {
      if (shouldDrop(child)) return child;
      return nativeInsertBefore.call(this, child, reference);
    };

    var nativeReplaceChild = Node.prototype.replaceChild;
    Node.prototype.replaceChild = function (child, oldChild) {
      if (shouldDrop(child)) return oldChild;
      return nativeReplaceChild.call(this, child, oldChild);
    };
  } catch (e) { /* ignore */ }

  // The player is emitted with document.write; strip its ad iframes there.
  try {
    var nativeWrite = document.write;
    if (typeof nativeWrite === 'function') {
      document.write = function () {
        var args = [];
        for (var i = 0; i < arguments.length; i++) {
          var chunk = arguments[i];
          if (typeof chunk === 'string') {
            chunk = chunk.replace(
              /<iframe\b[^>]*\bid=["']?(?:buffer|install)["']?[^>]*>\s*<\/iframe\s*>/gi,
              ''
            );
          }
          args.push(chunk);
        }
        return nativeWrite.apply(document, args);
      };
      document.writeln = function () {
        var args = Array.prototype.slice.call(arguments);
        args.push('\n');
        return document.write.apply(document, args);
      };
    }
  } catch (e) { /* ignore */ }

  // Block ad popups without affecting same-site navigation.
  try {
    var nativeOpen = window.open;
    window.open = function (url) {
      if (isBlockedUrl(url)) return null;
      return nativeOpen ? nativeOpen.apply(window, arguments) : null;
    };
  } catch (e) { /* ignore */ }

  // Analytics may fall back to fetch() or sendBeacon().
  try {
    if (typeof window.fetch === 'function') {
      var nativeFetch = window.fetch;
      window.fetch = function (input) {
        var url = typeof input === 'string' ? input : input && input.url;
        if (isBlockedUrl(url)) {
          return Promise.reject(new DOMException('Blocked by Animoe adblock', 'AbortError'));
        }
        return nativeFetch.apply(window, arguments);
      };
    }
    if (navigator && typeof navigator.sendBeacon === 'function') {
      var nativeSendBeacon = navigator.sendBeacon;
      navigator.sendBeacon = function (url) {
        if (isBlockedUrl(url)) return false;
        return nativeSendBeacon.apply(navigator, arguments);
      };
    }
  } catch (e) { /* ignore */ }

  function injectStyle() {
    try {
      if (document.querySelector('style[' + STYLE_ATTR + ']')) return;
      var style = document.createElement('style');
      style.setAttribute(STYLE_ATTR, '1');
      style.textContent = CSS;
      var parent = document.head || document.documentElement;
      if (parent) parent.appendChild(style);
    } catch (e) { /* documentElement may not be ready yet */ }
  }

  function removeMatches(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes;
    try {
      nodes = root.querySelectorAll(BLOCKED_SELECTOR);
    } catch (e) {
      return;
    }
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.parentNode) node.parentNode.removeChild(node);
    }
  }

  // MacPlayer is defined after this documentStart script. Keep the real
  // player flow intact and only disable the ad-specific methods and values.
  function patchMacPlayer() {
    var player = window.MacPlayer;
    if (!player || player.__animoeAdblockPatched) return;
    player.__animoeAdblockPatched = true;

    var noop = function () {};
    player.AdsStart = noop;
    player.AdsEnd = noop;
    player.Install = noop;
    player.Prestrain = '';
    player.Buffer = '';
    player.Second = '0';

    if (typeof player.Show === 'function') {
      var nativeShow = player.Show;
      player.Show = function () {
        player.Prestrain = '';
        player.Buffer = '';
        player.Second = '0';
        var result = nativeShow.apply(player, arguments);
        removeMatches(document);
        return result;
      };
    }
  }

  function clean() {
    injectStyle();
    removeMatches(document);
    patchMacPlayer();
  }

  function start() {
    if (started) return;
    started = true;
    injectPolicy();
    clean();

    try {
      var observer = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var added = records[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node.nodeType !== 1) continue;
            if (shouldDrop(node) || (node.matches && node.matches(BLOCKED_SELECTOR))) {
              if (node.parentNode) node.parentNode.removeChild(node);
              continue;
            }
            removeMatches(node);
          }
        }
        patchMacPlayer();
      });
      observer.observe(document.documentElement || document, {
        childList: true,
        subtree: true
      });
    } catch (e) { /* ignore */ }

    // playerconfig.js and player.js can define MacPlayer after documentStart.
    var attempts = 0;
    var timer = setInterval(function () {
      injectStyle();
      patchMacPlayer();
      if (++attempts >= 40) clearInterval(timer);
    }, 250);

    document.addEventListener('DOMContentLoaded', function () {
      injectPolicy();
      clean();
    });
    window.addEventListener('load', function () {
      injectPolicy();
      clean();
    });
  }

  // Observe the document itself when documentElement is not available yet so
  // the policy is installed as soon as the parser creates the root element.
  start();
})();
