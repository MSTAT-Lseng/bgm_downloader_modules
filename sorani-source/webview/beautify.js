// 青空次元 playback WebView polish — runs at documentEnd in the video stage.
// Keeps the player, header login button and episode selector intact while
// hiding promotional/recommendation blocks and fitting mobile widths.
(function () {
  "use strict";

  var STYLE_ATTR = "data-sorani-beautify";

  function apply() {
    try {
      if (!document.documentElement || document.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = document.createElement("style");
      style.setAttribute(STYLE_ATTR, "1");
      style.textContent = [
        "html,body{max-width:100%!important;overflow-x:hidden!important}",
        ".sponsor-membership-card,.header-publish-banner,.related-content-swiper{display:none!important}",
        ".episode-tabbar{gap:1.25rem!important;padding:8px 12px!important;max-width:100%!important;overflow-x:auto!important}",
        ".episode-order-grid{grid-template-columns:repeat(auto-fill,minmax(64px,1fr))!important;gap:8px!important;max-height:none!important}",
        ".episode-scroll-panel{max-height:36vh!important;overflow-y:auto!important}",
        "video{width:100%!important;max-width:100%!important}"
      ].join("\n");
      (document.head || document.documentElement).appendChild(style);
    } catch (e) { /* ignore */ }
  }

  apply();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply);
  }
  window.addEventListener("load", apply, { once: true });
})();
