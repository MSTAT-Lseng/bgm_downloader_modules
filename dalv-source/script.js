// sbdl.cc source module parser (BgmSourceParser 1.0.0)
// Flow:
//   search  -> https://www.sbdl.cc/index.php/vod/search.html?wd=...
//   detail  -> /index.php/vod/detail/id/....html  (play line tabs + episode links)
//   play    -> /index.php/vod/play/id/.../sid/../nid/...html
//              inline `var player_aaaa={...}` gives an encrypted token
//              POST https://dm.sbdl.cc/api.php  { url: token }
//              AES-128-CBC decrypt the returned ciphertext -> direct media URL

const IS_FLUTTER = env.runtime === "flutter";
const IS_DART_HTML = env.htmlEngine === "dart-html";

const aes = require("./utils/aes");

const DM_API = "https://dm.sbdl.cc/api.php";
const DM_REFERER = "https://dm.sbdl.cc/";
const AES_KEY = "p9sBvL2gJkR5tWcX";
const AES_IV = "hZ3kM7fD8qR1wEaV";

function isGuardHtml(text) {
  const s = String(text || "");
  return s.indexOf("系统安全验证") !== -1 ||
         s.indexOf("mac_verify") !== -1 ||
         s.indexOf("verify_check") !== -1 ||
         s.indexOf("captcha-form") !== -1;
}

function isRateLimitRequest(text) {
  const s = String(text || "");
  return s.indexOf("要频繁操作，搜索时间间隔") !== -1;
}

function requireVerificationIfNeeded(ctx) {
  if (ctx.status === 403 || ctx.status === 429 || isGuardHtml(ctx.html)) {
    bgm.invalidateCookiesAndRequireVerification("sbdl.cc 需要完成人机验证，请验证后重试");
  }
}

function cleanText(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Stage 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  requireVerificationIfNeeded(ctx);
  if (isRateLimitRequest(ctx.html)) {
    console.warn("[parseSearch] page head contains rate-limit notice, treating as search too frequent");
    bgm.failSearch("搜索过于频繁，请稍等 5 秒重试。");
  }
  const doc = html.parse(ctx.html, ctx.url);
  const links = doc.select('a[href*="/vod/detail/"]');
  const items = [];
  for (let i = 0; i < links.length; i++) {
    const a = links[i];
    const detailUrl = a.absUrl("href") || a.attr("href");
    if (!detailUrl) continue;

    let title = "";
    const titleEl = a.selectFirst(".content-card .card-info .info-title-box .title") ||
                    a.selectFirst(".title") ||
                    a.selectFirst("img[alt]");
    if (titleEl) {
      title = cleanText(titleEl.hasAttr("alt") ? titleEl.attr("alt") : titleEl.text());
    }
    if (!title) title = cleanText(a.text());
    if (!title) continue;

    items.push({ title: title, detailUrl: detailUrl });
  }
  console.info("parseSearch: items", items.length);
  return items;
}

// ---------------------------------------------------------------------------
// Stage 2: episode list
// ---------------------------------------------------------------------------
function parseEpisodes(ctx) {
  requireVerificationIfNeeded(ctx);
  const doc = html.parse(ctx.html, ctx.url);

  // Line tabs: <a href="#playlist2" class="swiper-slide-text">...</a>
  const tabLinks = doc.select('.player_name a[href^="#playlist"], .swiper-slide-text[href^="#playlist"], a[href^="#playlist"]');
  const groups = [];
  const seenIds = {};

  for (let i = 0; i < tabLinks.length; i++) {
    const tab = tabLinks[i];
    const href = tab.attr("href") || "";
    const groupId = href.replace(/^#/, "");
    if (!groupId || seenIds[groupId]) continue;
    seenIds[groupId] = true;

    const groupName = cleanText(tab.text()) || ("列表 " + (groups.length + 1));
    const pane = doc.selectFirst("#" + groupId) || doc.selectFirst('div.tab-pane.lists-box#' + groupId);
    if (!pane) continue;

    const episodeLinks = pane.select('a[href*="/vod/play/"]');
    const episodes = [];
    for (let j = 0; j < episodeLinks.length; j++) {
      const el = episodeLinks[j];
      const playPageUrl = el.absUrl("href") || el.attr("href");
      if (!playPageUrl) continue;
      const title = cleanText(el.text()) || ("第" + (j + 1) + "集");
      episodes.push({ title: title, playPageUrl: playPageUrl });
    }
    if (episodes.length) groups.push({ name: groupName, episodes: episodes });
  }

  // Some detail pages render episodes without tab links.
  if (!groups.length) {
    const allLinks = doc.select('a[href*="/vod/play/"]');
    const episodes = [];
    for (let i = 0; i < allLinks.length; i++) {
      const el = allLinks[i];
      const playPageUrl = el.absUrl("href") || el.attr("href");
      if (!playPageUrl) continue;
      episodes.push({
        title: cleanText(el.text()) || ("第" + (i + 1) + "集"),
        playPageUrl: playPageUrl
      });
    }
    if (episodes.length) groups.push({ name: "正片", episodes: episodes });
  }

  console.info("parseEpisodes: groups", groups.length);
  return { groups: groups };
}

// ---------------------------------------------------------------------------
// Stage 3: playable stream
// ---------------------------------------------------------------------------
function extractPlayerData(code) {
  const marker = "player_aaaa";
  let pos = 0;
  while ((pos = String(code || "").indexOf(marker, pos)) !== -1) {
    const eq = String(code).indexOf("=", pos + marker.length);
    const start = eq !== -1 ? String(code).indexOf("{", eq) : -1;
    if (start === -1) { pos += marker.length; continue; }
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < String(code).length; i++) {
      const c = String(code).charAt(i);
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          try {
            const data = JSON.parse(String(code).slice(start, i + 1));
            if (data && typeof data === "object") return data;
          } catch (e) { /* try next occurrence */ }
          break;
        }
      }
    }
    pos += marker.length;
  }
  return null;
}

