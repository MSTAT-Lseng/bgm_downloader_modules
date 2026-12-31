// Fanshu Anime (fsdm03.com) source module
// Search -> detail (multi-line) -> play page -> fsysun encrypted player config -> AES-CBC mp4 URL
// Logs can be viewed under Settings -> View Logs -> BgmSourceParser

const IS_FLUTTER = env.runtime === "flutter";
const IS_DART_HTML = env.htmlEngine === "dart-html";

console.info("fsdm03 source script loaded", { site: "https://www.fsdm03.com", version: "1.0.2" });

var SITE_ORIGIN = "https://www.fsdm03.com";
var PLAYER_HOST = "https://ym.xn--yvs369f.icu/";
var PLAYER_HOST_CYCP = "https://ym.bjdaile.fun/";
var SALT = "3G7Fh9Dp6R2QsE8w";

// ---------------------------------------------------------------------------
// Cookie verification
// ---------------------------------------------------------------------------
// Access protection observed on the site:
// 1. MacCMS graphic captcha on search -> bound to the HttpOnly `PHPSESSID` session cookie (24h).
//    Direct connections normally only hit this layer and NEVER get a `_ok5_` cookie.
// 2. Optional CDN "_guard" challenge -> only triggered for higher-risk IPs (e.g. some proxy exits)
//    or unusual traffic. Rotates between slider (`slider_html`), click-in-order (`click_html`) and
//    character captcha (`captcha_html`), setting `_ok5_` on success. When an IP is temporarily
//    blacklisted for repeated unverified requests, it serves HTTP 456 / `js=p456` (no challenge).
// Never require `_ok5_` or clear cookies unconditionally: doing so wipes a valid `PHPSESSID` session
// on direct connections and traps the user in an endless verification loop.
function isGuardPage(htmlText) {
  var h = htmlText || "";
  return h.indexOf("/_guard/html.js") !== -1 ||
         h.indexOf("/_guard/slide.js") !== -1 ||
         h.indexOf("/_guard/click.js") !== -1 ||
         h.indexOf("/_guard/captcha.js") !== -1 ||
         h.indexOf("slider_html") !== -1 ||
         h.indexOf("click_html") !== -1 ||
         h.indexOf("captcha_html") !== -1 ||
         (h.length < 200 && h.indexOf("<script") !== -1 && h.indexOf("</script>") !== -1);
}

function isIpBlockedPage(ctx) {
  var h = (ctx && ctx.html) || "";
  return (ctx && ctx.status === 456) ||
         h.indexOf("js=p456") !== -1 ||
         (h.indexOf("Access Blocked") !== -1 && h.indexOf("/_guard/") !== -1);
}

function isMacVerifyPage(htmlText) {
  var h = htmlText || "";
  return h.indexOf("verify_check") !== -1 && (h.indexOf("type=search") !== -1 || h.indexOf("name='verify'") !== -1 || h.indexOf('name="verify"') !== -1) ||
         h.indexOf("mac_verify_img") !== -1 ||
         h.indexOf("verify_submit") !== -1;
}

function isRateLimitPage(htmlText) {
  return /请不要频繁操作，搜索时间间隔/.test((htmlText || "").slice(0, 3000));
}

function checkSiteAccess(ctx, stage) {
  var htmlText = ctx.html || "";
  if (isIpBlockedPage(ctx)) {
    var blockMsg = "当前网络 IP 被番薯动漫临时封禁。请暂停操作几分钟或切换网络后重试，期间请勿频繁刷新。";
    console.warn("checkSiteAccess: CDN IP blacklist page (456 / p456) detected");
    if (stage !== "search") throw new Error(blockMsg);
    bgm.failSearch(blockMsg);
  }
  // CDN guard / WAF challenge: cookies did not pass CDN validation, safe to invalidate.
  if (ctx.status === 403 || isGuardPage(htmlText)) {
    console.warn("checkSiteAccess: CDN guard page or 403 detected", { status: ctx.status });
    bgm.invalidateCookiesAndRequireVerification("番薯动漫安全验证已过期，请完成页面上的安全验证。");
  }
  // MacCMS graphic captcha: bound to PHPSESSID. Keep cookies and ask the user to verify in WebView;
  // after entering the code and seeing search results, tap "完成验证".
  if (isMacVerifyPage(htmlText)) {
    console.warn("checkSiteAccess: MacCMS graphic captcha page detected (keeping PHPSESSID)");
    bgm.requireCookieVerification("番薯动漫需要完成验证码，请依次完成页面上的安全验证和搜索验证码，看到搜索结果后点击完成验证。");
  }
}

