// AGE动漫 WebView cleanup — injected at documentStart in every frame.
// Keeps the VIP player's encrypted resolver, iframe and scripts untouched.
(function () {
  "use strict";

  var STYLE_ATTR = "data-agedm-adblock";
  var BLOCKED = [
    "hm.baidu.com",
    "zhanzhang.toutiao.com",
    "sp0.baidu.com",
    "bdstatic.com/linksubmit",
    "pstatp.com/goofy/ttzz",
    "googletagmanager.com",
    "google-analytics.com",
    "doubleclick.net"
  ];
  var SELECTORS = [
    ".side-tools",
    ".foot_content_wrapper",
    ".modal",
    ".modal-backdrop",
    ".popup",
    ".float-ad",
    ".ad-container",
    ".adsbygoogle",
    "[class*='advert']",
    "[id*='popup']"
  ];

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
    if (tag !== "SCRIPT" && tag !== "IMG" && tag !== "IFRAME" && tag !== "LINK") return false;
    return isBlocked(node.getAttribute("src") || node.getAttribute("href") || "");
  }

  try {
    var append = Node.prototype.appendChild;
    Node.prototype.appendChild = function (child) {
      if (shouldDrop(child)) return child;
      return append.call(this, child);
    };
    var insert = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (child, ref) {
      if (shouldDrop(child)) return child;
      return insert.call(this, child, ref);
    };
  } catch (e) { /* DOM may not exist yet */ }

  function injectCss() {
    try {
      if (document.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = document.createElement("style");
      style.setAttribute(STYLE_ATTR, "1");
      style.textContent = [
        ".side-tools,.foot_content_wrapper{display:none!important}",
        ".modal,.modal-backdrop,.popup,.float-ad,.ad-container,.adsbygoogle,[class*='advert'],[id*='popup']{display:none!important}",
        "html,body{max-width:100%!important;overflow-x:hidden!important}"
      ].join("\n");
      (document.head || document.documentElement).appendChild(style);
    } catch (e) { /* ignore */ }
  }

  function removeAds() {
    var selector = SELECTORS.join(",");
    try {
      var nodes = document.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    } catch (e) { /* ignore */ }
  }

  injectCss();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { injectCss(); removeAds(); });
  } else {
    removeAds();
  }
})();
