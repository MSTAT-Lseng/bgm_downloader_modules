// 青空次元 (www.sorani.net) source module for BgmSourceParser.
// Search and episode lists use Sorani's public JSON API (no login required).
// Playback API (/api/video/episode/{id}/play) requires a logged-in account
// token stored in localStorage, so clicking an episode opens the site's
// playback page (/anime/mal/{id}/episode/{order}) in the in-app WebView.

var SITE_ORIGIN = "https://www.sorani.net";
var API_BASE = "https://api.sorani.cc/sorani-cms";

function cleanText(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function parseJsonLoose(text) {
  if (!text) return null;
  var s = String(text).replace(/^\uFEFF/, "").trim();
  if (s.charAt(0) !== "{") {
    var start = s.indexOf("{");
    if (start === -1) return null;
    s = s.slice(start);
  }
  try { return JSON.parse(s); } catch (e) { return null; }
}

function apiGet(path, params) {
  var resp = http.get(API_BASE + path, {
    params: params || {},
    headers: {
      Accept: "application/json",
      Origin: SITE_ORIGIN,
      Referer: SITE_ORIGIN + "/"
    },
    encoding: "utf-8",
    timeout: 20
  });
  if (!resp || resp.status < 200 || resp.status >= 300) {
    console.warn("apiGet: bad HTTP status", {
      path: path,
      status: resp ? resp.status : -1
    });
    return null;
  }
  var payload = parseJsonLoose(resp.body);
  if (!payload || (payload.code !== 200 && payload.success !== true) || !payload.data) {
    console.warn("apiGet: bad payload", {
      path: path,
      code: payload ? payload.code : null,
      message: payload ? payload.message : null
    });
    return null;
  }
  return payload.data;
}

function extractVideoId(urlValue) {
  var m = String(urlValue || "").match(/\/anime\/(?:mal\/|anilist\/|kitsu\/)?(\d+)/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// Stage 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  console.info("parseSearch: start", {
    keyword: ctx.keyword,
    status: ctx.status,
    url: ctx.url
  });
  if (ctx.status && (ctx.status < 200 || ctx.status >= 300)) {
    bgm.failSearch("搜索失败（HTTP " + ctx.status + "），请稍后重试。");
  }
  var payload = parseJsonLoose(ctx.html);
  if (!payload) {
    // Fall back to a fresh request when the initial fetch returned an unexpected body.
    var fallbackData = apiGet("/api/video", {
      page: 1,
      size: 24,
      keyword: ctx.keyword || "",
      sortMode: "relevance_popular"
    });
    if (!fallbackData) {
      bgm.failSearch("搜索失败，青空次元接口暂时不可用，请稍后重试。");
    }
    payload = { code: 200, success: true, data: fallbackData };
  }
  if (payload.code !== 200 && payload.success !== true) {
    bgm.failSearch("搜索失败：" + cleanText(payload.message || "接口返回异常"));
  }

  var records = (payload.data && payload.data.records) || [];
  var results = [];
  var seen = {};
  for (var i = 0; i < records.length; i++) {
    var item = records[i] || {};
    var id = Number(item.id);
    var title = cleanText(item.title);
    if (!id || id <= 0 || !title) continue;
    var detailUrl = SITE_ORIGIN + "/anime/mal/" + id;
    if (seen[detailUrl]) continue;
    seen[detailUrl] = true;
    results.push({ title: title, detailUrl: detailUrl });
  }
  console.info("parseSearch: done", { count: results.length });
  return results;
}

// ---------------------------------------------------------------------------
// Stage 2: playback lines and episodes
// ---------------------------------------------------------------------------
function formatOrder(value, index) {
  var n = Number(value);
  if (!isFinite(n) || n <= 0) n = index + 1;
  // Route keys use plain episode numbers (e.g. "1", "12.5").
  return String(n);
}

function pad2(value) {
  var s = String(value);
  return s.length < 2 ? "0" + s : s;
}

function buildPlayUrl(videoId, order, lineCode) {
  var url = SITE_ORIGIN + "/anime/mal/" + encodeURIComponent(videoId) + "/episode/" + encodeURIComponent(order);
  if (lineCode) {
    url += "?line=" + encodeURIComponent(lineCode);
  }
  return url;
}

function parseEpisodes(ctx) {
  var sourceUrl = ctx.detailUrl || ctx.url || "";
  var videoId = extractVideoId(sourceUrl);
  if (!videoId) {
    throw new Error("无法从详情页链接解析番剧 ID：" + sourceUrl);
  }
  console.info("parseEpisodes: start", { videoId: videoId, detailUrl: sourceUrl });

  var detail = apiGet("/api/video/" + encodeURIComponent(videoId));
  var linesData = apiGet("/api/video/" + encodeURIComponent(videoId) + "/play-lines");

  var enabledLines = [];
  if (Array.isArray(linesData)) {
    enabledLines = linesData.filter(function (line) {
      return line && line.enable !== false && cleanText(line.code);
    });
  }
  enabledLines.sort(function (a, b) {
    if (a.isDefault && !b.isDefault) return -1;
    if (!a.isDefault && b.isDefault) return 1;
    return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
  });
  if (!enabledLines.length) {
    enabledLines = [{ code: "", name: "青空次元" }];
  }

  var allEpisodes = detail && Array.isArray(detail.episodes) ? detail.episodes : [];
  var enabledEpisodes = allEpisodes.filter(function (ep) {
    return ep && ep.enable !== false && ep.enabled !== false;
  });
  enabledEpisodes.sort(function (a, b) {
    return Number(a.episodeOrder || 0) - Number(b.episodeOrder || 0);
  });

  var lines = [];
  for (var s = 0; s < enabledLines.length; s++) {
    var line = enabledLines[s];
    var code = cleanText(line.code);
    var episodes = [];

    if (!code || (s === 0 && enabledEpisodes.length > 0)) {
      // Detail episodes belong to the default playback line.
      for (var e = 0; e < enabledEpisodes.length; e++) {
        var ep = enabledEpisodes[e];
        var order = formatOrder(ep.episodeOrder, e);
        var rawLabel = cleanText(ep.episodeLabel || ep.title || "");
        var title = rawLabel || ("第" + formatEpNumber(order) + "集");
        episodes.push({
          title: title,
          playPageUrl: buildPlayUrl(videoId, order, "")
        });
      }
    } else {
      // Non-default lines may expose a different subset of episode orders.
      var orders = apiGet(
        "/api/video/" + encodeURIComponent(videoId) + "/play-lines/" + encodeURIComponent(code) + "/episode-orders"
      );
      if (!Array.isArray(orders) || !orders.length) continue;
      orders.sort(function (a, b) { return Number(a) - Number(b); });
      for (var k = 0; k < orders.length; k++) {
        var ord = Number(orders[k]);
        if (!isFinite(ord) || ord <= 0) continue;
        var label = "第" + formatEpNumber(ord) + "集";
        episodes.push({
          title: label,
          playPageUrl: buildPlayUrl(videoId, String(ord), code)
        });
      }
    }

function formatEpNumber(order) {
  var s = String(order);
  if (s.indexOf(".") !== -1) return s;
  return pad2(s);
}

    if (!episodes.length) continue;
    var name = cleanText(line.name || line.code || ("线路 " + (s + 1)));
    lines.push({ name: name, episodes: episodes });
  }

  console.info("parseEpisodes: done", {
    videoId: videoId,
    lineCount: lines.length,
    firstLineCount: lines.length ? lines[0].episodes.length : 0
  });
  return { lines: lines };
}
