// GiriGiri (ani.girigirilove.com) parser script
//
// The site is a React SPA. All data comes from a PHP JSON API on a separate
// origin (https://m3u8.girigirilove.com/api.php), so every stage uses
// skipInitialFetch and builds its own request:
//
//   search   GET /api.php/Vod/get_list?vod_name=<kw>&offset=0&limit=24
//   detail   GET /api.php/Vod/get_detail?vod_id=<id>
//   video    the detail payload already carries direct mp4 / m3u8 links,
//            so playPageUrl only encodes them for parseVideo to hand back.
//
// Detail payload shape:
//   vod_play_from: "chs$$$DB"          (one entry per play source)
//   vod_play_url : "01$https://.../01.mp4#02$https://.../02.mp4$$$1080P$https://.../playlist.m3u8"

const API_ORIGIN = "https://m3u8.girigirilove.com";
const SITE_ORIGIN = "https://ani.girigirilove.com";
const API_BASE = API_ORIGIN + "/api.php";
const SEARCH_LIMIT = 24;
const IS_FLUTTER = env.runtime === "flutter";

function apiHeaders() {
  return {
    Accept: "application/json",
    Referer: SITE_ORIGIN + "/",
    Origin: SITE_ORIGIN
  };
}

// Reads `code` / `info` from an API response and throws on anything unexpected.
function readApiPayload(resp, stage) {
  if (!resp || !resp.ok) {
    console.error("[" + stage + "] API request failed, status:", resp ? resp.status : null);
    throw new Error("接口请求失败（HTTP " + (resp ? resp.status : "无响应") + "）");
  }

  let payload = null;
  try {
    payload = resp.json();
  } catch (e) {
    console.error("[" + stage + "] response is not valid JSON:", String(e));
    throw new Error("接口返回了非 JSON 内容");
  }

  if (!payload || Number(payload.code) !== 1) {
    console.error("[" + stage + "] API returned an error code:", payload ? payload.code : null,
      "msg:", payload ? payload.msg : null);
    throw new Error("接口返回错误：" + (payload && payload.msg ? payload.msg : "未知错误"));
  }

  return payload.info;
}

// vod_play_from uses short codes; the site itself renders them as these labels.
function formatSourceName(raw) {
  const name = String(raw || "").trim();
  if (!name) return "";
  const mapped = name.replace(/chs|cht|db/gi, function (code) {
    return { chs: "简体", cht: "繁体", db: "杜比音效" }[code.toLowerCase()] || code;
  });
  if (mapped !== name) return mapped;
  if (/cht|繁體|繁体|繁中|traditional/i.test(name)) return "繁中";
  if (/chs|简体|簡體|简中|simplified/i.test(name)) return "简中";
  return name;
}

