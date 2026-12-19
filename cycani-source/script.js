// 次元城动画 (www.cycani.org) source module
// Search: /api/videos/search (JSON, no login)
// Episodes: /api/videos/{id} -> play_from, then /api/videos/{id}/sections?player_code=... (JSON, no login)
// Play: /api/v2/sections/{sectionId}/play-url requires login token stored in the page's
//       localStorage ("cycweb:auth:v2"), which native JS cannot read -> fall back to WebView.
// Logs: Settings -> View Logs -> BgmSourceParser

console.info("cycani source script loaded", { site: "https://www.cycani.org", version: "1.0.0" });

var SITE_ORIGIN = "https://www.cycani.org";
var API_HEADERS = {
  Accept: "application/json",
  "X-App-Name": "cyc_web",
  "X-App-Version": "cycweb",
  "X-Time-Zone": "Asia/Shanghai",
  Referer: SITE_ORIGIN + "/"
};

// The site serves a "不提供服务" page to non-mainland IPs.
function isRegionBlocked(text) {
  var t = String(text || "");
  return t.indexOf("不提供服务") !== -1 ||
         (t.length < 500 && t.indexOf("<title>不提供服务") !== -1);
}

function parseJsonLoose(text) {
  if (!text) return null;
  var s = String(text).trim();
  // The engine may hand over the raw JSON body; tolerate a leading BOM or HTML wrapper.
  if (s.charAt(0) !== "{") {
    var start = s.indexOf("{");
    if (start === -1) return null;
    s = s.slice(start);
  }
  try { return JSON.parse(s); } catch (e) { return null; }
}

function apiGet(path, params) {
  var resp = http.get(SITE_ORIGIN + path, {
    params: params || {},
    headers: API_HEADERS,
    encoding: "utf-8",
    timeout: 20
  });
  if (!resp || (resp.status < 200 || resp.status >= 300)) {
    console.warn("apiGet: bad status", { path: path, status: resp ? resp.status : -1 });
    return null;
  }
  var data = parseJsonLoose(resp.body);
  if (!data || data.code !== 0) {
    console.warn("apiGet: bad payload", { path: path, code: data ? data.code : null });
    return null;
  }
  return data.data;
}

// ---------------------------------------------------------------------------
// Phase 1: search
// ---------------------------------------------------------------------------
function parseSearch(ctx) {
  console.info("parseSearch: start", { keyword: ctx.keyword, status: ctx.status, url: ctx.url });
  if (isRegionBlocked(ctx.html)) {
    bgm.failSearch("次元城动画仅支持中国大陆 IP 访问，当前网络无法使用。");
  }
  var data = parseJsonLoose(ctx.html);
  if (!data || data.code !== 0) {
    bgm.failSearch("搜索失败，站点接口返回异常，请稍后重试。");
  }
  var list = (data.data && data.data.list) || [];
  var results = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    var id = item.video_id || item.id;
    var title = String(item.title || "").trim();
    if (!id || !title) continue;
    results.push({
      title: title,
      detailUrl: SITE_ORIGIN + "/anime/" + id
    });
  }
  console.info("parseSearch: done", { count: results.length });
  return results;
}

// ---------------------------------------------------------------------------
// Phase 2: episodes
// ---------------------------------------------------------------------------
function parseEpisodes(ctx) {
  console.info("parseEpisodes: start", { detailUrl: ctx.detailUrl, url: ctx.url });
  var sourceUrl = ctx.url || ctx.detailUrl || "";
  var m = String(sourceUrl).match(/\/anime\/(\d+)/);
  if (!m) {
    m = String(sourceUrl).match(/video_id=(\d+)/);
  }
  if (!m) {
    console.error("parseEpisodes: cannot extract video id", { url: sourceUrl });
    return [];
  }
  var videoId = m[1];

  // Fetch detail to obtain play_from (available lines).
  var detail = apiGet("/api/videos/" + videoId, null);
  if (!detail) {
    console.error("parseEpisodes: detail API failed", { id: videoId });
    return [];
  }
  var sources = detail.play_from || [];
  if (!sources.length) {
    sources = [{ code: "", title: "默认线路" }];
  }

  var lines = [];
  for (var s = 0; s < sources.length; s++) {
    var src = sources[s];
    var code = String(src.code || "");
    var params = { page: 1, page_size: 48 };
    if (code) params.player_code = code;
    var secData = apiGet("/api/videos/" + videoId + "/sections", params);
    if (!secData) continue;
    var list = secData.list || secData.items || [];
    var episodes = [];
    for (var e = 0; e < list.length; e++) {
      var ep = list[e];
      var order = e + 1; // frontend route uses 1-based episode order, not section id
      var epTitle = String(ep.title || ("第" + order + "集")).trim();
      var playUrl = SITE_ORIGIN + "/anime/" + videoId + "/play/" + order +
                    (code ? "?from=" + encodeURIComponent(code) : "");
      episodes.push({ title: epTitle, playPageUrl: playUrl });
    }
    if (!episodes.length) continue;
    lines.push({
      name: String(src.title || code || "线路 " + (s + 1)),
      episodes: episodes
    });
  }
  console.info("parseEpisodes: done", { id: videoId, lineCount: lines.length });
  return { lines: lines };
}