// ---------------------------------------------------------------------------
// Phase 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  console.info("parseSearch: start", {
    keyword: ctx.keyword,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  // Rate limiting: The site returns an HTTP 200 response containing a page titled "System Notification – Please avoid frequent actions; a 3-second interval is required between searches..."
  // bgm.failSearch immediately halts the script and displays this notification directly to the user, without exposing the original exception stack trace.
  if (ctx.status === 429) {
    console.warn("parseSearch: 搜索请求被限流 (429)");
    bgm.failSearch("搜索被站点拦截，请稍候再试。");
  }
  if (isRateLimitPage(ctx.html)) {
    console.warn("parseSearch: 检测到搜索过于频繁提示页");
    bgm.failSearch("搜索过于频繁，请稍等 3 秒重试。");
  }
  checkSiteAccess(ctx, "search");
  var doc = html.parse(ctx.html, ctx.url);
  var cards = doc.select("div.module-card-item");
  var results = [];
  for (var i = 0; i < cards.length; i++) {
    var a = cards[i].selectFirst("div.module-card-item-title a[href*='/voddetail/']");
    if (!a) a = cards[i].selectFirst("a[href*='/voddetail/']");
    if (!a) continue;
    var title = (a.text() || "").trim();
    if (!title) continue;
    var detailUrl = a.absUrl("href") || url.resolve(a.attr("href"), ctx.url);
    if (!detailUrl) continue;
    results.push({ title: title, detailUrl: detailUrl });
  }
  console.info("parseSearch: done", { count: results.length });
  return results;
}

// ---------------------------------------------------------------------------
// Phase 2: episodes (multi-line)
// ---------------------------------------------------------------------------
function parseEpisodes(ctx) {
  console.info("parseEpisodes: start", { url: ctx.url, htmlLength: ctx.html ? ctx.html.length : 0 });
  checkSiteAccess(ctx, "episodes");
  var doc = html.parse(ctx.html, ctx.url);
  var tabs = doc.select(".module-tab-items-box .module-tab-item");
  var tabNames = [];
  for (var t = 0; t < tabs.length; t++) {
    var raw = (tabs[t].text() || "").trim();
    tabNames.push(raw.replace(/\d+$/, "").trim());
  }
  var lists = doc.select(".module-play-list");
  var lines = [];
  for (var i = 0; i < lists.length; i++) {
    var episodes = [];
    var links = lists[i].select("a.module-play-list-link[href*='/vodplay/']");
    for (var j = 0; j < links.length; j++) {
      var title = (links[j].text() || "").trim();
      if (!title) continue;
      var playPageUrl = links[j].absUrl("href") || url.resolve(links[j].attr("href"), ctx.url);
      if (!playPageUrl) continue;
      episodes.push({ title: title, playPageUrl: playPageUrl });
    }
    if (!episodes.length) continue;
    lines.push({
      name: tabNames[i] || ("线路 " + (i + 1)),
      episodes: episodes
    });
  }
  if (lines.length) {
    console.info("parseEpisodes: done", { lineCount: lines.length });
    return { lines: lines };
  }
  console.warn("parseEpisodes: no structured lines, flat fallback");
  var flat = [];
  var all = doc.select("a.module-play-list-link[href*='/vodplay/']");
  for (var k = 0; k < all.length; k++) {
    flat.push({
      title: (all[k].text() || "").trim(),
      playPageUrl: all[k].absUrl("href") || url.resolve(all[k].attr("href"), ctx.url)
    });
  }
  return flat;
}

