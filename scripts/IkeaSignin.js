// 宜家家居自动签到 v11（公开实现 WillpowerJin/ql-scripts ikea/daily.py 实证：字段名 encryptData 非 encryptedBody、XOR 密钥是 JWT 里 partyUId 逐字节循环非 0x5A、明文只有 activityId/eventType=DAILY_SIGN_IN/gameplayId。v10 四处全错故 HTTP400。v11 按公开构造自己签，不依赖抓模板；模板抓到仍优先解 partyUId 刷新）
// v8（玩法字段是 gameplayType=DAILY_SIGN_IN、gameplayName=会员每日签到，认 gameplayType）
// v5 问题：只认 /activity?name= 才存活动 URL，抓不到就回退写死的
//   /gateway/signin-activity/v3.0/activity?name=sign_in_2026 —— 路径/活动名对不上，网关回 no Route matched；
//   且任意 /activity?name= 都覆盖保存值，别的活动请求会把签到活动冲掉；通知只报抓到 token，看不出活动请求没抓到。
// v6：打开签到页时把真实的 activity / participants / events 请求 URL 全存下来（签到活动优先、不被别的活动覆盖），
//   定时用存的 activity URL 原样请求，participants/events 按抓到的前缀+版本拼；没抓到活动请求就明说，不再猜 sign_in_年份；
//   存的 URL 若回 no Route 自动清掉并提示重抓；签后回查 lastSignInDate=今天才报成功。
const KEY = "ikea_signin_token";
const KEY_HDR = "ikea_signin_headers";
const KEY_ACT = "ikea_signin_activity_url";
const KEY_PART = "ikea_signin_participants_url";
const KEY_EVENT = "ikea_signin_events_url";
const KEY_NOTIFIED = "ikea_signin_notified";
const KEY_EVENT_REQ = "ikea_signin_events_req";
const KEY_EVENT_PENDING = "ikea_signin_events_pending";
const VER = "v12";
function diag(url, r, j) {
  const mm = String(url).match(/^https?:\/\/([^/]+)([^?]*)/) || [];
  const host = mm[1] || "", path = mm[2] || String(url).split("?")[0];
  const keys = j && typeof j === "object" ? Object.keys(j).join(",") : "";
  const msg = (j && (j.message || j.error || j.msg)) || "";
  return host + path + " HTTP" + (r ? r.statusCode : "?") + " keys=" + keys + (j && j.code !== undefined ? " code=" + j.code : "") + (msg ? " msg=" + String(msg).slice(0, 100) : "") + (r && r.body ? " body=" + String(r.body).replace(/\s+/g, " ").slice(0, 120) : "");
}
function ikeaEncrypt(payload, key) { const str = JSON.stringify(payload); let o = ""; for (let i = 0; i < str.length; i++) o += String.fromCharCode(str.charCodeAt(i) ^ key.charCodeAt(i % key.length)); return btoa(o); }
function ikeaDecrypt(b64, key) { const raw = atob(b64); let o = ""; for (let i = 0; i < raw.length; i++) o += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length)); return o; }
function partyUidOf(token) { const p = jwtPayload(token); const keys = ["partyUId", "partyUID", "party_uid", "partyUid", "user_id", "sub"]; for (let i = 0; i < keys.length; i++) if (p[keys[i]]) return String(p[keys[i]]); return ""; }
function notify(t, s, b) { $notify(t, s, b); }
function todayStr() {
  const t = new Date();
  return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
}
function pickBalance(obj) {
  const hits = [];
  (function walk(o, d) {
    if (!o || typeof o !== "object" || d > 4) return;
    for (const k in o) {
      const v = o[k];
      if (!/totalChance|pointsRedeemCount|reward|chance|redeem/i.test(k) && /point|integral|score|balance|coin|credit|remain|available/i.test(k) && (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v))) && Number(v) !== 0) {
        hits.push({k:k,v:Number(v)});
      } else if (v && typeof v === "object") walk(v, d + 1);
    }
  })(obj, 0);
  const tot=hits.filter(h=>/total|balance|available|remain/i.test(h.k)); const pool=tot.length?tot:hits.filter(h=>h.v>=50); if (!pool.length) return ""; pool.sort((a,b)=>b.v-a.v); return "积分 " + pool[0].v;
}
function jwtPayload(t) {
  try {
    let p = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    while (p.length % 4) p += "=";
    return JSON.parse(atob(p));
  } catch (e) { return {}; }
}
function parseQuery(url) {
  const q = {};
  (url.split("?")[1] || "").split("&").forEach(p => {
    const i = p.indexOf("=");
    if (i > 0) q[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1));
  });
  return q;
}
// 从抓到的真实 URL 拆出 origin+前缀+版本，如 https://bff.app.ikea.cn/gateway/xxx/v3.0/activity?name=..
// -> { root: "https://bff.app.ikea.cn/gateway/xxx/v3.0" }；没有版本段就退到 /activity 之前的部分
function rootOf(url) {
  const path = url.split("?")[0];
  const m = path.match(/^(https?:\/\/[^/]+(?:\/[^/]+)*?\/v\d+(?:\.\d+)?)\//);
  if (m) return m[1];
  const i = path.indexOf("/activity");
  return i > 0 ? path.slice(0, i) : path.replace(/\/[^/]*$/, "");
}
function isSignName(url) { return /sign/i.test(parseQuery(url).name || ""); }

if (typeof $response !== "undefined" && $response && typeof $request !== "undefined" && $request.url) {
  try { const pb = pickBalance(JSON.parse($response.body || "{}")); if (pb) $prefs.setValueForKey(pb, "ikea_points"); } catch (e) {}
  // events 响应确认：真签到/已签响应才把 pending 模板转正，避免存错动作
  if (/\/activity\/events$/.test($request.url.split("?")[0])) {
    let j = {}; try { j = JSON.parse($response.body || "{}"); } catch (e) {}
    if (($request.method || "GET").toUpperCase() !== "GET" && $request.body) {
      const cleanR = {}; const rh = $request.headers || {};
      for (const k in rh) { if (!/^(:|host$|content-length$|accept-encoding$|connection$)/i.test(k)) cleanR[k] = rh[k]; }
      $prefs.setValueForKey(JSON.stringify({ url: $request.url, method: $request.method, headers: cleanR, body: $request.body }), KEY_EVENT_REQ);
    }
    if (["0", "200", "5147"].indexOf(String(j.code)) >= 0) {
      const pend = $prefs.valueForKey(KEY_EVENT_PENDING) || "";
      if (pend) {
        $prefs.setValueForKey(pend, KEY_EVENT_REQ);
        const dk = todayStr() + ":eventreq";
        if ($prefs.valueForKey(KEY_NOTIFIED) !== dk) { $prefs.setValueForKey(dk, KEY_NOTIFIED); notify("宜家家居签到", "已确认真签到动作 ✅", $request.url.split("?")[0]); }
      }
    }
  }
  $done({});
} else if (typeof $request !== "undefined" && $request && $request.url) {
  const url = $request.url;
  const path = url.split("?")[0];
  const h = $request.headers || {};
  const auth = h["Authorization"] || h["authorization"] || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const isBff = /\/\/bff\.app\.ikea\.cn\//.test(url);

  // 活动查询请求：路径以 /activity 结尾（排除 participants/events 子路径）
  if (/\/activity$/.test(path)) {
    const old = $prefs.valueForKey(KEY_ACT) || "";
    // 签到活动优先：已有带 sign 的活动名时，别的活动请求不覆盖
    if (!old || isSignName(url) || !isSignName(old)) $prefs.setValueForKey(url, KEY_ACT);
  }
  const signFirst = (key, u) => { const old = $prefs.valueForKey(key) || ""; if (!old || isSignName(u) || !isSignName(old)) $prefs.setValueForKey(u, key); };
  if (/\/activity\/participants$/.test(path)) signFirst(KEY_PART, url);
  if (/\/activity\/events$/.test(path)) {
    signFirst(KEY_EVENT, url);
    // 存完整真实请求作模板（conf 已改 script-request-body，body 拿得到）；响应确认后转正
    if (($request.method || "GET").toUpperCase() !== "GET" && $request.body) {
      const cleanE = {}; for (const k in h) { if (!/^(:|host$|content-length$|accept-encoding$|connection$)/i.test(k)) cleanE[k] = h[k]; }
      const tplStr = JSON.stringify({ url, method: $request.method, headers: cleanE, body: $request.body });
      $prefs.setValueForKey(tplStr, KEY_EVENT_PENDING);
      $prefs.setValueForKey(tplStr, KEY_EVENT_REQ);
    }
  }

  if (token && token.length > 20 && (isBff && /\/activity(\/|$)/.test(path) || !$prefs.valueForKey(KEY))) {
    const clean = {};
    for (const k in h) { if (!/^(:|host$|content-length$|accept-encoding$|connection$)/i.test(k)) clean[k] = h[k]; }
    $prefs.setValueForKey(JSON.stringify(clean), KEY_HDR);
    $prefs.setValueForKey(token, KEY);
  }

  // 分级通知：当天只报一次，抓齐了会升级再报
  const hasAct = !!($prefs.valueForKey(KEY_ACT) || $prefs.valueForKey(KEY_PART));
  const hasTok = !!$prefs.valueForKey(KEY);
  if (hasTok) {
    const level = todayStr() + (hasAct ? ":full" : ":token");
    const notified = $prefs.valueForKey(KEY_NOTIFIED) || "";
    if (notified !== level && !(notified === todayStr() + ":full" && level === todayStr() + ":token")) {
      $prefs.setValueForKey(level, KEY_NOTIFIED);
      if (hasAct) notify("宜家家居签到", "已抓到登录态+活动请求 ✅", $prefs.valueForKey(KEY_EVENT_REQ) ? "含真签到模板，定时自动签" : "尚无真签到模板，未签时手动签一次抓模板");
      else notify("宜家家居签到", "已抓到登录态 ✅", "但还没抓到活动请求，请进宜家签到页停留几秒/下拉刷新");
    }
  }
  $done({});
} else {
  const token = $prefs.valueForKey(KEY) || "";
  const actUrl = $prefs.valueForKey(KEY_ACT) || "";
  const partUrl = $prefs.valueForKey(KEY_PART) || "";
  const eventUrl = $prefs.valueForKey(KEY_EVENT) || "";
  if (!token) { notify("宜家家居签到", "未抓到登录态 ⚠️", "请打开宜家小程序进签到页抓一次"); $done(); }
  else if (!actUrl && !partUrl) {
    notify("宜家家居签到", "只抓到登录态、未抓到活动请求 ⚠️", "请打开宜家小程序进签到页停留几秒，看到「活动请求也在」再等定时");
    $done();
  } else {
    const payload = jwtPayload(token);
    const uid = payload.sub || payload.userId || payload.uid || "";
    let savedHdr = {}; try { savedHdr = JSON.parse($prefs.valueForKey(KEY_HDR) || "{}"); } catch (e) {}
    const headers = Object.assign({}, savedHdr, { "Authorization": "Bearer " + token, "Content-Type": "application/json", "Accept": "application/json, text/plain, */*", "Origin": "https://res.app.ikea.cn", "Referer": "https://res.app.ikea.cn/" });
    if (!headers["User-Agent"] && !headers["user-agent"]) headers["User-Agent"] = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49";
    const zip = parseQuery(actUrl || partUrl).zipCode || "400052";
    const root = rootOf(actUrl || partUrl || eventUrl);
    const partOf = actId => root + "/activity/participants?activityId=" + actId + "&zipCode=" + zip;
    const fail = msg => { notify("宜家家居签到", "签到失败 ❌", msg); $done(); };

    const signWith = (actId, gid) => {
      $task.fetch({ url: partOf(actId), method: "GET", headers }).then(r2 => {
        let props = {};
        try { props = ((JSON.parse(r2.body).data || {}).properties) || {}; } catch (e) {}
        if (props.lastSignInDate === todayStr()) { notify("宜家家居签到", "今日已签到 👌", "连续 " + (props.consecutiveDays || "?") + " 天 " + (pickBalance(props) || $prefs.valueForKey("ikea_points") || "")); $done(); return; }
        if (!gid) { fail("未取到签到玩法信息 actId=" + actId); return; }
        // 优先重放抓到的真实 events 模板：能解 XOR 就刷新 activityId/gameplayId/actionTime 再编码；
        // 解不了就原样重放。无模板才用 v9 猜的构造（已知会被 400 拒，仅作诊断）。
        let tpl = null; try { tpl = JSON.parse($prefs.valueForKey(KEY_EVENT_REQ) || "null"); } catch (e) {}
        let evUrl = eventUrl || (root + "/activity/events"), evHeaders = headers, body = "", tplNote = "no-template";
        if (tpl && tpl.body) {
          evUrl = tpl.url || evUrl;
          evHeaders = Object.assign({}, tpl.headers || {}, { "Authorization": "Bearer " + token });
          body = tpl.body; tplNote = "template-verbatim";
          try {
            const bj = JSON.parse(tpl.body);
            const encField = bj.encryptData ? "encryptData" : (bj.encryptedBody ? "encryptedBody" : "");
            const puid = partyUidOf(token);
            if (encField && puid) {
              const dec = JSON.parse(ikeaDecrypt(bj[encField], puid));
              if (dec && (dec.activityId || dec.gameplayId)) {
                const payload = { activityId: isNaN(Number(actId)) ? actId : Number(actId), eventType: "DAILY_SIGN_IN", gameplayId: isNaN(Number(gid)) ? gid : Number(gid) };
                bj[encField] = ikeaEncrypt(payload, puid);
                body = JSON.stringify(bj); tplNote = "template-" + encField + "-refreshed";
              }
            }
          } catch (e) {}
        } else {
          const puid2 = partyUidOf(token);
          if (!puid2) { fail("token 里取不到 partyUId，无法构造 encryptData，请打开宜家签到页刷新登录态"); return; }
          const payload2 = { activityId: isNaN(Number(actId)) ? actId : Number(actId), eventType: "DAILY_SIGN_IN", gameplayId: isNaN(Number(gid)) ? gid : Number(gid) };
          body = JSON.stringify({ encryptData: ikeaEncrypt(payload2, puid2) });
          tplNote = "constructed-encryptData";
        }
        $task.fetch({ url: evUrl, method: "POST", headers: evHeaders, body }).then(r3 => {
          let j = {};
          try { j = JSON.parse(r3.body); } catch (e) {}
          const ok = String(j.code) === "0" || String(j.code) === "200";
          const already = String(j.code) === "5147";
          if (!ok && !already) { fail(diag(evUrl, r3, j) + " code=" + j.code + " " + tplNote); return; }
          // 回查确认：lastSignInDate 变成今天才算真签到
          $task.fetch({ url: partOf(actId), method: "GET", headers }).then(r4 => {
            let p2 = {};
            try { p2 = ((JSON.parse(r4.body).data || {}).properties) || {}; } catch (e) {}
            if (p2.lastSignInDate === todayStr()) {
              notify("宜家家居签到", ok ? "签到成功 🎉" : "今日已签到 👌", "连续 " + (p2.consecutiveDays || props.consecutiveDays || "?") + " 天 " + (pickBalance(p2) || pickBalance(j) || $prefs.valueForKey("ikea_points") || ""));
            } else {
              notify("宜家家居签到", "⚠️ 接口回成功但回查未见今日签到", "连续 " + (p2.consecutiveDays || "?") + " 天，请手动确认");
            }
            $done();
          }, () => { notify("宜家家居签到", "⚠️ 已发签到请求但回查失败", pickBalance(j)); $done(); });
        }, e => fail("请求失败 " + e));
      }, e => fail("请求失败 " + e));
    };

    if (actUrl) {
      // 用抓到的真实活动 URL 原样请求
      $task.fetch({ url: actUrl, method: "GET", headers }).then(r1 => {
        if (/no Route matched/i.test(r1.body || "")) {
          $prefs.setValueForKey("", KEY_ACT);
          fail("存的活动路由已失效（no Route），已清掉，请打开宜家签到页重抓一次");
          return;
        }
        let d = {};
        try { d = JSON.parse(r1.body).data || {}; } catch (e) {}
        const games = d.gameplayList || d.gameplays || d.playList || [];
        let gid = null;
        const exact = games.filter(g => String(g.gameplayType || g.type || "") === "DAILY_SIGN_IN")[0];
        if (exact) gid = exact.id || exact.gameplayId;
        if (!gid) games.forEach(g => { if (!gid && /sign|daily|check/i.test(String(g.type || g.gameplayType || "") + " " + String(g.name || g.gameplayName || ""))) gid = g.id || g.gameplayId; });
        if (!gid && games.length === 1) gid = games[0].id || games[0].gameplayId;
        if (!d.id || !gid) { fail(diag(actUrl, r1, (() => { try { return JSON.parse(r1.body); } catch (e) { return {}; } })()) + " actId=" + (d.id || "?") + " games=" + games.length + " dataKeys=" + Object.keys(d).join(",")); return; }
        signWith(d.id, gid);
      }, e => fail("请求失败 " + e));
    } else {
      // 只有 participants URL：能查状态，activityId 在参数里；玩法 ID 需活动请求，未签时提示补抓
      const actId = parseQuery(partUrl).activityId;
      if (!actId) { fail("存的参与者请求缺 activityId，请打开宜家签到页重抓一次"); }
      else signWith(actId, null);
    }
  }
}
