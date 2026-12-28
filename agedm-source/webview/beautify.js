// AGE动漫 page polish — injected at documentEnd in every frame.
// Only changes presentation; never removes player/iframe nodes required by VIP parsing.
(function () {
  "use strict";

  var STYLE_ATTR = "data-agedm-beautify";
  function apply() {
    try {
      if (!document.querySelector("style[" + STYLE_ATTR + "]")) {
        var style = document.createElement("style");
        style.setAttribute(STYLE_ATTR, "1");
        style.textContent = [
          ".head_content_wrapper .search-form{max-width:100%!important}",
          ".body_content_wrapper,.container.xcontainer{max-width:100%!important}",
          ".video_play_wrapper,.video_play_wrapper .ratio,.video_play_wrapper iframe{width:100%!important;max-width:100%!important}",
          ".video_play_wrapper .ratio{aspect-ratio:16/9;height:auto!important;min-height:210px}",
          ".video_detail_info.desc{display:none!important}",
          ".video_list_box.recommend_list,.video_detail_wrapper:has(.video_list_box--bd){max-width:100%!important}",
          "body{padding-bottom:env(safe-area-inset-bottom,0)!important}"
        ].join("\n");
        (document.head || document.documentElement).appendChild(style);
      }
    } catch (e) { /* ignore */ }
  }
  apply();
  window.addEventListener("load", apply, { once: true });
})();