// Flutter's DartHTMLBridgeSession returns script text through html(), while
// SwiftSoup returns it through data(). Keep each platform on its native path.
function readScriptContent(scriptEl) {
  if (IS_FLUTTER && IS_DART_HTML) {
    if (!scriptEl) return "";
    const htmlText = scriptEl.html();
    if (htmlText) return htmlText;
    return scriptEl.data() || "";
  }
  return scriptEl.data();
}

function stripPkcs7(bytes) {
  if (!bytes.length) return bytes;
  const pad = bytes[bytes.length - 1];
  if (pad >= 1 && pad <= 16 && pad <= bytes.length) return bytes.slice(0, bytes.length - pad);
  return bytes;
}

function decryptResponse(ciphertext) {
  const cipherBytes = aes.base64ToBytes(ciphertext);
  const plainBytes = aes.aesCbcDecrypt(cipherBytes, aes.utf8Bytes(AES_KEY), aes.utf8Bytes(AES_IV));
  let value = aes.bytesToUtf8(stripPkcs7(plainBytes)).trim();
  // The decrypted payload may itself be a JSON object.
  if (value.charAt(0) === "{") {
    try {
      const obj = JSON.parse(value);
      if (obj && obj.url) value = String(obj.url);
      else if (obj && obj.link) value = String(obj.link);
    } catch (e) { /* keep raw value */ }
  }
  return value;
}

// Build the response headers handed back to the player.
// groupvideo.photo.qq.com and douyinvod.com serve the stream only when no Referer is sent, so drop it for those hosts.
function buildResultHeaders(playUrl, referer, userAgent) {
  var headers = { "User-Agent": userAgent };
  var hostMatch = String(playUrl).match(/^https?:\/\/([^\/:?#]+)/i);
  var host = hostMatch ? hostMatch[1].toLowerCase() : "";
  if (host.indexOf("groupvideo.photo.qq.com") === -1 && host.indexOf("douyinvod.com") === -1) {
    headers.Referer = referer;
  }
  console.debug("buildResultHeaders: host", host, "hasReferer", !!headers.Referer);
  return headers;
}

function parseVideo(ctx) {
  requireVerificationIfNeeded(ctx);

  const doc = html.parse(ctx.html, ctx.url);
  const scripts = doc.select("script");
  let data = null;
  for (let i = 0; i < scripts.length; i++) {
    data = extractPlayerData(readScriptContent(scripts[i]));
    if (data) break;
  }
  if (!data) data = extractPlayerData(ctx.html || "");
  if (!data || !data.url) {
    console.error("parseVideo: player_aaaa not found", { url: ctx.url });
    throw new Error("未找到 sbdl.cc 播放器配置");
  }

  let token = String(data.url);
  // encrypt:1 => percent-encoded payload (decodeURIComponent, not codec.urlDecode which turns + into space)
  if (String(data.encrypt) === "1" || /%[0-9A-Fa-f]{2}/.test(token)) {
    try { token = decodeURIComponent(token); } catch (e) { /* keep raw */ }
  }
  if (!token) throw new Error("sbdl.cc 播放器 token 为空");

  // Direct stream URLs occasionally appear in player_aaaa.
  if (/^https?:\/\//i.test(token)) {
    return { url: token, headers: buildResultHeaders(token, ctx.url, ctx.userAgent) };
  }

  const resp = http.post(DM_API, { url: token }, {
    headers: {
      Referer: DM_REFERER,
      Origin: "https://dm.sbdl.cc",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent": ctx.userAgent
    },
    encoding: "utf-8",
    timeout: 20,
    followRedirects: true,
    includeCookies: true,
    saveCookies: true
  });

  if (!resp.ok && resp.status !== 200) {
    console.error("parseVideo: dm API status", { status: resp.status });
    throw new Error("播放接口返回 HTTP " + resp.status + "（可能需要更换网络环境）");
  }

  let result;
  try {
    result = resp.json();
  } catch (e) {
    result = null;
  }
  if (!result || result.code !== 200 || !result.url) {
    console.error("parseVideo: dm API rejection", { body: (resp.body || "").slice(0, 200) });
    throw new Error("播放接口解析失败：" + (result && result.msg ? result.msg : "未知错误"));
  }

  let stream = decryptResponse(String(result.url));
  if (!/^https?:\/\//i.test(stream)) {
    console.error("parseVideo: decrypted value is not a URL", { value: stream.slice(0, 120) });
    throw new Error("解密后的播放地址无效");
  }
  console.info("parseVideo: stream", { url: stream, type: result.type || "" });

  var resultHeaders = buildResultHeaders(stream, ctx.url, ctx.userAgent);
  resultHeaders.Origin = "https://www.sbdl.cc";
  return { url: stream, headers: resultHeaders };
}

module.exports = { parseSearch, parseEpisodes, parseVideo };
