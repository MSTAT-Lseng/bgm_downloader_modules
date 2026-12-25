// Dongman Bus (dmbus.cc) parser script
// Search -> detail page episodes (multi-line) -> play page iframe (hhplayer) -> /api/parse direct link
//
// Log notes (new doc §5.10 console):
// All logs are automatically written to the app log store with a [packageName][JS][functionName] prefix.
// console.log/debug -> v level, console.info -> i level, console.warn -> w level, console.error -> e level.
// View them at Settings -> View Logs -> Module BgmSourceParser -> search for com.dmbus.source.

const IS_FLUTTER = env.runtime === "flutter";
const IS_DART_HTML = env.htmlEngine === "dart-html";

function parseSearch(ctx) {
  console.info("[parseSearch] ===== search parsing started =====");
  console.debug("[parseSearch] context:", {
    keyword: ctx.keyword,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0,
    userAgent: ctx.userAgent
  });

  // Proactively identify failures caused by "search intervals being too short" or "requests being too frequent."
  // `bgm.failSearch` immediately terminates the script and displays the message directly to the user, without exposing the original exception stack trace.
  if (ctx.status === 429 || ctx.status === 403) {
    console.warn("[parseSearch] search request was throttled/blocked, status:", ctx.status);
    bgm.failSearch("搜索被站点拦截，请稍候再试。");
  }
  const pageHead = (ctx.html || "").slice(0, 2000);
  if (/请不要频繁操作，搜索时间间隔/.test(pageHead)) {
    console.warn("[parseSearch] page head contains rate-limit notice, treating as search too frequent");
    bgm.failSearch("搜索过于频繁，请稍等 10 秒重试。");
  }

  const doc = html.parse(ctx.html, ctx.url);
  const items = doc.select(".v_list .item");
  console.log("[parseSearch] selector '.v_list .item' matched item count:", items.length);
  if (!items.length) {
    console.warn("[parseSearch] no search-result selector matched; page structure may have changed; first 500 chars of HTML:",
      ctx.html ? ctx.html.slice(0, 500) : "(empty)");
  }

  const results = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const a = item.selectFirst("a.title");
    if (!a) {
      console.debug("[parseSearch] item #" + (i + 1) + " has no a.title node, skipping. Item HTML:", item.outerHtml().slice(0, 300));
      continue;
    }
    const title = (a.text() || a.attr("title") || "").trim();
    if (!title) {
      console.warn("[parseSearch] item #" + (i + 1) + " has empty title, skipping. href:", a.attr("href"));
      continue;
    }
    let detailUrl = a.absUrl("href");
    if (!detailUrl) {
      console.debug("[parseSearch] absUrl is empty, falling back to url.resolve. href:", a.attr("href"), "baseUrl:", ctx.url);
      detailUrl = url.resolve(a.attr("href"), ctx.url);
    }
    if (!detailUrl) {
      console.warn("[parseSearch] item #" + (i + 1) + " still has no detail page URL, skipping. title:", title);
      continue;
    }
    results.push({ title: title, detailUrl: detailUrl });
    console.debug("[parseSearch] result #" + results.length + ":", { title: title, detailUrl: detailUrl });
  }

  console.info("[parseSearch] ===== search parsing complete, result count:", results.length, "=====");
  return results;
}

