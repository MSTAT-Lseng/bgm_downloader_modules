// Runs inside the headless WKWebView for AGE动漫 VIP "西瓜" playback pages.
// The outer page embeds the encrypted yyds.wuzhoupai.com iframe. The resolver
// script inside that iframe performs the time-limited encrypted request and
// stores the final URL on `stray.url` (and `stray.ad.url`).
(function () {
  "use strict";

  var parser = window.__bgmParser || window.bgmParser;
  if (!parser) return;
  var args = parser.args || {};
  var iframeUrl = String(args.iframeUrl || "");
  var playPageUrl = String(args.playPageUrl || "");

  function isVipFrame() {
    if (parser.isMainFrame === true) return false;
    var href = String(location.href || "");
    if (href.indexOf("wuzhoupai.com") !== -1) return true;
    if (iframeUrl && parser.frameUrl && String(parser.frameUrl).indexOf("wuzhoupai.com") !== -1) return true;
    return false;
  }

  var started = Date.now();
  var deadline = started + 42000;
  var done = false;
  var isVip = isVipFrame();

  function resolve(url) {
    if (done || !url) return;
    var value = String(url).trim();
    if (!/^https?:\/\//i.test(value)) return;
    done = true;
    parser.resolveVideo({
      url: value,
      headers: {
        Referer: playPageUrl || location.href,
        "User-Agent": navigator.userAgent
      }
    });
  }

  function checkDocument() {
    if (done) return;

    // The resolver script is also injected into the wrapper page, but only the
    // VIP child frame is allowed to return the video result.
    if (!isVip) return;

    // VIP iframe: the resolver writes `stray.url` and `stray.ad.url`; the
    // reference player may instead expose an Artplayer instance or a video.
    try {
      if (typeof stray === "object" && stray) {
        if (stray.url && /^https?:\/\//i.test(String(stray.url))) resolve(stray.url);
        if (stray.ad && typeof stray.ad.url === "string") resolve(stray.ad.url);
      }
    } catch (e) { /* page can be mid-navigation */ }

    try {
      if (typeof art !== "undefined" && art && typeof art.url === "string") resolve(art.url);
    } catch (e) { /* ignore */ }

    try {
      var media = document.querySelector("video[src], video source[src]");
      if (media) resolve(media.getAttribute("src") || media.src);
    } catch (e) { /* ignore */ }

    // Give the encrypted resolver time to render its error instead of rejecting
    // while the player scripts are still booting.
    try {
      var err = document.querySelector("#error");
      if (err && /页面已过期|解析失败|不可播放/.test(err.textContent || "") && Date.now() - started > 8000) {
        parser.reject("AGE动漫 VIP 播放器返回：" + (err.textContent || "页面已过期，请刷新后重试！"));
      }
    } catch (e) { /* ignore */ }
  }

  var timer = setInterval(function () {
    if (done) {
      clearInterval(timer);
      return;
    }
    checkDocument();
    if (Date.now() > deadline) {
      clearInterval(timer);
      if (!done && isVip) parser.reject("AGE动漫 VIP 播放器解析超时");
    }
  }, 250);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", checkDocument, { once: true });
  } else {
    checkDocument();
  }
  window.addEventListener("load", checkDocument, { once: true });
})();
