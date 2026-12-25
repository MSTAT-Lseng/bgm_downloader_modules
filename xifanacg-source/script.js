// 稀饭动漫 Next (next.xifanacg.com) source module
// Flow: search_animes (Supabase RPC) -> get_anime_detail (多线路剧集列表)
//       -> issue-web-playback (Edge Function 签发直链 mp4 / m3u8)
// Logs can be viewed under Settings -> View Logs -> BgmSourceParser

const IS_FLUTTER = env.runtime === "flutter";

console.info("xifanacg source script loaded", { site: "https://next.xifanacg.com", version: "1.0.0" });

var SITE_ORIGIN = "https://next.xifanacg.com";
var API_BASE = "https://api.xifanacg.com";
// Public (publishable) Supabase key embedded in the site's own front-end bundle.
var ANON_KEY = "sb_publishable_OBIVAWACIX6lPXrO98_z24_HcsmalkA";
var SEARCH_PAGE_SIZE = 24;

var KIND_LABELS = {
  main: "正片",
  sp: "SP",
  ova: "OVA",
  oad: "OAD",
  movie: "剧场版",
  ex: "特典"
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function buildApiHeaders(userAgent) {
  var headers = {
    apikey: ANON_KEY,
    authorization: "Bearer " + ANON_KEY,
    "content-profile": "public",
    Accept: "application/json",
    Referer: SITE_ORIGIN + "/",
    Origin: SITE_ORIGIN
  };
  if (userAgent) headers["User-Agent"] = userAgent;
  return headers;
}

// http.post(url, body, options): passing null as body and json in options sends a JSON payload.
function postJson(path, payload, userAgent) {
  var url = path.indexOf("http") === 0 ? path : API_BASE + path;
  var resp = http.post(url, null, {
    json: payload,
    headers: buildApiHeaders(userAgent),
    encoding: "utf-8",
    timeout: 20
  });
  return resp;
}

function parseJsonBody(resp) {
  try {
    if (resp.json) return resp.json();
  } catch (e) {
    console.warn("parseJsonBody: resp.json() failed", { error: String(e) });
  }
  try {
    return JSON.parse(resp.body || "");
  } catch (e2) {
    console.warn("parseJsonBody: JSON.parse failed", { error: String(e2) });
    return null;
  }
}

function pad2(n) {
  var s = String(n);
  return s.length >= 2 ? s : "0" + s;
}

function queryParam(rawUrl, name) {
  var escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  var m = String(rawUrl || "").match(new RegExp("[?&]" + escaped + "=([^&#]*)"));
  if (!m) return "";
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch (e) {
    return m[1];
  }
}

function matchInt(text, pattern) {
  var m = String(text || "").match(pattern);
  if (!m) return 0;
  var n = parseInt(m[1], 10);
  return isNaN(n) ? 0 : n;
}

function formatEpisodeNumber(num) {
  if (!isFinite(num)) return "";
  if (Math.abs(num - Math.round(num)) < 0.001) return pad2(Math.round(num));
  var text = num.toFixed(1);
  return text.indexOf(".") === 1 ? "0" + text : text;   // 1.5 -> 01.5
}

function buildEpisodeTitle(ep) {
  var raw = String(ep.title == null ? "" : ep.title).trim();
  var num = Number(ep.episode_number);
  var hasNum = isFinite(num) && num > 0;
  var numberText = hasNum ? formatEpisodeNumber(num) : "";
  if (raw && /第\s*\d/.test(raw)) return raw;              // 标题里已经带了集数
  if (!raw) return numberText ? "第" + numberText + "集" : "剧集";
  if (!numberText) return raw;
  return "第" + numberText + "集 " + raw;
}

// ---------------------------------------------------------------------------
// Phase 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  var keyword = String(ctx.keyword || "").trim();
  console.info("parseSearch: start", { keyword: keyword, url: ctx.url, status: ctx.status });
  if (!keyword) {
    console.warn("parseSearch: empty keyword");
    return [];
  }

  var resp = postJson("/rest/v1/rpc/search_animes", {
    search_term: keyword,
    page_number: 1,
    items_per_page: SEARCH_PAGE_SIZE,
    sort_by: "created_at",
    sort_order: "desc"
  }, ctx.userAgent);

  console.info("parseSearch: rpc response", {
    status: resp.status,
    bodyLength: resp.body ? resp.body.length : 0
  });
  if (!resp.ok) {
    console.error("parseSearch: search_animes failed", { status: resp.status, body: String(resp.body || "").slice(0, 300) });
    if (resp.status === 429) {
      bgm.failSearch("搜索过于频繁，请稍后再试。");
    }
    bgm.failSearch("搜索失败（HTTP " + resp.status + "），站点接口暂时不可用，请稍后重试。");
    return [];
  }

  var data = parseJsonBody(resp);
  if (!data || !data.length) {
    console.warn("parseSearch: empty result", { keyword: keyword });
    return [];
  }

  var results = [];
  var seen = {};
  for (var i = 0; i < data.length; i++) {
    var item = data[i];
    if (!item || !item.id) continue;
    var title = String(item.title == null ? "" : item.title).trim();
    if (!title) continue;
    var detailUrl = SITE_ORIGIN + "/anime/" + item.id;
    if (seen[detailUrl]) continue;
    seen[detailUrl] = true;
    results.push({ title: title, detailUrl: detailUrl });
  }
  console.info("parseSearch: done", { count: results.length });
  return results;
}

