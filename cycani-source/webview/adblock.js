// cycani.org — documentStart script
// Purpose: pre-empt the site's app-download / device-gate overlays, kill tracking and
//          malicious redirect scripts early, and pre-seed localStorage dismiss flags.
// Runs in every WebView stage (search / episodes / video); system wraps it in an IIFE.

(function () {
  'use strict';

  var FLAG = 'data-cycani-clean';

  // Pre-dismiss known site notices. Safe even when localStorage is unavailable.
  function dismiss(key) {
    try { window.localStorage.setItem(key, 'dismissed'); } catch (e) { /* ignore */ }
  }
  dismiss('cycweb:ios-app-gate:v1');
  dismiss('cycweb:playback-troubleshooting-notice:v1');
  dismiss('cycweb:playback-troubleshooting-banner:v1');

  // Block obvious ad / tracking / redirect endpoints at the resource level.
  var BLOCK = [
    'googletagmanager', 'google-analytics', 'googlesyndication',
    'doubleclick', 'facebook.net', 'analytics.', 'umami', 'clarity.ms',
    'hm.baidu.com', 'cnzz.com', 'umeng.com', '友盟'
  ];
  function blocked(url) {
    if (!url) return false;
    var u = String(url).toLowerCase();
    for (var i = 0; i < BLOCK.length; i++) {
      if (u.indexOf(BLOCK[i]) !== -1) return true;
    }
    return false;
  }

  // documentStart: intercept <script> insertions as early as possible.
  var origAppend = Node.prototype.appendChild;
  Node.prototype.appendChild = function (child) {
    if (child && child.nodeType === 1) {
      if (child.tagName === 'SCRIPT' && blocked(child.src || child.getAttribute('src'))) {
        return child;
      }
      if (child.nodeType === 1 && blocked(child.getAttribute && child.getAttribute('href'))) {
        // allow normal links; only block script/link to tracking hosts
        if (child.tagName === 'LINK') return child;
      }
    }
    return origAppend.call(this, child);
  };

  // CSS injected at documentStart hides pop-ups before first paint.
  var css = [
    '[data-cycani-clean]{display:none!important}',
    '#cyc-ios-app-gate,[data-app-gate],[class*="app-gate"],[class*="download-app-float"]{display:none!important}',
    'div[style*="opacity:0.01"]{display:none!important}',
    'section[aria-label="广告"][data-slot="playback-adverts"]{display:none!important}'
  ].join('\n');
  try {
    var s = document.createElement('style');
    s.setAttribute(FLAG, '1');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  } catch (e) { /* documentElement may not exist yet; beautify.js will retry */ }
})();
