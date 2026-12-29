// AGE动漫 (agedm.io) source module for BgmSourceParser.
// Search and episode pages are server-rendered. Non-VIP player pages embed a
// plain m3u8 URL, while the VIP "西瓜" line resolves its URL through an
// encrypted, time-limited WebView player. Only that line uses headless WebView,
// which requires parser 1.0.1 or newer; parser 1.0.0 omits the VIP line.

const IS_FLUTTER = env.runtime === "flutter";
const IS_DART_HTML = env.htmlEngine === "dart-html";

const SITE_ORIGIN = "https://www.agedm.io";
const VIP_HOST_MARKER = "yyds.wuzhoupai.com";
const STANDARD_HOST_MARKER = "m3u8.wuzhoupai.com";
const VIP_UNAVAILABLE_MESSAGE = "当前解析器不支持 VIP 线路解析，请升级应用或选择其他线路。";
const FLUTTER_HEADLESS_UNAVAILABLE_MESSAGE = "VIP 线路暂时无法启动无头浏览器，请返回应用前台后重试，或选择其他线路。";

function parserVersionParts() {
  const match = String(env.parserVersion || "").match(/^(\d+)\.(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [];
}

function supportsHeadlessWebView() {
  const parts = parserVersionParts();
  if (!parts.length) return false;
  return parts[0] > 1 || (parts[0] === 1 && (parts[1] > 0 || parts[2] > 0));
}

// Missing version metadata is treated as an unknown parser: reporting 1.0.1+
// capabilities on an unknown runtime would call APIs it may not implement.
const SUPPORTS_VIP_LINE = supportsHeadlessWebView();
const SKIP_VIP_LINE = !SUPPORTS_VIP_LINE;

function isVipLineName(name) {
  return /^VIP\b|\bVIP$/i.test(String(name || "")) ||
    String(name || "").indexOf("西瓜") !== -1;
}

function isVipEpisode(episode) {
  return isVipPlayPage(episode && episode.playPageUrl);
}

function isVipPane(paneId, name, isBadgePane, episodes) {
  return isBadgePane || isVipLineName(name) ||
    String(paneId).indexOf("playlist-source-xigua") !== -1 ||
    episodes.every(isVipEpisode);
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function resolveUrl(candidate, base) {
  const value = String(candidate || "").trim();
  if (!value) return "";
  const resolved = url.resolve(value, base || SITE_ORIGIN + "/");
  // The site returns absolute http:// detail/play links, which iOS ATS blocks.
  return resolved.replace(
    /^http:\/\/((?:[^/?#]+\.)*agedm\.io)(?=[/:?#]|$)/i,
    "https://$1"
  );
}

// Flutter's DartHTMLBridgeSession returns script text through html(), while
// SwiftSoup returns it through data(). Keep each platform on its native path.
function readScriptContent(scriptEl) {
  if (!scriptEl) return "";
  if (IS_FLUTTER && IS_DART_HTML) {
    const htmlText = scriptEl.html();
    if (htmlText) return htmlText;
  }
  return scriptEl.data() || "";
}

function isChallengePage(text) {
  const s = String(text || "");
  return s.indexOf("系统安全验证") !== -1 ||
    s.indexOf("mac_verify") !== -1 ||
    s.indexOf("cf-challenge") !== -1 ||
    s.indexOf("Just a moment") !== -1;
}

function isBlocked(ctx) {
  return ctx.status === 403 || ctx.status === 429 || isChallengePage(ctx.html);
}

function failSearchIfBlocked(ctx) {
  if (ctx.status === 403 || ctx.status === 429 || isChallengePage(ctx.html)) {
    console.warn("request blocked or challenged", { status: ctx.status, url: ctx.url });
    bgm.failSearch("站点暂时限制了访问，请稍后重试。");
  }
}

function throwIfBlocked(ctx) {
  if (isBlocked(ctx)) {
    console.warn("request blocked or challenged", { status: ctx.status, url: ctx.url });
    throw new Error("站点暂时限制了访问，请稍后重试。");
  }
}

// ---------------------------------------------------------------------------
// Stage 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  console.info("parseSearch: start", {
    keyword: ctx.keyword,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  if (isBlocked(ctx)) {
    failSearchIfBlocked(ctx);
  }
  if (ctx.status && ctx.status !== 200) {
    bgm.failSearch("搜索请求失败（HTTP " + ctx.status + "），请稍后重试。");
  }
  if (/请不要频繁操作|搜索时间间隔/.test((ctx.html || "").slice(0, 3000))) {
    bgm.failSearch("搜索过于频繁，请稍等片刻重试。");
  }

  const doc = html.parse(ctx.html, ctx.url);
  const cards = doc.select("#cata_video_list .cata_video_item, .cata_video_item");
  const results = [];
  const seen = {};

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const link = card.selectFirst(".card-title a[href*='/detail/'], a[href*='/detail/']") ||
      card.selectFirst("a[href*='/play/']");
    if (!link) continue;

    const title = cleanText(
      link.text() ||
      link.attr("title") ||
      (link.selectFirst("img[alt]") ? link.selectFirst("img[alt]").attr("alt") : "")
    );
    if (!title) continue;

    const detailUrl = resolveUrl(link.attr("href"), ctx.url);
    if (!detailUrl || seen[detailUrl]) continue;
    seen[detailUrl] = true;
    results.push({ title: title, detailUrl: detailUrl });
  }

  // Older layouts render simple detail links without the card wrapper.
  if (!results.length) {
    const all = doc.select("#search_results_wrapper a[href*='/detail/']");
    for (let i = 0; i < all.length; i++) {
      const href = all[i].attr("href");
      const detailUrl = resolveUrl(href, ctx.url);
      const title = cleanText(all[i].text() || all[i].attr("title"));
      if (!detailUrl || !title || seen[detailUrl]) continue;
      seen[detailUrl] = true;
      results.push({ title: title, detailUrl: detailUrl });
    }
  }

  console.info("parseSearch: done", { count: results.length });
  return results;
}

// ---------------------------------------------------------------------------
// Stage 2: playback lines and episodes
// ---------------------------------------------------------------------------
function parseEpisodes(ctx) {
  console.info("parseEpisodes: start", {
    detailUrl: ctx.detailUrl,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  throwIfBlocked(ctx);

  const doc = html.parse(ctx.html, ctx.url);
  const lineTabs = doc.select(".video_detail_playlist_wrapper button[data-bs-target]");
  const panes = doc.select(".video_detail_playlist_wrapper .tab-content .tab-pane");
  const nameByPane = {};
  const badgePanes = {};

  for (let i = 0; i < lineTabs.length; i++) {
    const target = (lineTabs[i].attr("data-bs-target") || "").replace(/^#/, "");
    if (!target) continue;
    const badge = lineTabs[i].selectFirst(".badge");
    const rawName = cleanText(lineTabs[i].text()).replace(/^VIP\s*/i, "").replace(/\s*VIP$/i, "");
    nameByPane[target] = (badge ? "VIP " : "") + rawName;
    if (badge) badgePanes[target] = true;
  }

  if (SKIP_VIP_LINE) {
    console.info("parseEpisodes: omitting VIP lines without headless WebView support", {
      parserVersion: env.parserVersion || "unknown"
    });
  }

  const lines = [];
  const seenLines = {};
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i];
    const paneId = pane.attr("id") || "";
    const links = pane.select("a.video_detail_spisode_link[href*='/play/'], a[href*='/play/']");
    const episodes = [];
    for (let j = 0; j < links.length; j++) {
      const href = links[j].attr("href");
      const playPageUrl = resolveUrl(href, ctx.url);
      const title = cleanText(links[j].text());
      if (!playPageUrl || !title) continue;
      episodes.push({ title: title, playPageUrl: playPageUrl });
    }
    if (!episodes.length) continue;

    const fallbackName = "线路 " + (lines.length + 1);
    const name = nameByPane[paneId] || fallbackName;
    if (SKIP_VIP_LINE && isVipPane(paneId, name, badgePanes[paneId], episodes)) continue;
    const dedupeKey = name + "|" + episodes[0].playPageUrl;
    if (seenLines[dedupeKey]) continue;
    seenLines[dedupeKey] = true;
    lines.push({ name: name, episodes: episodes });
  }

  if (!lines.length) {
    const all = doc.select("a.video_detail_spisode_link[href*='/play/']");
    const flat = [];
    for (let i = 0; i < all.length; i++) {
      const playPageUrl = resolveUrl(all[i].attr("href"), ctx.url);
      const title = cleanText(all[i].text());
      if (!playPageUrl || !title || (SKIP_VIP_LINE && isVipPlayPage(playPageUrl))) continue;
      flat.push({ title: title, playPageUrl: playPageUrl });
    }
    console.info("parseEpisodes: done (flat fallback)", { count: flat.length });
    return flat;
  }

  console.info("parseEpisodes: done", {
    lineCount: lines.length,
    total: lines.reduce(function (sum, line) { return sum + line.episodes.length; }, 0)
  });
  return { lines: lines };
}

// ---------------------------------------------------------------------------
// Stage 3: playable stream
// ---------------------------------------------------------------------------
function extractIframeSource(ctx) {
  const doc = html.parse(ctx.html, ctx.url);
  const iframe = doc.selectFirst("#iframeForVideo[src]") ||
    doc.selectFirst(".video_play_wrapper iframe[src]") ||
    doc.selectFirst("iframe[src]");
  if (!iframe) return "";
  return resolveUrl(iframe.attr("src"), ctx.url);
}

function extractPlainVurl(playerHtml) {
  const match = String(playerHtml || "").match(/var\s+Vurl\s*=\s*["']([^"']+)["']/i) ||
    String(playerHtml || "").match(/\bVurl\s*=\s*["']([^"']+)["']/i);
  if (!match) return "";
  const value = match[1].trim();
  if (!/^https?:\/\//i.test(value)) return "";
  return value;
}

function isYydsHost(playerUrl) {
  return String(playerUrl || "").toLowerCase().indexOf(VIP_HOST_MARKER) !== -1;
}

function isVipPlayPage(playPageUrl) {
  return /\/play\/\d+\/1\/\d+(?:[/?#]|$)/i.test(String(playPageUrl || ""));
}

// A parser without headless WebView support may still reach parseVideo through
// a saved play page. Keep the VIP line out of the native result there as well.
function isVipVideoContext(ctx) {
  return SKIP_VIP_LINE && (isVipPlayPage(ctx.url) || isVipPlayPage(ctx.playPageUrl));
}

function isStandardPlayer(playerUrl) {
  return String(playerUrl || "").toLowerCase().indexOf(STANDARD_HOST_MARKER) !== -1;
}

function looksEncryptedPlayer(playerHtml) {
  return /khd_play_age_unzip|PlayConfig|data-bs-target=["']#playlist-source-xigua/i.test(String(playerHtml || ""));
}

function buildStreamHeaders(streamUrl, referer, userAgent) {
  const headers = { "User-Agent": userAgent || "" };
  if (referer) headers.Referer = referer;
  return headers;
}

// iOS uses WKWebView, Flutter/Android uses flutter_inappwebview 6.1.5. The
// requestHeadlessWebView API, authorization persistence rules, bgm.stage /
// bgm.headless helpers and window.__bgmParser contract are identical, but the
// underlying WebView differs (see SOURCE_MODULE_FLUTTER_DIFFERENCES.md §6).
// Every workaround below is gated by IS_FLUTTER so the Swift/WKWebView path
// keeps its original request options, args and messages untouched.
function headlessOptions(ctx, iframeUrl) {
  const options = {
    stage: "video",
    contract: bgm.headless.contractFor("video"),
    url: ctx.url,
    args: {
      playPageUrl: ctx.url,
      iframeUrl: iframeUrl
    },
    timeout: 45,
    scriptPath: "webview/vip-resolve.js"
  };
  if (!IS_FLUTTER) return options;

  options.args.runtime = "flutter";

  // Pin the WebView identity on Android to the effective (desktop) module UA:
  // a mobile identity makes the site switch to m.agedm.io, whose encrypted
  // parser the VIP resolver cannot handle. Pass the same value via args to the
  // resolved stream headers. iOS keeps inheriting its WKWebView/module UA.
  options.userAgent = ctx.userAgent || env.userAgent;
  options.args.userAgent = options.userAgent;

  // Android forwards POST through WebView.postUrl(), which ignores custom HTTP
  // headers, while GET keeps them. Pin the inherited video-stage request to a
  // GET instead of relying on stage defaults; headers stay inherited (the
  // per-option defaults still apply), so Referer / User-Agent are unchanged.
  options.method = "GET";

  // AT_DOCUMENT_END runs only in the main frame on Android (onPageFinished),
  // whereas AT_DOCUMENT_START scripts are injected into every frame and the
  // parser wrapper enforces forMainFrameOnly in JS. The VIP result lives in a
  // cross-origin <iframe>, so ask for documentStart/all-frames injection and
  // let webview/vip-resolve.js apply the isMainFrame guard itself.
  options.injectionTime = "documentStart";
  options.forMainFrameOnly = false;

  // Flutter's default authorization presenter (GlassDialog via
  // SourceHeadlessWebViewHost.navigatorKey) returns "unavailable" without
  // persisting when no overlay context is mounted; "denied" is a real,
  // persisted user decision. Log the distinction here and let the caller
  // report it so the original JS can continue its documented fallback path.
  options.onDenied = function (result) {
    console.warn("parseVideo: headless WebView not approved", {
      status: result && result.status,
      runtime: env.runtime
    });
  };
  return options;
}

function resolveVipWithHeadlessWebView(ctx, iframeUrl) {
  if (!SUPPORTS_VIP_LINE) {
    console.info("parseVideo: headless WebView unavailable", {
      parserVersion: env.parserVersion || "unknown"
    });
    throw new Error(VIP_UNAVAILABLE_MESSAGE);
  }

  const res = bgm.requestHeadlessWebView(headlessOptions(ctx, iframeUrl));

  if (!res.approved) {
    // "unavailable" means the Flutter GlassDialog could not be presented: no
    // prompt was shown, so no authorization was persisted. Ask for a foreground
    // retry instead of telling the user to change a decision they never made.
    // iOS keeps the original wording.
    if (IS_FLUTTER && res && res.status === "unavailable") {
      throw new Error(FLUTTER_HEADLESS_UNAVAILABLE_MESSAGE);
    }
    throw new Error("VIP 线路需要授权无头浏览器，请允许后重试。");
  }
  // Approved calls terminate the original script synchronously.
  return "";
}

function parseVideo(ctx) {
  console.info("parseVideo: start", {
    playPageUrl: ctx.playPageUrl,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  throwIfBlocked(ctx);

  if (isVipVideoContext(ctx)) {
    console.info("parseVideo: skipping VIP line without headless WebView support", {
      parserVersion: env.parserVersion || "unknown"
    });
    throw new Error(VIP_UNAVAILABLE_MESSAGE);
  }

  const iframeUrl = extractIframeSource(ctx);
  if (!iframeUrl) {
    console.error("parseVideo: player iframe not found", { url: ctx.url });
    throw new Error("未找到播放器 iframe");
  }
  console.info("parseVideo: player iframe", { iframeUrl: iframeUrl });

  // VIP "西瓜" line: the player page is an obfuscated, encrypted resolver that
  // must execute in a real browser. Let the WebView render the normal player
  // page and read the resolved URL from its iframe.
  if (isYydsHost(iframeUrl) || isVipPlayPage(ctx.url)) {
    return resolveVipWithHeadlessWebView(ctx, iframeUrl);
  }

  // Standard lines: fetch the player iframe page with the built-in HTTP client
  // and read its unencrypted `var Vurl = "https://...m3u8"` configuration.
  const playerResp = http.get(iframeUrl, {
    headers: {
      Referer: ctx.url,
      "User-Agent": ctx.userAgent
    },
    encoding: "utf-8",
    timeout: 20,
    includeCookies: true,
    saveCookies: true
  });
  if (!playerResp || !playerResp.body) {
    throw new Error("播放器页面请求失败");
  }
  const streamUrl = extractPlainVurl(playerResp.body);
  if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) {
    if (looksEncryptedPlayer(playerResp.body)) {
      return resolveVipWithHeadlessWebView(ctx, iframeUrl);
    }
    console.error("parseVideo: plain Vurl not found", {
      iframeUrl: iframeUrl,
      isStandardPlayer: isStandardPlayer(iframeUrl),
      bodyLength: playerResp.body.length
    });
    throw new Error("未能在播放器页面中找到视频地址");
  }

  console.info("parseVideo: done", { url: streamUrl });
  return {
    url: streamUrl,
    headers: buildStreamHeaders(streamUrl, ctx.url, ctx.userAgent)
  };
}

module.exports = { parseSearch, parseEpisodes, parseVideo };