function parseEpisodes(ctx) {
  console.info("[parseEpisodes] ===== episode parsing started =====");
  console.debug("[parseEpisodes] context:", {
    detailUrl: ctx.detailUrl,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0,
    userAgent: ctx.userAgent
  });

  const doc = html.parse(ctx.html, ctx.url);

  // Line tabs: ul.tab_control > li (e.g. Line1 / Line2 / Line3)
  const tabNames = doc.select("ul.tab_control li").map(function (li) {
    return li.text().trim();
  });
  console.log("[parseEpisodes] line tabs 'ul.tab_control li':", tabNames);

  // Episode lists per line: ul.play_list (one-to-one order with the tabs)
  const playLists = doc.select("ul.play_list");
  console.log("[parseEpisodes] matched 'ul.play_list' count:", playLists.length,
    ", line tab count:", tabNames.length);
  if (!playLists.length) {
    console.warn("[parseEpisodes] no ul.play_list matched, will try flat fallback parsing");
  }

  const lines = [];
  for (let i = 0; i < playLists.length; i++) {
    const ul = playLists[i];
    const episodes = [];
    const links = ul.select("a[href^='/p/']");
    console.debug("[parseEpisodes] line #" + (i + 1) + " matched play link count:", links.length);
    for (const a of links) {
      const title = (a.text() || "").trim();
      if (!title) {
        console.debug("[parseEpisodes] line #" + (i + 1) + " has a link with empty title, skipping. href:", a.attr("href"));
        continue;
      }
      const href = a.attr("href");
      episodes.push({
        title: title,
        playPageUrl: url.resolve(href, ctx.url)
      });
    }
    if (!episodes.length) {
      console.warn("[parseEpisodes] line #" + (i + 1) + " has no valid episodes, skipping this line");
      continue;
    }
    const lineName = tabNames[i] || ("线路 " + (i + 1));
    lines.push({ name: lineName, episodes: episodes });
    console.log("[parseEpisodes] line parse result:", {
      name: lineName,
      count: episodes.length,
      first: episodes[0],
      last: episodes[episodes.length - 1]
    });
  }

  if (lines.length) {
    const total = lines.reduce(function (sum, line) { return sum + line.episodes.length; }, 0);
    console.info("[parseEpisodes] ===== episode parsing complete, line count:", lines.length, ", total episodes:", total, "=====");
    return { lines: lines };
  }

  // Fallback: if no line structure exists, return all play links flat
  console.warn("[parseEpisodes] multi-line parsing failed, using flat fallback: search whole page for a[href^='/p/']");
  const flat = [];
  const allLinks = doc.select("a[href^='/p/']");
  console.debug("[parseEpisodes] fallback matched play link count:", allLinks.length);
  for (const a of allLinks) {
    const title = (a.text() || "").trim();
    if (!title) continue;
    flat.push({ title: title, playPageUrl: url.resolve(a.attr("href"), ctx.url) });
  }
  console.info("[parseEpisodes] ===== episode parsing complete (fallback), flat episode count:", flat.length, "=====");
  if (!flat.length) {
    console.error("[parseEpisodes] fallback also parsed no episodes; check page structure and ctx.html content");
  }
  return flat;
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
  console.debug("[buildResultHeaders] host:", host, ", hasReferer:", !!headers.Referer);
  return headers;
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

function parseVideo(ctx) {
  console.info("[parseVideo] ===== direct video link parsing started =====");
  console.debug("[parseVideo] context:", {
    playPageUrl: ctx.playPageUrl,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0,
    userAgent: ctx.userAgent
  });

  const doc = html.parse(ctx.html, ctx.url);

  // 1) The iframe on the play page (hhplayer player)
  const iframe = doc.selectFirst("iframe[name='tv']") || doc.selectFirst("iframe[src]");
  if (!iframe) {
    console.error("[parseVideo] player iframe not found (neither iframe[name='tv'] nor iframe[src] matched)");
    throw new Error("未找到播放器 iframe");
  }
  let src = iframe.absUrl("src");
  if (!src) {
    console.debug("[parseVideo] iframe absUrl is empty, falling back to url.resolve. src attribute:", iframe.attr("src"));
    src = url.resolve(iframe.attr("src"), ctx.url);
  }
  if (!src) {
    console.error("[parseVideo] player URL resolution is empty, iframe HTML:", iframe.outerHtml().slice(0, 300));
    throw new Error("播放器地址为空");
  }
  console.info("[parseVideo] player iframe URL:", src);

  // 2) Request the player page and extract the bootstrap parameter __HHJX_BOOTSTRAP__
  console.debug("[parseVideo] requesting player page, Referer:", ctx.url);
  const playerResp = http.get(src, {
    headers: { Referer: ctx.url, "User-Agent": ctx.userAgent },
    encoding: "utf-8",
    timeout: 20
  });
  console.debug("[parseVideo] player page response:", {
    status: playerResp ? playerResp.status : null,
    ok: playerResp ? playerResp.ok : null,
    url: playerResp ? playerResp.url : null,
    bodyLength: playerResp && playerResp.body ? playerResp.body.length : 0
  });
  if (!playerResp || !playerResp.body) {
    console.error("[parseVideo] player page request failed or no response body");
    throw new Error("播放器页面请求失败");
  }

  let boot = null;
  console.debug("[parseVideo] searching for __HHJX_BOOTSTRAP__ in player page <script> nodes");
  const scriptEls = html.parse(playerResp.body, playerResp.url || src).select("script");
  console.debug("[parseVideo] player page script node count:", scriptEls.length);
  for (let si = 0; si < scriptEls.length; si++) {
    const scriptEl = scriptEls[si];
    const code = readScriptContent(scriptEl);
    const m = code.match(/window\.__HHJX_BOOTSTRAP__\s*=\s*(\{[\s\S]*?\})\s*;/);
    if (m) {
      console.debug("[parseVideo] bootstrap matched in script #" + (si + 1) + ", raw length:", m[1].length);
      try {
        boot = JSON.parse(m[1]);
        console.debug("[parseVideo] bootstrap parsed successfully, fields:", Object.keys(boot));
        break;
      } catch (e) {
        console.warn("[parseVideo] bootstrap JSON parse failed:", String(e), "first 300 chars of raw text:", m[1].slice(0, 300));
      }
    }
  }
  // Fallback: regex-match directly in the full text
  if (!boot) {
    console.warn("[parseVideo] bootstrap not extracted from script nodes, falling back to full-text regex match");
    const m = playerResp.body.match(/window\.__HHJX_BOOTSTRAP__\s*=\s*(\{[\s\S]*?\})\s*;/);
    if (m) {
      console.debug("[parseVideo] full-text fallback matched bootstrap, raw length:", m[1].length);
      try {
        boot = JSON.parse(m[1]);
        console.debug("[parseVideo] full-text fallback bootstrap parsed successfully, fields:", Object.keys(boot));
      } catch (e) {
        console.error("[parseVideo] full-text fallback bootstrap JSON parse failed:", String(e));
      }
    } else {
      console.error("[parseVideo] window.__HHJX_BOOTSTRAP__ not matched in full text either");
    }
  }
  if (!boot || !boot.url || !boot.key) {
    console.error("[parseVideo] bootstrap missing url or key, cannot continue. boot:", boot);
    throw new Error("无法解析播放器初始化参数");
  }
  console.debug("[parseVideo] bootstrap key parameters:", {
    url: boot.url,
    t: boot.t,
    key: boot.key,
    ts_key: boot.ts_key,
    act: boot.act
  });

  // 3) POST /api/parse to obtain the real direct play link
  const apiUrl = url.resolve("/api/parse", playerResp.url || src);
  const payload = { url: boot.url, t: boot.t, key: boot.key };
  if (boot.act === 99) payload.act = 99;
  console.info("[parseVideo] requesting parse API:", apiUrl);
  console.debug("[parseVideo] request payload:", payload);

  const resp = http.post(apiUrl, null, {
    json: payload,
    headers: { Referer: playerResp.url || src, "User-Agent": ctx.userAgent },
    encoding: "utf-8",
    timeout: 20
  });
  console.debug("[parseVideo] parse API response:", {
    status: resp ? resp.status : null,
    ok: resp ? resp.ok : null,
    bodyLength: resp && resp.body ? resp.body.length : 0,
    bodyPreview: resp && resp.body ? resp.body.slice(0, 500) : null
  });
  if (!resp || !resp.ok) {
    console.error("[parseVideo] parse API request failed (non-2xx or no response)");
    throw new Error("解析接口请求失败");
  }

  const data = resp.json();
  console.debug("[parseVideo] parse API JSON data:", {
    code: data ? data.code : undefined,
    msg: data ? data.msg : undefined,
    hasUrl: !!(data && data.url),
    urlPreview: data && data.url ? String(data.url).slice(0, 200) : null
  });
  if (!data || data.code !== 200 || !data.url) {
    console.error("[parseVideo] parse API did not return a valid URL. code:", data ? data.code : undefined,
      "msg:", data ? data.msg : undefined, "full response:", resp.body.slice(0, 1000));
    throw new Error("解析接口未返回有效播放地址：" + (data && data.msg ? data.msg : ""));
  }

  // The direct link may be http; upgrading to https is safer (consistent with player behavior)
  let playUrl = String(data.url);
  if (/^http:\/\//i.test(playUrl)) {
    const upgraded = playUrl.replace(/^http:\/\//i, "https://");
    console.debug("[parseVideo] direct link is http, upgraded to https");
    playUrl = upgraded;
  }

  console.info("[parseVideo] ===== direct video link parsing successful =====");
  console.info("[parseVideo] final direct link:", playUrl);
  var resultHeaders = buildResultHeaders(playUrl, playerResp.url || src, ctx.userAgent);
  console.debug("[parseVideo] return headers:", resultHeaders);
  return {
    url: playUrl,
    headers: resultHeaders
  };
}