// ---------------------------------------------------------------------------
// Phase 2: lines + episodes
// ---------------------------------------------------------------------------
function parseEpisodes(ctx) {
  var detailUrl = ctx.detailUrl || ctx.url || "";
  var animeId = matchInt(detailUrl, /\/anime\/(\d+)/);
  console.info("parseEpisodes: start", { detailUrl: detailUrl, animeId: animeId });
  if (!animeId) {
    console.error("parseEpisodes: cannot resolve anime id", { detailUrl: detailUrl });
    throw new Error("无法从详情链接解析番剧 ID");
  }

  var resp = postJson("/rest/v1/rpc/get_anime_detail", { p_id: animeId }, ctx.userAgent);
  console.info("parseEpisodes: rpc response", {
    status: resp.status,
    bodyLength: resp.body ? resp.body.length : 0
  });
  if (!resp.ok) {
    console.error("parseEpisodes: get_anime_detail failed", { status: resp.status, body: String(resp.body || "").slice(0, 300) });
    throw new Error("获取剧集列表失败（HTTP " + resp.status + "）");
  }

  var data = parseJsonBody(resp);
  var sources = (data && data.sources) || [];
  if (!sources.length) {
    console.warn("parseEpisodes: no playback line", { animeId: animeId });
    return { lines: [] };
  }

  var lines = [];
  for (var s = 0; s < sources.length; s++) {
    var source = sources[s];
    if (!source || !source.episodes || !source.episodes.length) continue;
    var sourceCode = String(source.code == null ? "" : source.code);
    var sourceName = String(source.name == null ? "" : source.name).trim() || ("线路" + (s + 1));

    // Group by episode kind (正片 / SP / OVA ...), the site shows them as one flat list.
    var groups = [];
    var groupIndex = {};
    for (var e = 0; e < source.episodes.length; e++) {
      var ep = source.episodes[e];
      if (!ep || !ep.id) continue;
      var kind = String(ep.kind == null || ep.kind === "" ? "main" : ep.kind);
      var groupName = KIND_LABELS[kind] || kind;
      if (groupIndex[groupName] === undefined) {
        groupIndex[groupName] = groups.length;
        groups.push({ name: groupName, episodes: [] });
      }
      groups[groupIndex[groupName]].episodes.push({
        title: buildEpisodeTitle(ep),
        playPageUrl: SITE_ORIGIN + "/anime/" + animeId + "/play/" + ep.id + "?source=" + (IS_FLUTTER ? codec.urlEncode(sourceCode) : sourceCode)
      });
    }
    if (!groups.length) continue;

    var line = { name: sourceName };
    if (groups.length === 1) {
      line.episodes = groups[0].episodes;   // 单一分组时直接返回扁平剧集数组
    } else {
      line.groups = groups;
    }
    lines.push(line);
  }

  console.info("parseEpisodes: done", { animeId: animeId, lines: lines.length });
  return { lines: lines };
}

// ---------------------------------------------------------------------------
// Phase 3: play URL
// ---------------------------------------------------------------------------
function playbackErrorMessage(error) {
  switch (String(error)) {
    case "rate_limited": return "播放请求过于频繁，请稍后再试。";
    case "unauthorized":
    case "forbidden": return "该剧集需要登录或属于受限内容，无法解析播放地址。";
    case "not_found": return "未找到该剧集的播放地址。";
    case "hls_not_ready":
    case "hls_not_supported": return "该线路暂未提供可用的播放地址，请切换其它线路。";
    case "playback_service_unavailable": return "站点播放服务暂时不可用，请稍后再试。";
    default: return "无法解析播放地址（" + String(error || "未知错误") + "）。";
  }
}

function isAsciiSafe(value) {
  return !/[^\x00-\x7F]/.test(String(value || ""));
}

