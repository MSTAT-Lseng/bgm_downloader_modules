// 黑猫动漫 (www.bmddm.com / m.bmddm.com) source module for BgmSourceParser.
//
// Flow:
//   search   GET  https://m.bmddm.com/s_all?kw=<keyword>   (server-rendered results)
//   episodes GET  https://m.bmddm.com/show/<id>.html       (six .movurl line lists)
//   video    GET  play page -> /time -> /playinfo -> hex-obfuscated token -> m3u8
//
// The play page loads an obfuscated `pck.js` that derives anti-automation cookies
// (`m2t`, `im`, `kr`, `k2`, `t2`) from server-issued `t1`/`k1` cookies and the
// current time. `parseVideo` reproduces that algorithm with `http` and then
// reverses the hex encoding of the `/playinfo` response to recover the stream.

var SITE_ORIGIN = "https://m.bmddm.com";

// Flutter/Android uses QuickJS + Dart `html`; iOS uses JavaScriptCore + SwiftSoup.
// Both expose env.runtime/env.htmlEngine only on Flutter, so these are false on iOS.
var IS_FLUTTER = env.runtime === "flutter";
var IS_DART_HTML = env.htmlEngine === "dart-html";

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function resolveUrl(candidate, base) {
  var value = String(candidate || "").trim();
  if (!value) return "";
  return url.resolve(value, base || SITE_ORIGIN + "/");
}

function isBlocked(ctx) {
  var head = String((ctx && ctx.html) || "").slice(0, 3000);
  return !!(ctx && (ctx.status === 403 || ctx.status === 429)) ||
    head.indexOf("系统安全验证") !== -1 ||
    head.indexOf("cf-challenge") !== -1 ||
    head.indexOf("Just a moment") !== -1;
}

