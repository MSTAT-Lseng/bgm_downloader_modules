// Animoe (animoe.org) parser script
// Search (image captcha + Cookie verification) -> detail page multi-line episode list -> play page player_aaaa direct link
// Logs are output via console.log/debug/info/warn/error and can be viewed in Settings -> View Logs -> BgmSourceParser

console.info("Animoe source script loaded", { version: "1.0.0", site: "https://animoe.org" });

// Check whether the response is a captcha/blocked page
function isCaptchaPage(htmlText) {
  const captcha = !!htmlText && (
    htmlText.indexOf("mac_verify") !== -1 ||
    htmlText.indexOf("系统安全验证") !== -1 ||
    htmlText.indexOf("访问此数据需要输入验证码") !== -1
  );
  if (captcha) {
    console.warn("isCaptchaPage: captcha/blocked page detected", { htmlLength: htmlText.length });
  }
  return captcha;
}

// Phase 0: Cookie verification. MacCMS search captcha is bound to the PHPSESSID session;
// once the user passes verification in the WebView, all search requests in that session work.
// Note: the site enforces a 3-second interval between search requests, and verificationUrl points
// to search.html. Probing it with http.get here would consume one search quota and cause the
// following real search to be rate-limited (returning "search interval is 3 seconds" with no results).
// So this only performs a local Cookie check: having a PHPSESSID means verified. When it really
// expires, parseSearch/parseVideo detects the captcha page and calls
// bgm.invalidateCookiesAndRequireVerification to run WebView verification again.
function verifyCookie(ctx) {
  console.info("verifyCookie: starting local Cookie check", {
    hasCookies: !!ctx.cookies,
    hasPHPSESSIDInJar: !!(ctx.cookies && ctx.cookies.PHPSESSID),
    hasCookieHeader: !!ctx.cookieHeader,
    verificationUrl: ctx.verificationUrl
  });
  // Only log whether the Cookie exists; never print the session credential itself
  if (ctx.cookies && ctx.cookies.PHPSESSID) {
    console.info("verifyCookie: PHPSESSID found in cookie jar, treating as verified");
    return true;
  }
  if (ctx.cookieHeader && /PHPSESSID=/.test(ctx.cookieHeader)) {
    console.info("verifyCookie: PHPSESSID found in cookieHeader, treating as verified");
    return true;
  }
  console.warn("verifyCookie: no PHPSESSID found, WebView captcha verification required");
  return false;
}