// Move the candidate matching the source code selected by the user to the head of the list.
function moveToFront(list, sourceCode) {
  if (!sourceCode) return list;
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].source_code) === sourceCode) {
      var picked = list.splice(i, 1)[0];
      list.unshift(picked);
      return list;
    }
  }
  return list;
}
// Some lines publish stale links (404). Probe the candidate with a HEAD request and skip
// the dead ones so the player does not end up with an unplayable address.
function isStreamAlive(streamUrl, referer, userAgent) {
  try {
    var headers = { Referer: referer || SITE_ORIGIN + "/" };
    if (userAgent) headers["User-Agent"] = userAgent;
    var resp = http.request({
      url: streamUrl,
      method: "HEAD",
      headers: headers,
      timeout: 10,
      followRedirects: true
    });
    console.debug("isStreamAlive: HEAD", { url: streamUrl, status: resp.status });
    if (resp.status === 404 || resp.status === 410) return false;
    return true;
  } catch (e) {
    console.warn("isStreamAlive: probe failed, keep the candidate", { error: String(e) });
    return true;
  }
}
function parseVideo(ctx) {
  var playPageUrl = ctx.playPageUrl || ctx.url || "";
  var animeId = matchInt(playPageUrl, /\/anime\/(\d+)\/play\//);
  var episodeId = matchInt(playPageUrl, /\/play\/(\d+)/);
  var sourceCode = queryParam(playPageUrl, "source");
  console.info("parseVideo: start", { playPageUrl: playPageUrl, animeId: animeId, episodeId: episodeId, source: sourceCode });
  if (!episodeId) {
    console.error("parseVideo: cannot resolve episode id", { playPageUrl: playPageUrl });
    throw new Error("无法从播放页链接解析剧集 ID");
  }

  // action "fallback" is the only action the edge function exposes anonymously; it returns
  // every candidate line for the episode, so we can pick the line the user selected.
  var resp = postJson("/functions/v1/issue-web-playback", {
    action: "fallback",
    episode_id: episodeId
  }, ctx.userAgent);

  console.info("parseVideo: issue-web-playback response", {
    status: resp.status,
    bodyLength: resp.body ? resp.body.length : 0
  });
  if (!resp.ok) {
    console.error("parseVideo: issue-web-playback failed", { status: resp.status, body: String(resp.body || "").slice(0, 300) });
    if (resp.status === 429) throw new Error("播放请求过于频繁，请稍后再试。");
    throw new Error("获取播放地址失败（HTTP " + resp.status + "）");
  }

  var data = parseJsonBody(resp);
  if (!data || data.ok !== true) {
    var errCode = data && data.error ? data.error : "unknown";
    console.error("parseVideo: playback rejected", { error: errCode, requestId: data && data.request_id });
    throw new Error(playbackErrorMessage(errCode));
  }

  // Put the line selected by the user first, then the remaining candidates as fallbacks.
  var candidates = [];
  for (var i = 0; i < (data.candidates || []).length; i++) {
    var candidate = data.candidates[i];
    if (!candidate || !candidate.url) continue;
    candidates.push(candidate);
  }
  if (!candidates.length && data.url) {
    candidates.push({ url: String(data.url), source_code: sourceCode, source_name: null });
  }
  // Lines whose URL still contains raw (non percent-encoded) Chinese characters are only
  // reachable when the request keeps the original UTF-8 path, so prefer ASCII-safe links.
  var safe = [];
  var unsafe = [];
  for (var s = 0; s < candidates.length; s++) {
    (isAsciiSafe(candidates[s].url) ? safe : unsafe).push(candidates[s]);
  }
  var ordered = moveToFront(safe, sourceCode).concat(moveToFront(unsafe, sourceCode));

  var picked = null;
  for (var c = 0; c < ordered.length; c++) {
    var item = ordered[c];
    if (picked === null) picked = item;                 // remember the first candidate as a last resort
    if (!isStreamAlive(item.url, playPageUrl, ctx.userAgent)) {
      console.warn("parseVideo: candidate is not reachable, trying the next line", {
        source: item.source_code,
        url: item.url
      });
      continue;
    }
    picked = item;
    break;
  }
  var streamUrl = picked ? String(picked.url) : "";
  if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) {
    console.error("parseVideo: no usable stream url", {
      episodeId: episodeId,
      source: sourceCode,
      candidates: candidates.length
    });
    throw new Error("未获取到可播放的视频地址，请切换其它线路重试。");
  }

  console.info("parseVideo: resolved", {
    episodeId: episodeId,
    source: picked ? picked.source_code : sourceCode,
    line: picked ? picked.source_name : null,
    url: streamUrl
  });
  return {
    url: streamUrl,
    headers: {
      Referer: playPageUrl || SITE_ORIGIN + "/",
      "User-Agent": ctx.userAgent
    }
  };
}
