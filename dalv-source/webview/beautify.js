// User script injected into sbdl.cc WebView fallback pages.
// Removes intrusive ads/popups, keeps the player and episode list clean.
(function () {
  var STYLE_ID = "__sbdl_beautify_style";
  function apply() {
    if (!document || !document.documentElement) return;
    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = [
        "body { overflow-x: hidden; }",
        ".modal, .popup, .float-ad, .ad-container, .adsbygoogle, iframe[src*='ad'],",
        "[class*='popup'], [class*='float-ad'], [class*='advert'], [id*='popup'] {",
        "  display: none !important;",
        "}",
        "#player, .player, video { max-width: 100%; }",
        ".mzadywapdbfoot, .footer-container, #friendlink {display: none !important }"
      ].join("\n");
      (document.head || document.documentElement).appendChild(style);
    }
    var selectors = [
      ".modal.show", ".popup", ".float-ad", ".ad-container", ".adsbygoogle",
      "[class*='advert']", "[id*='popup']"
    ];
    for (var i = 0; i < selectors.length; i++) {
      var nodes = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        if (nodes[j].style) nodes[j].style.display = "none";
      }
    }
  }
  apply();
  if (document.addEventListener) {
    document.addEventListener("DOMContentLoaded", apply, false);
  }
  if (window.MutationObserver) {
    var observer = new MutationObserver(function () { apply(); });
    observer.observe(document.documentElement || document, { childList: true, subtree: true });
  }
})();