// ---------------------------------------------------------------------------
// Pure-JS AES-128 CBC decrypt (no native AES in the module runtime)
// ---------------------------------------------------------------------------
var SBOX = [
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
];
var INV_SBOX = [
  0x52,0x09,0x6a,0xd5,0x30,0x36,0xa5,0x38,0xbf,0x40,0xa3,0x9e,0x81,0xf3,0xd7,0xfb,
  0x7c,0xe3,0x39,0x82,0x9b,0x2f,0xff,0x87,0x34,0x8e,0x43,0x44,0xc4,0xde,0xe9,0xcb,
  0x54,0x7b,0x94,0x32,0xa6,0xc2,0x23,0x3d,0xee,0x4c,0x95,0x0b,0x42,0xfa,0xc3,0x4e,
  0x08,0x2e,0xa1,0x66,0x28,0xd9,0x24,0xb2,0x76,0x5b,0xa2,0x49,0x6d,0x8b,0xd1,0x25,
  0x72,0xf8,0xf6,0x64,0x86,0x68,0x98,0x16,0xd4,0xa4,0x5c,0xcc,0x5d,0x65,0xb6,0x92,
  0x6c,0x70,0x48,0x50,0xfd,0xed,0xb9,0xda,0x5e,0x15,0x46,0x57,0xa7,0x8d,0x9d,0x84,
  0x90,0xd8,0xab,0x00,0x8c,0xbc,0xd3,0x0a,0xf7,0xe4,0x58,0x05,0xb8,0xb3,0x45,0x06,
  0xd0,0x2c,0x1e,0x8f,0xca,0x3f,0x0f,0x02,0xc1,0xaf,0xbd,0x03,0x01,0x13,0x8a,0x6b,
  0x3a,0x91,0x11,0x41,0x4f,0x67,0xdc,0xea,0x97,0xf2,0xcf,0xce,0xf0,0xb4,0xe6,0x73,
  0x96,0xac,0x74,0x22,0xe7,0xad,0x35,0x85,0xe2,0xf9,0x37,0xe8,0x1c,0x75,0xdf,0x6e,
  0x47,0xf1,0x1a,0x71,0x1d,0x29,0xc5,0x89,0x6f,0xb7,0x62,0x0e,0xaa,0x18,0xbe,0x1b,
  0xfc,0x56,0x3e,0x4b,0xc6,0xd2,0x79,0x20,0x9a,0xdb,0xc0,0xfe,0x78,0xcd,0x5a,0xf4,
  0x1f,0xdd,0xa8,0x33,0x88,0x07,0xc7,0x31,0xb1,0x12,0x10,0x59,0x27,0x80,0xec,0x5f,
  0x60,0x51,0x7f,0xa9,0x19,0xb5,0x4a,0x0d,0x2d,0xe5,0x7a,0x9f,0x93,0xc9,0x9c,0xef,
  0xa0,0xe0,0x3b,0x4d,0xae,0x2a,0xf5,0xb0,0xc8,0xeb,0xbb,0x3c,0x83,0x53,0x99,0x61,
  0x17,0x2b,0x04,0x7e,0xba,0x77,0xd6,0x26,0xe1,0x69,0x14,0x63,0x55,0x21,0x0c,0x7d
];
var RCON = [0x00,0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36];

