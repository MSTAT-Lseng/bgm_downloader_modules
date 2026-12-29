// Runs inside the headless WKWebView (iOS) / flutter_inappwebview (Android) for
// AGE动漫 VIP "西瓜" playback pages.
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
  var userAgent = String(args.userAgent || "");
  var IS_FLUTTER = args.runtime === "flutter";

  // On Android, AT_DOCUMENT_START scripts are injected into every frame
  // (AT_DOCUMENT_START ignores forMainFrameOnly; the parser wrapper enforces it
  // in JS), whereas AT_DOCUMENT_END runs in the main frame only. The parser
  // branch therefore requests documentStart + forMainFrameOnly:false, and this
  // guard keeps the wrapper page out of the timer/listener loop entirely.
  // Resolving from the frame that holds the result is also required on Flutter:
  // third-party frame origins are included in cookie sync-back only when they
  // trigger a top-level load or a window.__bgmParser.resolve* callback.
  if (parser.isMainFrame === true) return;

  // Re-evaluated on every tick: at documentStart an Android frame can still be
  // about:blank before its real (cross-origin) URL is committed.
  function isVipFrame() {
    if (parser.isMainFrame === true) return false;
    var href = String(location.href || "");
    if (href.indexOf("wuzhoupai.com") !== -1) return true;
    if (iframeUrl && String(parser.frameUrl || "").indexOf("wuzhoupai.com") !== -1) return true;
    return false;
  }

  var started = Date.now();
  var deadline = started + 42000;
  var done = false;
  var announced = false;

  function resolve(url) {
    if (done || !url) return;
    var value = String(url).trim();
    if (!/^https?:\/\//i.test(value)) return;
    done = true;
    // iOS uses the WKWebView UA (module UA). Flutter pins the headless WebView
    // UA explicitly, so prefer the identical value for the stream headers;
    // navigator.userAgent remains the fallback on both platforms.
    parser.resolveVideo({
      url: value,
      headers: {
        Referer: playPageUrl || location.href,
        "User-Agent": userAgent || navigator.userAgent
      }
    });
  }

  function checkDocument() {
    if (done) return;

    // The resolver script is also injected into the wrapper page, but only the
    // VIP child frame is allowed to return the video result.
    if (!isVipFrame()) return;

    if (IS_FLUTTER && !announced) {
      announced = true;
      console.info("AGE VIP: resolver frame ready", {
        frameUrl: String(parser.frameUrl || ""),
        runtime: "flutter"
      });
    }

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
      // Never reject from an unrelated frame: on Flutter a reject from a
      // third-party frame would not carry the VIP origin back to the cookie
      // sync-back step.
      if (!done && isVipFrame()) parser.reject("AGE动漫 VIP 播放器解析超时");
    }
  }, 250);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", checkDocument, { once: true });
  } else {
    checkDocument();
  }
  window.addEventListener("load", checkDocument, { once: true });
})();
