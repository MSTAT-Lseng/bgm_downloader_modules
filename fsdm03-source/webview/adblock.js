// Fanshu Anime (fsdm03.com / fsdm.top) ad blocker — injectionTime: documentStart
// Scope: every in-app WebView fallback stage (search / episodes / video) plus the third-party
// player <iframe> (the manifest sets forMainFrameOnly: false). The runtime wraps this file in
// its own IIFE; the IIFE below only makes the code easier to read.
//
// What it handles:
//   1. On-site banner slots `.module-adslist` (including `.ads_w` / `.ads_w1`), the ad badge
//      `.gg-icon` and `img[alt="广告"]`. The site's own /hideAds.js only applies when cookie
//      group_id is 3 or 4, so regular visitors still see the ads.
//   2. External ad entries injected into the navbar (Ai女友 / AI色色, etc.) and every <a> in the
//      page that points at an ad landing page.
//   3. The announcement popup `#popup` (script.js's show_popup reads the showBtn cookie and
//      shows it on every page view until dismissed; it carries an ad notice and a Lanzou
//      "plugin" promo link). Here we pre-set the cookie and hide it with CSS.
//   4. Play-page preroll ads: player.js's MacPlayer.Show() / AdsStart() assign a src to the
//      `#buffer` iframe and stack it on top of the player, and Install() shows the `#install`
//      promo iframe. We strip both iframes from document.write, remove already inserted nodes
//      and replace the ad-related MacPlayer methods with no-ops.
//   5. Third-party analytics / indexing scripts: node91.aizhantj.com (analytics), pstatp
//      push.js (Toutiao indexing), bdstatic push.js (Baidu indexing) and the ad image host
//      tncache1-f1.v3mh.com. They are dropped at node-insertion time so no request is sent.
//   6. The third-party player page (ym.xn--yvs369f.icu / ym.bjdaile.fun) inlines
//      `config.ad = {on:'1', img, url}`; a property accessor turns the ad off at assignment
//      time, and window.open promos on that page are blocked as well.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-fsdm-adblock';
  var HOST = String(location.hostname || '').toLowerCase();
  var IS_SITE = HOST.indexOf('fsdm') !== -1 || HOST.indexOf('fanshu') !== -1;

  // ---------------------------------------------------------------------
  // Ad / analytics / indexing hosts (substring match, case-insensitive)
  // ---------------------------------------------------------------------
  var AD_HOSTS = [
    // Analytics and indexing
    'aizhantj.com',            // node91.aizhantj.com:21233/tjjs analytics
    'pstatp.com/goofy/ttzz',   // Toutiao search indexing push.js
    'bdstatic.com/linksubmit', // Baidu active push
    'push.zhanzhang.baidu.com',
    'zhanzhang.toutiao.com',
    // Ad image hosts and landing pages
    'v3mh.com',                // tncache1-f1.v3mh.com ad images
    'distantalizing.xyz',
    'isco5.com',
    'missai.day',
    'aigirlfriendstudio.com',
    'jopeki.com',
    'lanzoue.com'              // Lanzou "plugin" promo inside the announcement
  ];

  function isAdUrl(u) {
    if (!u) return false;
    var s = String(u).toLowerCase();
    for (var i = 0; i < AD_HOSTS.length; i++) {
      if (s.indexOf(AD_HOSTS[i]) !== -1) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------
  // Nodes to hide / remove
  // ---------------------------------------------------------------------
  var AD_SELECTORS = [
    '.module-adslist',
    '.module-adslist.module-wrapper',
    '.ads_w',
    '.ads_w1',
    '.gg-icon',
    'img[alt="广告"]',
    'a[href*="distantalizing.xyz"]',
    'a[href*="isco5.com"]',
    'a[href*="missai.day"]',
    'a[href*="aigirlfriendstudio.com"]',
    'a[href*="jopeki.com"]',
    // Announcement popup
    '#popup',
    '.popupShow',
    '.popup-tips',
    // Player preroll / install promo iframes
    '#buffer',
    '#install',
    'iframe[src*="v3mh.com"]'
  ];
  var SELECTOR = AD_SELECTORS.join(',');

  var CSS = [
    '.module-adslist,.ads_w,.ads_w1,.gg-icon,img[alt="广告"]{display:none!important}',
    'a[href*="distantalizing.xyz"],a[href*="isco5.com"],a[href*="missai.day"],' +
      'a[href*="aigirlfriendstudio.com"],a[href*="jopeki.com"]{display:none!important}',
    '#popup,.popupShow,.popup-tips{display:none!important}',
    '#buffer,#install{display:none!important;width:0!important;height:0!important;pointer-events:none!important}'
  ].join('\n');

  // ---------------------------------------------------------------------
  // 1. Pre-set the cookie so script.js's show_popup thinks the announcement was dismissed
  // ---------------------------------------------------------------------
  try {
    document.cookie = 'showBtn=true; max-age=31536000; path=/';
  } catch (e) { /* ignore: cookies are not writable in some environments */ }

  // ---------------------------------------------------------------------
  // 2. Styles: injected at documentStart so no ad shows on the first frame
  // ---------------------------------------------------------------------
  function injectStyle() {
    try {
      if (document.querySelector('style[' + STYLE_ATTR + ']')) return;
      var style = document.createElement('style');
      style.setAttribute(STYLE_ATTR, '1');
      style.textContent = CSS;
      var parent = document.head || document.documentElement;
      if (parent) parent.appendChild(style);
    } catch (e) { /* documentElement is not ready yet; init retries later */ }
  }

  // ---------------------------------------------------------------------
  // 3. Intercept script / iframe / image insertion and drop ad hosts outright
  // ---------------------------------------------------------------------
  function shouldDrop(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    if (tag !== 'SCRIPT' && tag !== 'IFRAME' && tag !== 'IMG' && tag !== 'LINK') return false;
    var url = node.getAttribute('src') || node.getAttribute('href') || '';
    return isAdUrl(url);
  }

  try {
    var nativeAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function (child) {
      if (shouldDrop(child)) return child;
      return nativeAppend.call(this, child);
    };
    var nativeInsertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (child, ref) {
      if (shouldDrop(child)) return child;
      return nativeInsertBefore.call(this, child, ref);
    };
  } catch (e) { /* ignore */ }

  // ---------------------------------------------------------------------
  // 4. Intercept document.write: strip preroll ad iframes and ad scripts
  // ---------------------------------------------------------------------
  try {
    var nativeWrite = document.write;
    if (typeof nativeWrite === 'function') {
      document.write = function () {
        var args = [];
        for (var i = 0; i < arguments.length; i++) {
          var chunk = arguments[i];
          if (typeof chunk === 'string') {
            chunk = chunk.replace(/<iframe\b[^>]*\bid=["']?(?:buffer|install)["']?[^>]*>\s*<\/iframe\s*>/gi, '');
            chunk = chunk.replace(/<script\b[^>]*\bsrc=["'][^"']*(?:aizhantj\.com|pstatp\.com|bdstatic\.com|v3mh\.com)[^"']*["'][^>]*>\s*<\/script\s*>/gi, '');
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
  } catch (e) { /* ignore */ }

  // ---------------------------------------------------------------------
  // 5. Intercept window.open: block ad popups on the player page and on the site
  // ---------------------------------------------------------------------
  try {
    var nativeOpen = window.open;
    window.open = function (url) {
      if (isAdUrl(url)) return null;
      if (url && !IS_SITE && !/^https?:\/\/(?:www\.)?fsdm/i.test(String(url))) return null;
      return nativeOpen ? nativeOpen.apply(window, arguments) : null;
    };
  } catch (e) { /* ignore */ }

  // ---------------------------------------------------------------------
  // 6. Third-party player page: turn off the inline config.ad (config is assigned with
  //    `var` after documentStart)
  // ---------------------------------------------------------------------
  try {
    var storedConfig;
    Object.defineProperty(window, 'config', {
      configurable: true,
      enumerable: true,
      get: function () { return storedConfig; },
      set: function (value) {
        try {
          if (value && typeof value === 'object') {
            value.ad = { on: '0', img: '', url: '' };
            if (value.contextlink) value.contextlink = '';
          }
        } catch (e) { /* ignore */ }
        storedConfig = value;
      }
    });
  } catch (e) { /* ignore: if defineProperty fails, the MutationObserver is the fallback */ }

  // ---------------------------------------------------------------------
  // 7. Node cleanup
  // ---------------------------------------------------------------------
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

  // Remove whole navbar entries that point at off-site ad pages (Ai女友 / AI色色, etc.)
  function removeNavAds() {
    var links;
    try {
      links = document.querySelectorAll('.navbar-items a, .navbar-item a, .drop-content a');
    } catch (e) {
      return;
    }
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(href)) continue;
      if (/(^|\/\/)(www\.)?(fsdm0?\d\.com|fsdm\.top)(\/|$)/i.test(href)) continue;
      if (isAdUrl(href)) {
        var item = a.closest ? a.closest('.navbar-item') : null;
        (item || a).parentNode && (item || a).parentNode.removeChild(item || a);
      }
    }
  }

  // ---------------------------------------------------------------------
  // 8. Disable the play-page preroll ad logic (MacPlayer is defined by playerconfig.js,
  //    which may load after this script)
  // ---------------------------------------------------------------------
  function patchMacPlayer() {
    var mp = window.MacPlayer;
    if (!mp || mp.__fsdmPatched) return;
    mp.__fsdmPatched = true;
    var noop = function () {};
    // Original player.js logic:
    //   Show()     -> $('#buffer').attr('src', this.Prestrain); call AdsEnd() after Second
    //                 seconds; then write this.Html into #playleft
    //   AdsStart() -> $('#buffer').attr('src', this.Buffer); $('#buffer').show()
    //   Install()  -> show the #install promo iframe
    // We only clear the ad data and no-op the ad methods; Show keeps its original
    // implementation (the real player iframe lives in this.Html and must not be replaced by
    // Play(), which would document.write the whole player container again).
    mp.AdsStart = noop;
    mp.AdsEnd = noop;
    mp.Install = noop;
    mp.Prestrain = '';
    mp.Buffer = '';
    mp.Second = '0';
  }

  function init() {
    injectStyle();
    removeMatches(document);
    removeNavAds();
    patchMacPlayer();

    try {
      var observer = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var added = records[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node.nodeType !== 1) continue;
            if (shouldDrop(node)) {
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
        removeNavAds();
        patchMacPlayer();
      });
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
    } catch (e) { /* ignore */ }

    // MacPlayer may be defined later by playerconfig.js / player.js, so poll briefly for the patch
    var tries = 0;
    var timer = setInterval(function () {
      injectStyle(); // switching lines makes MacPlayer.Play() document.write again, so re-add the styles
      patchMacPlayer();
      if (++tries > 40) clearInterval(timer);
    }, 250);

    document.addEventListener('DOMContentLoaded', function () {
      injectStyle();
      removeMatches(document);
      removeNavAds();
      patchMacPlayer();
    });
    window.addEventListener('load', function () {
      removeMatches(document);
      removeNavAds();
      patchMacPlayer();
    });
  }

  if (document.documentElement) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init);
  }
})();
