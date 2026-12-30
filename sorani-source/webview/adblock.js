(function () {
  "use strict";

  var BLOCKED = [
    "analytics.sorani.mom",
    "googletagmanager.com",
    "google-analytics.com",
    "doubleclick.net"
  ];

  var SELECTORS = [
    ".sponsor-membership-card",
    ".header-publish-banner",
    ".adsbygoogle",
    "iframe[src*='analytics.sorani.mom']"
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

  function cleanup() {
    if (!document.documentElement) return;
    try {
      if (!document.querySelector("style[data-sorani-adblock]")) {
        var style = document.createElement("style");
        style.setAttribute("data-sorani-adblock", "1");
        style.textContent = SELECTOR + "{display:none!important}";
        (document.head || document.documentElement).appendChild(style);
      }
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
