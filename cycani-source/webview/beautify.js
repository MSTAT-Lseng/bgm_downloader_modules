// cycani.org — documentEnd script
// Scope: all WebView stages (search / episodes / video).
//   1. Hide the app-download banner, device gates, and playback troubleshooting notices.
//   2. Remove the comment section and unrelated recommendations on the play page.
//   3. Keep the player, title, and episode list; expand the layout for mobile portrait.
//   4. Re-apply the localStorage dismiss flags in case the site rewrites them.

(function () {
  'use strict';

  var STYLE_ATTR = 'data-cycani-beautify';

  function dismiss(key) {
    try { window.localStorage.setItem(key, 'dismissed'); } catch (e) { /* ignore */ }
  }
  dismiss('cycweb:ios-app-gate:v1');
  dismiss('cycweb:playback-troubleshooting-notice:v1');
  dismiss('cycweb:playback-troubleshooting-banner:v1');

  function hideAll(selector, root) {
    var nodes = (root || document).querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.parentNode) n.parentNode.removeChild(n);
    }
  }

  // The fixed bottom-right "下载 APP" floating button and back-to-top button.
  hideAll('a[href*="mdl.cycity.pro"], a[href*="cycity.pro"]');
  hideAll('button[aria-label="回到顶部"]');
  // Various gate / notice overlays.
  hideAll('[data-cycani-clean], #cyc-ios-app-gate, [data-app-gate], [class*="app-gate"]');
  hideAll('div[style*="opacity:0.01"]');
  // Playback troubleshooting banner ("播放黑屏？播放失败？点我解决").
  var sections = document.querySelectorAll('main section, main div');
  for (var i = 0; i < sections.length; i++) {
    var el = sections[i];
    var text = (el.textContent || '').trim();
    if (text.indexOf('播放黑屏') !== -1 && text.length < 120) {
      if (el.parentNode) el.parentNode.removeChild(el);
    }
  }

  var path = location.pathname || '';
  var isPlayPage = path.indexOf('/play/') !== -1;

  // On the play page, drop the comment section to keep the screen focused.
  if (isPlayPage) {
    var headings = document.querySelectorAll('h2, h3, section > div');
    for (var h = 0; h < headings.length; h++) {
      var heading = headings[h];
      if ((heading.textContent || '').trim() === '番剧评论') {
        var container = heading.closest ? heading.closest('section') : heading.parentNode;
        if (container && container.parentNode) container.parentNode.removeChild(container);
        break;
      }
    }
  }

  var css = [
    'html,body{margin:0!important;padding:0!important}',
    'header.fixed{position:sticky!important;top:0!important}',
    'main{padding-top:0!important}',
    '.container{max-width:none!important;width:100%!important}',
    // Keep a comfortable single-column layout on phones; the site's lg breakpoint
    // places the episode list beside the player on wider screens.
    '.cyc-artplayer-shell,.player-shell{width:100%!important;aspect-ratio:16/9!important;min-height:220px}',
    '.cyc-artplayer-shell video,.player-shell video{width:100%!important;height:100%!important;object-fit:contain!important;background:#000}',
    '[data-slot="playback-adverts"]{display:none!important}',
    'a[href="https://mdl.cycity.pro/"]{display:none!important}'
  ].join('\n');

  var style = document.createElement('style');
  style.setAttribute(STYLE_ATTR, '1');
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
})();