function gmul(a, b) {
  var r = 0;
  for (var i = 0; i < 8; i++) {
    if (b & 1) r ^= a;
    var hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return r;
}

function expandKey(keyBytes) {
  var Nk = 4, Nr = 10, w = [];
  for (var i = 0; i < Nk; i++) w[i] = [keyBytes[4*i], keyBytes[4*i+1], keyBytes[4*i+2], keyBytes[4*i+3]];
  for (var i = Nk; i < 4*(Nr+1); i++) {
    var temp = w[i-1].slice();
    if (i % Nk === 0) {
      var t = temp[0];
      temp = [temp[1], temp[2], temp[3], t];
      temp = temp.map(function(b){ return SBOX[b]; });
      temp[0] ^= RCON[i/Nk];
    }
    w[i] = [w[i-Nk][0]^temp[0], w[i-Nk][1]^temp[1], w[i-Nk][2]^temp[2], w[i-Nk][3]^temp[3]];
  }
  var rk = [];
  for (var r = 0; r <= Nr; r++) {
    var k = [];
    for (var c = 0; c < 4; c++) for (var b = 0; b < 4; b++) k.push(w[4*r+c][b]);
    rk.push(k);
  }
  return rk;
}

function invShiftRows(s) {
  var t = new Array(16);
  for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
    t[c*4+r] = s[((c - r + 4) % 4)*4 + r];
  }
  return t;
}
function invSubBytes(s) { return s.map(function(b){ return INV_SBOX[b]; }); }
function addRoundKey(s, k) { return s.map(function(b, i){ return b ^ k[i]; }); }
function invMixColumns(s) {
  var t = new Array(16);
  for (var c = 0; c < 4; c++) {
    var a0=s[c*4], a1=s[c*4+1], a2=s[c*4+2], a3=s[c*4+3];
    t[c*4]   = gmul(a0,14)^gmul(a1,11)^gmul(a2,13)^gmul(a3,9);
    t[c*4+1] = gmul(a0,9)^gmul(a1,14)^gmul(a2,11)^gmul(a3,13);
    t[c*4+2] = gmul(a0,13)^gmul(a1,9)^gmul(a2,14)^gmul(a3,11);
    t[c*4+3] = gmul(a0,11)^gmul(a1,13)^gmul(a2,9)^gmul(a3,14);
  }
  return t;
}
function decryptBlock(block, rk) {
  var s = addRoundKey(block.slice(), rk[10]);
  for (var round = 9; round >= 1; round--) {
    s = invShiftRows(s);
    s = invSubBytes(s);
    s = addRoundKey(s, rk[round]);
    s = invMixColumns(s);
  }
  s = invShiftRows(s);
  s = invSubBytes(s);
  s = addRoundKey(s, rk[0]);
  return s;
}
function aesCbcDecrypt(cipherBytes, keyBytes, ivBytes) {
  var rk = expandKey(keyBytes);
  var out = [];
  var prev = ivBytes.slice();
  for (var off = 0; off < cipherBytes.length; off += 16) {
    var block = cipherBytes.slice(off, off+16);
    var dec = decryptBlock(block, rk);
    for (var i = 0; i < 16; i++) out.push(dec[i] ^ prev[i]);
    prev = block;
  }
  return out;
}
function base64ToBytes(str) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var out = [];
  var clean = String(str).replace(/[^A-Za-z0-9+/=]/g, "");
  for (var i = 0; i < clean.length; i += 4) {
    var c0 = chars.indexOf(clean.charAt(i));
    var c1 = chars.indexOf(clean.charAt(i+1));
    var c2 = clean.charAt(i+2) === "=" ? -1 : chars.indexOf(clean.charAt(i+2));
    var c3 = clean.charAt(i+3) === "=" ? -1 : chars.indexOf(clean.charAt(i+3));
    if (c0 < 0 || c1 < 0) break;
    out.push(((c0 << 2) | (c1 >> 4)) & 0xff);
    if (c2 >= 0) out.push((((c1 & 0x0f) << 4) | (c2 >> 2)) & 0xff);
    if (c3 >= 0) out.push((((c2 & 0x03) << 6) | c3) & 0xff);
  }
  return out;
}
function bytesToStr(b) {
  var out = [];
  for (var i = 0; i < b.length; i++) out.push(String.fromCharCode(b[i]));
  return out.join("");
}

