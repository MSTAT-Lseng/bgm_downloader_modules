// dmbus.cc Page Streamlining Script — injectionTime: documentEnd
// Scope: All WebView stages (search / episodes / video)
//
// Page Optimizations:
//   1. Remove announcement pop-ups, QR codes, overlays, and error notifications (provides a secondary safeguard alongside adblock.js).
//   2. Hide the "Do not trust advertisements within the video" warning banner at the top of the playback page—it is merely visual clutter.
//   3. Streamline non-content sections—such as related recommendations, disclaimers, and footers—based on the specific page type.
//   4. Expand the main content area to fill the entire screen, removing the site's fixed 600px centered-layout constraint.
//   5. Adjust player dimensions for better fit on mobile devices in portrait orientation.
//   6. Block any remaining malicious redirect scripts and tracking scripts.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-dmbus-beautify';

  function hide(node) {
    if (!node) return;
    if (node.parentNode) node.parentNode.removeChild(node);
  }

  function hideAll(selector, root) {
    var nodes = (root || document).querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) hide(nodes[i]);
  }

  // Remove all ad/pop-up nodes (perform another cleanup during the 'beautify' phase to catch any added after 'documentStart')
  hideAll('#notice, #mask, #qrcode, .notice_box, .mask, #gbook_pop');
  hideAll('[id^="agtjlion"], [class^="agtjlion"], div[style*="opacity:0.01"]');
  hideAll('script[src*="8H3D5J2K0A"], script[src*="qiq15od"], script[src*="googletagmanager"]');

  var container = document.querySelector('.container');
  if (!container) return;

  var path = location.pathname || '';
  var isPlayPage = /^\/p\//.test(path);
  var isDetailPage = /^\/v\//.test(path);
  var isSearchPage = /^\/s/.test(path);

  // Playback page: Remove the warning banner "Caution: Do not trust the advertisements featured in the video"
  var kids = Array.prototype.slice.call(container.children);
  for (var i = 0; i < kids.length; i++) {
    var el = kids[i];
    var text = (el.textContent || '').trim();
    if (el.tagName === 'DIV' && !el.className && text.indexOf('请勿相信视频中广告') !== -1) {
      hide(el);
    }
  }

  // Related recommendations (.c_header section) and disclaimer (.footer section) — removed
  hideAll('.card > .c_header');
  hideAll('.card > .type_tab_li, .card > .type_tab_ul');
  hideAll('.card > .footer');
  hideAll('p.footer');

  // Playback/Details page: Retain the player, title, and episode list; footer has been cleared.
  // Search page: Retain result cards and pagination.

  var css = [
    'html,body{margin:0!important;padding:0!important;background:#222!important}',
    '.container{width:100%!important;max-width:none!important;margin:0!important;padding:0!important;}',
    '.header,.nav{display:flex!important;align-items:center;justify-content:space-between}',
    '.card{margin:8px!important;border-radius:6px!important;padding:10px!important}',
    // Player spans full width
    '.p_box{width:100%!important;height:auto!important;aspect-ratio:16/9!important;min-height:220px}',
    '.p_box iframe{width:100%!important;height:100%!important;border:0!important}',
    // Center the pagination
    '.pages{text-align:center!important}',
    // Fallback for cleared elements
    '#notice,#mask,#qrcode,.notice_box,.mask,#gbook_pop{display:none!important}',
    '[id^="agtjlion"],[class^="agtjlion"],div[style*="opacity:0.01"]{display:none!important}'
  ].join('\n');

  var style = document.createElement('style');
  style.setAttribute(STYLE_ATTR, '1');
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
})();
