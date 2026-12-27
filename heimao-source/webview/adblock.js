// 黑猫动漫 (bmddm.com) ad blocker — injected at documentStart in every frame.
// Removes third-party ad overlays, pop-unders and analytics/indexing scripts while
// leaving the site's own player loader (pck.js / hm_pck.js) untouched.
(function () {
  "use strict";

  var STYLE_ATTR = "data-heimao-adblock";

  // External hosts used by the site's popunders, ad iframes and analytics.
  var BLOCKED = [
    "ec766.com",
    "jyyir.com",
    "0jywfjylmjs.top",
    "safa88.com",
    "youandmerunfast.com",
    "2n57r.cc",
    "zz.bdstatic.com/linksubmit",
    "push.zhanzhang.baidu.com",
    "hm.baidu.com",
    "googletagmanager.com",
    "google-analytics.com",
    "doubleclick.net",
    "cnzz.com",
    "umeng.com"
  ];

  // Ad overlay nodes created by the site's obfuscated ad scripts.
  // "ANW" is a custom element used for fixed-position floating ads.
  var SELECTORS = [
    "anw",
    "anw[class]",
    ".NywPh_b",
    ".NywPh_c",
    ".float-ad",
    ".ad-container",
    ".adsbygoogle",
    "[class*='advert']",
    "[id*='popup']",
    "iframe[src*='ec766.com']",
    "iframe[src*='jyyir.com']",
    "iframe[src*='safa88.com']",
    "iframe[src*='youandmerunfast.com']",
    "div[style*='opacity:0.01']",
    "div[style*='opacity: 0.01']"
  ];
  var SELECTOR = SELECTORS.join(",");

  function isBlocked(url) {
    if (!url) return false;
    var value = String(url).toLowerCase();
    for (var i = 0; i < BLOCKED.length; i++) {
      if (value.indexOf(BLOCKED[i]) !== -1) return true;
    }
    return false;
  }

  function shouldDrop(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    if (tag === "SCRIPT" || tag === "IFRAME" || tag === "IMG" || tag === "LINK") {
      return isBlocked(node.getAttribute("src") || node.getAttribute("href") || "");
    }
    return false;
  }

  // Drop ad scripts/iframes at insertion time so they never fetch or execute.
  try {
    var append = Node.prototype.appendChild;
    Node.prototype.appendChild = function (child) {
      if (shouldDrop(child)) return child;
      return append.call(this, child);
    };
    var insertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (child, ref) {
      if (shouldDrop(child)) return child;
      return insertBefore.call(this, child, ref);
    };
  } catch (e) { /* DOM may not exist yet */ }

  function injectCss() {
    try {
      if (!document.documentElement) return;
      if (document.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = document.createElement("style");
      style.setAttribute(STYLE_ATTR, "1");
      style.textContent = [
        "anw,.NywPh_b,.NywPh_c,.float-ad,.ad-container,.adsbygoogle,[class*='advert'],[id*='popup']{display:none!important}",
        "iframe[src*='ec766.com'],iframe[src*='jyyir.com'],iframe[src*='safa88.com'],iframe[src*='youandmerunfast.com']{display:none!important}",
        "div[style*='opacity:0.01'],div[style*='opacity: 0.01']{display:none!important}",
        "html,body{max-width:100%!important;overflow-x:hidden!important}"
      ].join("\n");
      (document.head || document.documentElement).appendChild(style);
    } catch (e) { /* ignore */ }
  }

  function cleanup() {
    if (!document.documentElement) return;
    injectCss();
    try {
      var nodes = document.querySelectorAll(SELECTOR);
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    } catch (e) { /* ignore */ }
  }

  cleanup();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", cleanup);
  }
  window.addEventListener("load", cleanup, { once: true });
})();
