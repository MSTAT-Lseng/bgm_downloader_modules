// 黑猫动漫 (bmddm.com) page polish — injected at documentEnd in every frame.
// Keeps the player, episode list and navigation; hides non-content blocks and
// fits the mobile layout to the WebView width.
(function () {
  "use strict";

  var STYLE_ATTR = "data-heimao-beautify";

  function hideAll(selector) {
    if (!document.querySelectorAll) return;
    try {
      var nodes = document.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    } catch (e) { /* ignore */ }
  }

  function apply() {
    if (!document.documentElement) return;

    // Related / recommended anime blocks and footer, plus the empty ad placeholder.
    hideAll(".footer, .ft, .o, .report-on, .report_div");
    hideAll("script[src*='0jywfjylmjs.top'], script[src*='bdstatic.com/linksubmit'], script[src*='zhanzhang.baidu.com']");

    try {
      if (!document.querySelector("style[" + STYLE_ATTR + "]")) {
        var style = document.createElement("style");
        style.setAttribute(STYLE_ATTR, "1");
        style.textContent = [
          "html,body{max-width:100%!important;overflow-x:hidden!important}",
          ".head,.tit,.list,.tabs,.player,.play,.playbg{max-width:100%!important;box-sizing:border-box!important}",
          ".head .logo a,.head .logo span{font-size:18px!important}",
          ".head .nav a{display:inline-flex!important;align-items:center!important;justify-content:center!important}",
          ".head .nav #nav_fr_to_pc{display:none!important}",
          ".player,.bofang,.bofang iframe,.bofang video{width:100%!important;max-width:100%!important}",
          ".bofang{aspect-ratio:16/9!important;height:auto!important;min-height:188px!important;overflow:hidden!important}",
          ".bofang iframe{height:100%!important;display:block!important}",
          ".tit h1{font-size:17px!important;line-height:1.4!important;padding:8px 10px!important}",
          ".playbg{font-size:13px!important}",
          ".tabs-pp .menu0{display:flex!important;flex-wrap:nowrap!important;overflow-x:auto!important;-webkit-overflow-scrolling:touch!important;padding:6px 4px!important;gap:4px!important}",
          ".tabs-pp .menu0 li{flex:0 0 auto!important;white-space:nowrap!important;padding:5px 9px!important;border-radius:4px!important}",
          ".movurl ul{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(64px,1fr))!important;gap:6px!important;padding:8px!important;margin:0!important;max-height:none!important;overflow:visible!important;height:auto!important}",
          ".movurl ul li{display:block!important;margin:0!important;height:auto!important;line-height:1.4!important}",
          ".movurl ul li a{display:block!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;text-align:center!important;padding:6px 4px!important;border-radius:4px!important;font-size:13px!important;box-sizing:border-box!important}",
          ".footer{display:none!important}",
          "body{padding-bottom:env(safe-area-inset-bottom,0)!important}"
        ].join("\n");
        (document.head || document.documentElement).appendChild(style);
      }
    } catch (e) { /* ignore */ }
  }

  apply();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply);
  }
  window.addEventListener("load", apply, { once: true });
})();