// ---------------------------------------------------------------------------
// Player config decryption
// ---------------------------------------------------------------------------
function extractPlayerData(code) {
  var marker = "player_aaaa";
  var pos = 0;
  while ((pos = (code || "").indexOf(marker, pos)) !== -1) {
    var eq = code.indexOf("=", pos + marker.length);
    var start = eq !== -1 ? code.indexOf("{", eq) : -1;
    if (start === -1) { pos += marker.length; continue; }
    var depth = 0, inString = false, escaped = false;
    for (var i = start; i < code.length; i++) {
      var c = code.charAt(i);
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
            var data = JSON.parse(code.slice(start, i + 1));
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
    var htmlText = scriptEl.html();
    if (htmlText) return htmlText;
    return scriptEl.data() || "";
  }
  return scriptEl.data();
}

function decodePlayerConfig(playerHtml) {
  var charsetMatch = playerHtml.match(/<meta\s+charset=["']UTF-8["']\s+id=["']now_([^"']+)["']/i);
  var viewportMatch = playerHtml.match(/<meta\s+name=["']viewport["'][^>]*id=["']now_([^"']+)["']/i);
  var urlMatch = playerHtml.match(/["']url["']\s*:\s*["']([A-Za-z0-9+\/=]{16,})["']/);
  if (!charsetMatch || !viewportMatch || !urlMatch) {
    console.warn("decodePlayerConfig: missing meta ids or config url", {
      charset: !!charsetMatch, viewport: !!viewportMatch, configUrl: !!urlMatch
    });
    return null;
  }
  var digits = charsetMatch[1];
  var letters = viewportMatch[1];
  var pairs = [];
  for (var i = 0; i < digits.length; i++) {
    pairs.push({ id: parseInt(digits.charAt(i), 10), text: letters.charAt(i) });
  }
  pairs.sort(function(a, b){ return a.id - b.id; });
  var text = "";
  for (var j = 0; j < pairs.length; j++) text += pairs[j].text;

  var md5hex = codec.md5(text + SALT);
  var key = [], iv = [];
  for (var k = 0; k < 16; k++) {
    iv.push(md5hex.charCodeAt(k));
    key.push(md5hex.charCodeAt(k + 16));
  }
  var pt = aesCbcDecrypt(base64ToBytes(urlMatch[1]), key, iv);
  var raw = bytesToStr(pt);
  var pad = raw.charCodeAt(raw.length - 1);
  if (pad < 1 || pad > 16) {
    console.warn("decodePlayerConfig: invalid PKCS7 padding", { pad: pad });
    return null;
  }
  return raw.slice(0, raw.length - pad);
}

// ---------------------------------------------------------------------------
// Phase 3: play URL
// ---------------------------------------------------------------------------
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
  console.info("parseVideo: start", { url: ctx.url, htmlLength: ctx.html ? ctx.html.length : 0 });
  checkSiteAccess(ctx, "video");
  var data = null;
  var doc = html.parse(ctx.html, ctx.url);
  var scripts = doc.select("script");
  for (var i = 0; i < scripts.length; i++) {
    data = extractPlayerData(readScriptContent(scripts[i]));
    if (data) break;
  }
  if (!data) data = extractPlayerData(ctx.html || "");
  if (!data || !data.url) {
    console.error("parseVideo: player_aaaa not found", { url: ctx.url });
    throw new Error("无法解析播放器配置 (player_aaaa)");
  }

  var token = String(data.url);
  var from = String(data.from || "");

  // Direct stream (some lines such as kuake): no fsysun token
  if (/^https?:\/\//i.test(token)) {
    console.info("parseVideo: direct stream URL", { from: from });
    return {
      url: token,
      headers: buildResultHeaders(token, ctx.url, ctx.userAgent)
    };
  }
  if (token.indexOf("fsyun_") !== 0) {
    console.warn("parseVideo: unexpected player url format", { from: from, tokenHead: token.slice(0, 24) });
  }

  var hosts = [];
  if (from === "cycp") hosts.push(PLAYER_HOST_CYCP);
  hosts.push(PLAYER_HOST);
  if (from === "cycp") hosts.push(PLAYER_HOST_CYCP);

  for (var h = 0; h < hosts.length; h++) {
    var playerUrl = hosts[h] + "?url=" + codec.urlEncode(token);
    var stream = null;
    try {
      var resp = http.get(playerUrl, {
        headers: { Referer: ctx.url, "User-Agent": ctx.userAgent },
        encoding: "utf-8",
        timeout: 20
      });
      if (!resp.ok && resp.status !== 200) {
        console.warn("parseVideo: player page HTTP status", { host: hosts[h], status: resp.status });
        continue;
      }
      console.info("parseVideo: player page fetched", {
        host: hosts[h], status: resp.status, bodyLength: resp.body ? resp.body.length : 0
      });
      stream = decodePlayerConfig(resp.body || "");
    } catch (e) {
      console.warn("parseVideo: player page fetch/decode error", { host: hosts[h], error: String(e) });
    }
    if (!stream) continue;
    stream = String(stream).trim();
    if (!/^https?:\/\//i.test(stream)) {
      console.warn("parseVideo: decoded value is not a URL", { value: stream.slice(0, 80) });
      continue;
    }
    console.info("parseVideo: decrypted stream URL", { from: from, host: hosts[h], url: stream });
    return {
      url: stream,
      headers: buildResultHeaders(stream, ctx.url, ctx.userAgent)
    };
  }

  console.error("parseVideo: failed to decrypt player config", { from: from, url: ctx.url });
  throw new Error("无法解析加密视频地址");
}