// Splits "vod_play_from" / "vod_play_url" into [{ name, episodes: [{ title, url }] }].
function parsePlaySources(vodPlayFrom, vodPlayUrl) {
  const fromParts = String(vodPlayFrom || "").split("$$$");
  const urlParts = String(vodPlayUrl || "").split("$$$");
  const sources = [];

  for (let i = 0; i < urlParts.length; i++) {
    const episodes = [];
    for (const entry of urlParts[i].split("#")) {
      if (!entry.trim()) continue;
      const fields = entry.split("$");
      // Episode names may themselves contain "$", so the URL is always the last field.
      const url = fields.length >= 2 ? fields.slice(1).join("$").trim() : "";
      const title = fields.length >= 2 ? fields[0].trim() : entry.trim();
      if (!url || !/^https?:\/\//i.test(url)) continue;
      episodes.push({ title: title || url, url: url });
    }
    if (!episodes.length) continue;

    const name = formatSourceName(fromParts[i]);
    sources.push({ name: name || ("线路 " + (sources.length + 1)), episodes: episodes });
  }

  return sources;
}

function parseSearch(ctx) {
  console.info("[parseSearch] ===== search started =====");
  const keyword = (ctx.keyword || "").trim();
  if (!keyword) {
    bgm.failSearch("请输入搜索关键词。");
  }

  const resp = http.get(API_BASE + "/Vod/get_list", {
    params: { vod_name: keyword, offset: 0, limit: SEARCH_LIMIT },
    headers: apiHeaders(),
    encoding: "utf-8",
    timeout: 20
  });

  const info = readApiPayload(resp, "parseSearch");
  const rows = info && Array.isArray(info.rows) ? info.rows : [];
  console.log("[parseSearch] keyword:", keyword, "total:", info ? info.total : null, "rows:", rows.length);

  const results = [];
  for (const row of rows) {
    const vodId = Number(row.vod_id);
    const title = String(row.vod_name || "").trim();
    if (!Number.isInteger(vodId) || vodId <= 0 || !title) continue;
    results.push({
      title: title,
      detailUrl: SITE_ORIGIN + "/detail/" + vodId
    });
  }

  console.info("[parseSearch] ===== search complete, results:", results.length, "=====");
  return results;
}

function parseEpisodes(ctx) {
  console.info("[parseEpisodes] ===== episode parsing started =====");
  const vodId = extractVodId(ctx.detailUrl || ctx.url);
  if (!vodId) {
    console.error("[parseEpisodes] could not extract vodId from:", ctx.detailUrl || ctx.url);
    throw new Error("无法从详情链接解析番剧 ID");
  }

  const resp = http.get(API_BASE + "/Vod/get_detail", {
    params: { vod_id: vodId, user_id: "" },
    headers: apiHeaders(),
    encoding: "utf-8",
    timeout: 20
  });

  const info = readApiPayload(resp, "parseEpisodes");
  const sources = parsePlaySources(info.vod_play_from, info.vod_play_url);
  console.log("[parseEpisodes] vodId:", vodId, "name:", info.vod_name, "play sources:", sources.length);

  if (!sources.length) {
    console.error("[parseEpisodes] no playable episodes, vod_play_from:", info.vod_play_from);
    throw new Error("该番剧暂无可用播放源");
  }

  const lines = sources.map(function (source) {
    return {
      name: source.name,
      episodes: source.episodes.map(function (episode) {
        return {
          title: episode.title,
          // The stream URL is embedded directly so parseVideo needs no extra request.
          playPageUrl: SITE_ORIGIN + "/play/" + vodId + "?stream=" + codec.urlEncode(episode.url)
        };
      })
    };
  });

  storage.set("lastVodId", vodId);
  console.info("[parseEpisodes] ===== episode parsing complete, lines:", lines.length, "=====");
  return { lines: lines };
}

function extractVodId(detailUrl) {
  const match = String(detailUrl || "").match(/\/detail\/(\d+)/);
  return match ? match[1] : "";
}

function parseVideo(ctx) {
  console.info("[parseVideo] ===== direct link parsing started =====");
  const playPageUrl = ctx.playPageUrl || ctx.url || "";
  const query = url.parseQuery(playPageUrl);
  // Flutter's url.parseQuery already percent-decodes values, so decoding again
  // corrupts signed stream URLs. Preserve the original Swift decoding path.
  const stream = query && query.stream
    ? (IS_FLUTTER ? String(query.stream) : codec.urlDecode(query.stream))
    : "";

  if (!stream || !/^https?:\/\/.+\.(m3u8|mp4)(\?|$)/i.test(stream)) {
    console.error("[parseVideo] no valid stream URL in playPageUrl:", playPageUrl);
    throw new Error("未能解析出有效的播放地址");
  }

  console.info("[parseVideo] ===== direct link parsing successful =====");
  console.info("[parseVideo] stream:", stream);
  return {
    url: stream,
    headers: {
      Referer: SITE_ORIGIN + "/",
      "User-Agent": ctx.userAgent
    }
  };
}