function failSearchIfBlocked(ctx) {
  if (isBlocked(ctx)) {
    console.warn("parseSearch: blocked or challenged", { status: ctx.status, url: ctx.url });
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
  failSearchIfBlocked(ctx);
  if (ctx.status && ctx.status !== 200) {
    bgm.failSearch("搜索请求失败（HTTP " + ctx.status + "），请稍后重试。");
  }
  var head = String(ctx.html || "").slice(0, 3000);
  if (head.indexOf("请不要频繁操作") !== -1 || head.indexOf("操作太频繁") !== -1) {
    bgm.failSearch("搜索过于频繁，请稍等片刻后重试。");
  }

  var doc = html.parse(ctx.html, ctx.url);
  var results = [];
  var seen = {};

  // Mobile search results: <li class="item"> ... <a class="itemtext" href="/show/ID.html">.
  var mobileItems = doc.select("li.item a.itemtext[href*='/show/']");
  for (var i = 0; i < mobileItems.length; i++) {
    var link = mobileItems[i];
    var detailUrl = resolveUrl(link.attr("href"), ctx.url);
    var title = cleanText(link.text() || link.attr("title"));
    if (!detailUrl || !title || seen[detailUrl]) continue;
    seen[detailUrl] = true;
    results.push({ title: title, detailUrl: detailUrl });
  }

  // Desktop search results: .lpic li h2 a[href*='/show/'].
  if (!results.length) {
    var desktopItems = doc.select(".lpic li h2 a[href*='/show/'], .lpic li a[href*='/show/']");
    for (var j = 0; j < desktopItems.length; j++) {
      var dLink = desktopItems[j];
      var dUrl = resolveUrl(dLink.attr("href"), ctx.url);
      var dTitle = cleanText(dLink.text() || dLink.attr("title"));
      if (!dUrl || !dTitle || seen[dUrl]) continue;
      seen[dUrl] = true;
      results.push({ title: dTitle, detailUrl: dUrl });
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
  if (ctx.status && ctx.status !== 200) {
    throw new Error("详情页请求失败（HTTP " + ctx.status + "）");
  }

  var doc = html.parse(ctx.html, ctx.url);

  // Line names: <ul class="menu0" id="menu0"><li ...>播放Ⅰ</li>...</ul> inside #play_tabs.
  var tabEl = doc.selectFirst("#play_tabs ul.menu0 li") ? doc.selectFirst("#play_tabs ul.menu0") : doc.selectFirst("ul.menu0");
  var tabNames = [];
  if (tabEl) {
    var tabs = tabEl.select("li");
    for (var t = 0; t < tabs.length; t++) {
      var raw = cleanText(tabs[t].text());
      if (raw) tabNames.push(raw);
    }
  }

  // Each line's episode links live in a `.movurl` container under #play_tabs.
  var containers = doc.select("#play_tabs .movurl");
  if (!containers.length) containers = doc.select(".tabs .movurl");
  var lines = [];
  var seenLineKeys = {};

  for (var i = 0; i < containers.length; i++) {
    var box = containers[i];
    var links = box.select("a[href*='/play/']");
    var episodes = [];
    for (var j = 0; j < links.length; j++) {
      var playPageUrl = resolveUrl(links[j].attr("href"), ctx.url);
      // Prefer the anchor text ("第1集"); the title attribute is usually identical.
      var title = cleanText(links[j].text()) || cleanText(links[j].attr("title"));
      if (!playPageUrl || !title) continue;
      episodes.push({ title: title, playPageUrl: playPageUrl });
    }
    if (!episodes.length) continue;

    var name = tabNames[i] || ("线路 " + (lines.length + 1));
    var key = name + "|" + episodes[0].playPageUrl;
    if (seenLineKeys[key]) continue;
    seenLineKeys[key] = true;
    lines.push({ name: name, episodes: episodes });
  }

  if (lines.length) {
    console.info("parseEpisodes: done", {
      lineCount: lines.length,
      total: lines.reduce(function (sum, line) { return sum + line.episodes.length; }, 0)
    });
    return { lines: lines };
  }

  // Upcoming shows have no playable episodes yet.
  if (/尚未开播|敬请期待|未开播/.test(String(ctx.html || ""))) {
    console.warn("parseEpisodes: show has no episodes yet");
    throw new Error("该番剧尚未开播，暂无可用播放线路。");
  }

  console.warn("parseEpisodes: no structured lines, trying flat fallback");
  var all = doc.select("a[href*='/play/']");
  var flat = [];
  var seenUrl = {};
  for (var k = 0; k < all.length; k++) {
    var flatUrl = resolveUrl(all[k].attr("href"), ctx.url);
    var flatTitle = cleanText(all[k].text() || all[k].attr("title"));
    if (!flatUrl || !flatTitle || seenUrl[flatUrl]) continue;
    seenUrl[flatUrl] = true;
    flat.push({ title: flatTitle, playPageUrl: flatUrl });
  }
  console.info("parseEpisodes: done (flat fallback)", { count: flat.length });
  return flat;
}

// ---------------------------------------------------------------------------
// Stage 3: playable stream
// ---------------------------------------------------------------------------

// Parse the play URL from /playinfo: <aid>-<playindex>-<epindex>.html.
function parsePlayUrl(playPageUrl) {
  var match = String(playPageUrl || "").match(/\/play\/(\d+)-(\d+)-(\d+)(?:\.html)?/i);
  if (!match) return null;
  return { aid: match[1], playindex: match[2], epindex: match[3] };
}

// Read a cookie from the shared module cookie jar for the mobile host.
function readCookie(name) {
  var value = cookies.get(name, SITE_ORIGIN + "/");
  if (value === undefined || value === null || value === "") {
    value = cookies.get(name);
  }
  return value === undefined || value === null ? "" : String(value);
}

// Case-insensitive response header lookup. Flutter's dio lowercases header names
// (e.g. "set-cookie"), while iOS URLSession often preserves the server casing
// ("Set-Cookie"); `resp.header(name)` is the documented cross-platform API.
function responseHeader(resp, name) {
  if (!resp) return "";
  if (typeof resp.header === "function") {
    var viaMethod = resp.header(name);
    if (viaMethod !== undefined && viaMethod !== null && viaMethod !== "") return viaMethod;
  }
  var headers = resp.headers;
  if (!headers) return "";
  for (var key in headers) {
    if (!Object.prototype.hasOwnProperty.call(headers, key)) continue;
    if (String(key).toLowerCase() === String(name).toLowerCase()) {
      var value = headers[key];
      // Flutter joins multi-value headers with ", " and iOS combines them too.
      return value === undefined || value === null ? "" : value;
    }
  }
  return "";
}

// Read a cookie value from one or more Set-Cookie header values. Both runtimes
// may join multiple Set-Cookie lines with ", " (Flutter parses them before
// joining for the cookie store, but headers are still a joined string).
function getSetCookieValue(resp, name) {
  var header = responseHeader(resp, "set-cookie");
  if (!header) return "";
  var raw = Array.isArray(header) ? header.join(", ") : String(header);
  // Cookies may be joined with ", " by dio (Flutter) / URLSession (iOS), or
  // arrive as an array. Split only on commas followed by `name=`.
  var list = raw.split(/,\s*(?=[A-Za-z0-9_.-]+=)/);
  for (var i = 0; i < list.length; i++) {
    var parts = String(list[i]).split(";");
    for (var j = 0; j < parts.length; j++) {
      var part = parts[j].replace(/^\s+/, "");
      if (part.indexOf(name + "=") === 0) {
        return part.slice(name.length + 1).trim();
      }
    }
  }
  return "";
}

// Save a cookie into the shared jar and make sure subsequent http calls send it.
function saveCookie(name, value) {
  if (!name || value === undefined || value === null || value === "") return;
  try {
    cookies.set(name, String(value), {
      domain: "m.bmddm.com",
      path: "/"
    });
  } catch (e) {
    console.warn("saveCookie: failed", { name: name, error: String(e) });
  }
}

function refreshCookie(resp, name) {
  var v = getSetCookieValue(resp, name);
  if (v) saveCookie(name, v);
  return v || readCookie(name);
}

// Same as refreshCookie, but also accepts a plain `{ headers }` context view
// (used for ctx.headers, which has no `.header()` method).
function refreshCookieFromHeader(respView, name) {
  var v = getSetCookieValue(respView, name);
  if (v) saveCookie(name, v);
  return v || readCookie(name);
}

// Reimplementation of the pck.js anti-automation cookie algorithm.
// flags = (navigator.platform matches Windows ? 1 : 0) + (navigator.maxTouchPoints < 3 ? 1 : 0).
// We use flags=1, matching a desktop Chrome-like runtime and accepted by the server.
function makeAntiBotCookies(t1, serverSec, nowMs, flags) {
  var f = typeof flags === "number" ? flags : 1;
  var now = Number(nowMs);
  var server = Number(serverSec);
  var sec = Math.floor(now / 1000);

  // m2t: based on absolute client time, bucket-shifted by 17 + flags.
  var xm = sec >> (17 + f);
  var m2t = (xm * 17 + 189) * ((xm % 63) + 15);
  m2t = m2t * ((xm % 31) + 33);
  m2t = m2t * ((xm % 17) + 112);
  m2t = m2t * ((xm % 7) + 67) + 379;

  // im / kr: based on client time corrected by /time offset.
  var offset = server - now / 1000;
  var xi = Math.floor(now / 1000 + offset) >> (17 + f);
  var im = (((xi * 13 + 275) * (xi % 33 + 11)) * (xi % 17 + 3)) + 903;
  var xk = Math.floor(now / 1000 + offset) >> 7;
  var kr = (((xk * 13 + 275) * (xk % 33 + 11)) * (xk % 17 + 3)) + 903;

  // k2: derived from the t1 cookie issued when the play page was fetched.
  var n = Math.floor(Number(t1) / 1000) >> 5;
  var k2 = (n * (n % 255 + 3) + 27691) * ((n % 129) + 11) * ((n % 15) + 7) + n;

  return {
    m2t: String(m2t),
    im: String(im),
    kr: String(kr),
    k2: String(k2),
    t2: String(now)
  };
}

// Reverse the hex obfuscation used by /playinfo:
// each byte is shifted +0x943 + (remaining-1-index) mod 256, with bytes reversed.
function decodePlayinfoHex(text) {
  var hex = String(text || "").trim();
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return "";
  var bytes = hex.length / 2;
  var out = "";
  for (var i = 0; i < hex.length; i += 2) {
    var value = parseInt(hex.slice(i, i + 2), 16);
    var pos = i / 2;
    var chr = (value + 0x100000 - 0x943 - ((bytes - 1) - pos)) % 256;
    out = String.fromCharCode(chr) + out;
  }
  return out;
}

function parsePlayinfoPayload(text) {
  var raw = String(text || "").trim();
  if (!raw) return null;
  if (/^ipchk:/i.test(raw)) {
    return { error: raw };
  }
  var decoded = decodePlayinfoHex(raw);
  if (!decoded) return null;
  try {
    var data = JSON.parse(decoded);
    if (data && data.vurl) {
      return {
        url: resolveUrl(data.vurl, SITE_ORIGIN + "/"),
        playerPath: data.purl ? resolveUrl(data.purl, SITE_ORIGIN + "/") : "",
        inv: String(data.inv || "0")
      };
    }
  } catch (e) {
    console.warn("parsePlayinfoPayload: decode failed", { error: String(e), preview: decoded.slice(0, 80) });
  }
  return null;
}

// Read the stream URL from the site's ArtPlayer iframe page:
// `...artplayer/index.html?url=<m3u8>` (or the page's `q_url` / `url` field).
function extractPlainVurl(playerUrl, playerHtml) {
  var fromUrl = String(playerUrl || "").match(/[?&]url=([^&#]+)/i);
  if (fromUrl) {
    try {
      var candidate = decodeURIComponent(fromUrl[1]).trim();
      if (/^https?:\/\//i.test(candidate)) return candidate;
    } catch (e) { /* fall through */ }
  }
  var htmlText = String(playerHtml || "");
  var direct = htmlText.match(/["'](https?:\/\/[^"'\s]+\.(?:m3u8|mp4)(?:\?[^"'\s]*)?)["']/i);
  if (direct) return direct[1];
  return "";
}

function buildStreamHeaders(referer, userAgent) {
  var headers = { "User-Agent": userAgent || "" };
  if (referer) headers.Referer = referer;
  return headers;
}

function parseVideo(ctx) {
  console.info("parseVideo: start", {
    playPageUrl: ctx.playPageUrl,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  throwIfBlocked(ctx);
  if (ctx.status && ctx.status !== 200) {
    throw new Error("播放页请求失败（HTTP " + ctx.status + "）");
  }

  var playPageUrl = ctx.playPageUrl || ctx.url || "";
  var info = parsePlayUrl(playPageUrl);
  if (!info) {
    console.error("parseVideo: cannot parse aid/playindex/epindex", { playPageUrl: playPageUrl });
    throw new Error("无法从播放链接解析番剧 ID 与线路");
  }

  var referer = ctx.url || playPageUrl;
  var userAgent = ctx.userAgent || "";
  var uaHeader = userAgent ? { "User-Agent": userAgent } : {};

  // The play page itself already set t1/k1 into the shared cookie jar via
  // ctx.html fetch. Re-read them from ctx.headers case-insensitively (Flutter's
  // dio lowercases all header names), falling back to the shared cookie jar.
  var pageRespView = { headers: ctx.headers || {}, header: null };
  var t1 = refreshCookieFromHeader(pageRespView, "t1");
  var k1 = refreshCookieFromHeader(pageRespView, "k1");

  // /playinfo intermittently answers 403/404 depending on the edge node and
  // token timing; retry with freshly derived tokens (2 requests per attempt).
  var maxAttempts = 10;
  var lastError = "";

  for (var attempt = 0; attempt < maxAttempts; attempt++) {
    // Refresh the server-issued t1/k1 if we don't have them yet.
    if (!t1 || !k1) {
      var pageResp = http.get(playPageUrl, {
        headers: referer ? { Referer: referer, "User-Agent": userAgent } : uaHeader,
        encoding: "utf-8",
        timeout: 20,
        includeCookies: true,
        saveCookies: true
      });
      if (pageResp && pageResp.ok) {
        t1 = refreshCookie(pageResp, "t1") || t1;
        k1 = refreshCookie(pageResp, "k1") || k1;
      }
    }

    // /time returns the server's Unix seconds, used to align im/kr tokens.
    var timeResp = http.get(SITE_ORIGIN + "/time", {
      headers: {
        "User-Agent": userAgent,
        Referer: referer,
        Accept: "*/*"
      },
      encoding: "utf-8",
      timeout: 15,
      includeCookies: true,
      saveCookies: true
    });
    var serverSec = timeResp && timeResp.ok ? Number(String(timeResp.body || "").trim()) : NaN;
    if (!isFinite(serverSec)) {
      lastError = "无法获取站点时间";
      console.warn("parseVideo: /time failed", { status: timeResp ? timeResp.status : null });
      continue;
    }

    var now = Date.now();
    var tokens = makeAntiBotCookies(t1, serverSec, now, 1);
    tokens.t1 = String(t1);
    tokens.k1 = String(k1);
    saveCookie("t1", t1);
    saveCookie("k1", k1);
    saveCookie("m2t", tokens.m2t);
    saveCookie("im", tokens.im);
    saveCookie("kr", tokens.kr);
    saveCookie("k2", tokens.k2);
    saveCookie("t2", tokens.t2);

    var playinfoUrl = SITE_ORIGIN + "/playinfo?aid=" + encodeURIComponent(info.aid) +
      "&playindex=" + encodeURIComponent(info.playindex) +
      "&epindex=" + encodeURIComponent(info.epindex) +
      "&r=" + (Math.random());

    var piResp = http.get(playinfoUrl, {
      headers: {
        "User-Agent": userAgent,
        Referer: referer,
        Accept: "*/*",
        "X-Requested-With": "XMLHttpRequest"
      },
      encoding: "utf-8",
      timeout: 20,
      includeCookies: true,
      saveCookies: true
    });

    if (!piResp || !piResp.ok) {
      lastError = "播放接口请求失败（HTTP " + (piResp ? piResp.status : "无响应") + "）";
      console.warn("parseVideo: /playinfo HTTP failed", { attempt: attempt, status: piResp ? piResp.status : null });
      continue;
    }

    var parsed = parsePlayinfoPayload(piResp.body || "");
    if (parsed && parsed.url) {
      console.info("parseVideo: done", { url: parsed.url, attempt: attempt });
      return {
        url: parsed.url,
        headers: buildStreamHeaders(referer, userAgent)
      };
    }

    lastError = parsed && parsed.error ? parsed.error : "播放接口返回了空响应";
    console.warn("parseVideo: /playinfo did not return a stream", {
      attempt: attempt,
      status: piResp.status,
      bodyLength: piResp.body ? piResp.body.length : 0,
      bodyPreview: piResp.body ? piResp.body.slice(0, 80) : ""
    });

    if (parsed && parsed.error && /操作太频繁/.test(parsed.error)) {
      // Throttled: stop hammering and surface a readable message.
      throw new Error("站点提示操作太频繁，请稍后再试。");
    }

    // Retry with a new timestamp/token derivation.
  }

  // Final fallback: if the play page embeds a player URL directly, read Vurl from it.
  var doc = html.parse(ctx.html || "", referer);
  var iframe = doc.selectFirst("#m_hm_playfram[src], #hm_playfram[src], iframe[src*='player']") ||
    doc.selectFirst(".player iframe[src]");
  if (iframe && iframe.attr("src")) {
    var iframeUrl = resolveUrl(iframe.attr("src"), referer);
    var playerResp = http.get(iframeUrl, {
      headers: { "User-Agent": userAgent, Referer: referer },
      encoding: "utf-8",
      timeout: 20,
      includeCookies: true,
      saveCookies: true
    });
    if (playerResp && playerResp.ok) {
      var direct = extractPlainVurl(iframeUrl, playerResp.body || "");
      if (direct) {
        console.info("parseVideo: done via player fallback", { url: direct });
        return {
          url: direct,
          headers: buildStreamHeaders(referer, userAgent)
        };
      }
    }
  }

  console.error("parseVideo: failed", { url: playPageUrl, lastError: lastError });
  throw new Error(lastError || "未能解析出有效的播放地址");
}

module.exports = { parseSearch, parseEpisodes, parseVideo };