// Phase 1: search. Result cards are div.module-card-item; title links point to /info/{id}.html
function parseSearch(ctx) {
  console.info("parseSearch: start", {
    keyword: ctx.keyword,
    url: ctx.url,
    status: ctx.status,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  if (ctx.status === 403 || isCaptchaPage(ctx.html)) {
    console.warn("parseSearch: search blocked (403 or captcha page), invalidating cookies and requesting re-verification", {
      status: ctx.status
    });
    bgm.invalidateCookiesAndRequireVerification("Animoe search captcha has expired, please verify again");
  }
  const doc = html.parse(ctx.html, ctx.url);
  const cards = doc.select(".module-card-item");
  console.debug("parseSearch: .module-card-item match count", cards.length);
  const results = [];
  let idx = 0;
  for (const card of cards) {
    const a = card.selectFirst(".module-card-item-title a[href]");
    if (!a) {
      console.debug("parseSearch: card", idx, "has no title link, skipping");
      idx++;
      continue;
    }
    const title = (a.text() || "").trim();
    if (!title) {
      console.debug("parseSearch: card", idx, "has empty title, skipping");
      idx++;
      continue;
    }
    let detailUrl = a.absUrl("href");
    if (!detailUrl) detailUrl = url.resolve(a.attr("href"), ctx.url);
    if (!detailUrl) {
      console.warn("parseSearch: card", idx, "detail page URL resolution failed", a.attr("href"));
      idx++;
      continue;
    }
    results.push({ title: title, detailUrl: detailUrl });
    console.debug("parseSearch: result", idx, { title: title, detailUrl: detailUrl });
    idx++;
  }
  console.info("parseSearch: done, result count", results.length);
  return results;
}

// Phase 2: episodes. Line tabs .module-tab-items-box .module-tab-item map one-to-one to .module-play-list;
// episode links are /play/{id}-{sid}-{nid}.html
function parseEpisodes(ctx) {
  console.info("parseEpisodes: start", {
    url: ctx.url,
    htmlLength: ctx.html ? ctx.html.length : 0
  });
  if (isCaptchaPage(ctx.html)) {
    console.warn("parseEpisodes: page blocked by captcha");
  }
  const doc = html.parse(ctx.html, ctx.url);

  const tabNames = doc.select(".module-tab-items-box .module-tab-item").map(function (el) {
    // Tab text looks like "SubtitleGroup13" / "Other13"; strip the trailing episode count
    return el.text().trim().replace(/\d+$/, "").trim();
  });
  console.debug("parseEpisodes: line tabs", tabNames);

  const lists = doc.select(".module-play-list");
  console.debug("parseEpisodes: .module-play-list count", lists.length);
  const lines = [];
  for (let i = 0; i < lists.length; i++) {
    const episodes = [];
    for (const a of lists[i].select("a.module-play-list-link[href]")) {
      const title = (a.text() || "").trim();
      if (!title) continue;
      let playPageUrl = a.absUrl("href");
      if (!playPageUrl) playPageUrl = url.resolve(a.attr("href"), ctx.url);
      if (!playPageUrl) {
        console.warn("parseEpisodes: line", i, "episode URL resolution failed", a.attr("href"));
        continue;
      }
      episodes.push({ title: title, playPageUrl: playPageUrl });
    }
    if (!episodes.length) {
      console.warn("parseEpisodes: line", i, "has no episodes, skipping");
      continue;
    }
    const lineName = tabNames[i] || ("Line " + (i + 1));
    lines.push({ name: lineName, episodes: episodes });
    console.debug("parseEpisodes: line", i, { name: lineName, episodeCount: episodes.length });
  }
  if (lines.length) {
    console.info("parseEpisodes: done (multi-line)", { lineCount: lines.length });
    return { lines: lines };
  }

  // Fallback: if no line structure exists, return all play links flat
  console.warn("parseEpisodes: no line structure found, using flat fallback");
  const flat = [];
  for (const a of doc.select("a.module-play-list-link[href]")) {
    const title = (a.text() || "").trim();
    if (!title) continue;
    flat.push({
      title: title,
      playPageUrl: a.absUrl("href") || url.resolve(a.attr("href"), ctx.url)
    });
  }
  console.info("parseEpisodes: done (flat fallback)", { episodeCount: flat.length });
  return flat;
}

// Extract the var player_aaaa = {...} JSON object from script text (brace matching, avoiding nested vod_data interference)
function extractPlayerData(code) {
  const marker = "player_aaaa";
  let pos = 0;
  let occurrences = 0;
  while ((pos = code.indexOf(marker, pos)) !== -1) {
    occurrences++;
    const eq = code.indexOf("=", pos + marker.length);
    const start = eq !== -1 ? code.indexOf("{", eq) : -1;
    if (start === -1) {
      console.debug("extractPlayerData: no { found after player_aaaa occurrence", occurrences, ", skipping");
      pos += marker.length;
      continue;
    }
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < code.length; i++) {
      const c = code.charAt(i);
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
            const data = JSON.parse(code.slice(start, i + 1));
            if (data && typeof data === "object") {
              console.info("extractPlayerData: parsed player_aaaa successfully", {
                codeLength: code.length,
                occurrence: occurrences,
                keys: Object.keys(data)
              });
              return data;
            }
          } catch (e) {
            console.debug("extractPlayerData: JSON parse failed for occurrence", occurrences, ", trying next", String(e));
          }
          break;
        }
      }
    }
    pos += marker.length;
  }
  console.debug("extractPlayerData: player_aaaa not extracted", {
    codeLength: code.length,
    occurrences: occurrences
  });
  return null;
}

// Phase 3: play URL. The url field of the inline var player_aaaa on the play page is the direct m3u8 link (encrypt=0)
function parseVideo(ctx) {
  console.info("parseVideo: start", {
    url: ctx.url,
    htmlLength: ctx.html ? ctx.html.length : 0,
    userAgent: ctx.userAgent
  });
  if (isCaptchaPage(ctx.html)) {
    console.warn("parseVideo: access blocked by captcha, invalidating cookies and requesting re-verification");
    bgm.invalidateCookiesAndRequireVerification("Animoe access verification has expired, please verify again");
  }
  let data = null;
  const doc = html.parse(ctx.html, ctx.url);
  const scripts = doc.select("script");
  console.debug("parseVideo: script tag count", scripts.length);
  for (const script of scripts) {
    data = extractPlayerData(script.data());
    if (data) break;
  }
  if (!data) {
    console.warn("parseVideo: player_aaaa not found in scripts, trying full page text");
    data = extractPlayerData(ctx.html || "");
  }
  if (!data || !data.url) {
    console.error("parseVideo: failed to extract player URL (player_aaaa)", {
      hasData: !!data,
      url: ctx.url
    });
    throw new Error("Failed to extract player URL (player_aaaa)");
  }

  const playUrl = String(data.url);
  console.info("parseVideo: play URL extracted", {
    from: data.from,
    flag: data.flag,
    encrypt: data.encrypt,
    url: playUrl
  });
  const result = {
    url: playUrl,
    headers: {
      Referer: ctx.url,
      "User-Agent": ctx.userAgent
    }
  };
  console.debug("parseVideo: result", result);
  return result;
}
