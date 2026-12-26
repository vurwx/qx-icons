// 微博用户任务中心签到红包 v12（v11 实测 errmsg=今天已经签过到啦 却误报可能未真正签到；v12 已签 errmsg 直接报今日已签到且每天只提醒一次。原 v11：v10 实测 checkin/add 回 errmsg/errno 结构被拒：旧 gsid/s 等公共参数过期。v11 从任意 api.weibo.cn 请求持续抓最新公共参数 gsid/s/from/wm/c/i/aid/ua/v_p 与 Cookie，签到先原样、被拒再合并最新公共参数重试；通知带 errmsg/errno 原文）
// v2 问题：签到接口只回「操作成功」，data 为空，没有余额字段。
// v4：额外抓任务中心页面的 GET 查询接口（打开任务中心时自动存）
// 签到后重放该查询，从返回里提取红包/积分余额一并通知。
function pickBalance(obj){const hits=[];(function walk(o,d){if(!o||typeof o!=="object"||d>5)return;for(const k in o){const v=o[k];if(/point|integral|score|balance|coin|credit|amount|money|redpacket|hongbao|cash|wallet|remain|reward|total_?money|fen/i.test(k)&&(typeof v==="number"||/^\d+(\.\d+)?$/.test(String(v))))hits.push(k+"="+v);else if(typeof v==="object")walk(v,d+1);}})(obj,0);return hits.slice(0,4).join(" ");}
function cleanH(h){const o={};for(const k in (h||{})){if(/^(:|host$|content-length$|accept-encoding$|connection$)/i.test(k))continue;o[k]=h[k];}return o;}
const KEY_REQ = "weibo_task_signin_req";
const KEY_QRY = "weibo_task_query_req";
const KEY_SEEN = "weibo_task_seen_paths";
const KEY_CONF = "weibo_task_confirmed";
const KEY_COMMON = "weibo_task_common_params";
const VER = "v13";
const KEY_NOTIFIED = "weibo_task_notified_date";
function alreadySigned(j){const e=j&&(j.errmsg||j.msg||j.message||j.error);return !!e&&/已经签过|已签到|重复签到/.test(String(e));}
function notifyOnce(head,body){const d=new Date();const today=d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate();if($prefs.valueForKey(KEY_NOTIFIED)===today)return;$prefs.setValueForKey(today,KEY_NOTIFIED);$notify("微博任务中心签到",head,body);}
function diag(url, r, j) {
  const mm = String(url).match(/^https?:\/\/([^/]+)([^?]*)/) || [];
  const host = mm[1] || "", path = mm[2] || String(url).split("?")[0];
  const err = j && (j.errmsg || j.msg || j.message || j.error);
  return host + path + " HTTP" + (r ? r.statusCode : "?") + " ok=" + (j && j.ok !== undefined ? j.ok : "?") + (j && j.errno !== undefined ? " errno=" + j.errno : "") + (j && j.errtype !== undefined ? " errtype=" + j.errtype : "") + (j && j.isblock !== undefined ? " isblock=" + j.isblock : "") + (err ? " errmsg=" + String(err).slice(0, 100) : "") + (!err && r && r.body ? " body=" + String(r.body).replace(/\s+/g, " ").slice(0, 120) : "");
}
function findNum(obj, name) {
  let found = null;
  (function walk(o, d) { if (!o || typeof o !== "object" || d > 5 || found !== null) return; for (const k in o) { if (k === name && /^\d+(\.\d+)?$/.test(String(o[k]))) { found = Number(o[k]); return; } if (o[k] && typeof o[k] === "object") walk(o[k], d + 1); } })(obj, 0);
  return found;
}
const COMMON_KEYS = ["gsid","s","from","wm","c","i","aid","ua","v_p","lang","networktype","skin","oldwm","cum","uid"];
function parseForm(str) { const o = {}; String(str || "").split("&").forEach(p => { const i = p.indexOf("="); if (i > 0) { try { o[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1)); } catch (e) { o[p.slice(0, i)] = p.slice(i + 1); } } }); return o; }
function captureCommon(url, headers, body) {
  if (!/\/\/api\.weibo\.cn\//.test(url)) return;
  const q = parseForm((url.split("?")[1] || ""));
  const b = parseForm(body && body.indexOf("=") >= 0 && body[0] !== "{" ? body : "");
  const params = {};
  COMMON_KEYS.forEach(k => { if (q[k]) params[k] = q[k]; else if (b[k]) params[k] = b[k]; });
  if (!params.gsid && !params.s) return;
  let old = {}; try { old = JSON.parse($prefs.valueForKey(KEY_COMMON) || "{}"); } catch (e) {}
  const merged = Object.assign({}, old.params || {}, params);
  const hdrs = Object.assign({}, old.headers || {});
  for (const k in (headers || {})) if (/^(cookie|user-agent)$/i.test(k)) hdrs[k] = headers[k];
  $prefs.setValueForKey(JSON.stringify({ params: merged, headers: hdrs, at: Date.now() }), KEY_COMMON);
}
function mergeCommon(url, body, common) {
  const params = (common && common.params) || {};
  let u = url, bd = body || "";
  COMMON_KEYS.forEach(k => {
    if (!params[k]) return;
    const enc = encodeURIComponent(params[k]);
    const reU = new RegExp("([?&]" + k + "=)[^&]*");
    if (reU.test(u)) u = u.replace(reU, "$1" + enc);
    const reB = new RegExp("((?:^|&)(" + k + ")=)[^&]*");
    if (reB.test(bd)) bd = bd.replace(reB, "$1" + enc);
    else if (!reU.test(url) && (k === "gsid" || k === "s")) u += (u.indexOf("?") >= 0 ? "&" : "?") + k + "=" + enc;
  });
  const nowS = String(Math.floor(Date.now() / 1000)), nowMs = String(Date.now());
  const refreshT = t => String(t || "").replace(/([?&](?:t|timestamp|ts|time)=)(\d{10,13})/g, (m, a, b2) => a + (b2.length > 10 ? nowMs : nowS)).replace(/^((?:t|timestamp|ts|time)=)(\d{10,13})/, (m, a, b2) => a + (b2.length > 10 ? nowMs : nowS));
  return { url: refreshT(u), body: refreshT(bd) };
}
if (typeof $response !== "undefined" && $response && typeof $request !== "undefined") {
  const body = $response.body || "";
  const url = $request.url || "";
  if (/\/checkin\/add\/?$/.test(url.split("?")[0])) {
    let j = {}; try { j = JSON.parse(body); } catch (e) {}
    const dataStr = JSON.stringify(j.data || "");
    if (j.ok === 1 || dataStr.length > 10 || /红包|奖励|reward|amount/i.test(body)) {
      $prefs.setValueForKey(JSON.stringify({ url, method: $request.method, headers: cleanH($request.headers), body: $request.body || "" }), KEY_REQ);
      $prefs.setValueForKey("1", KEY_CONF);
      notifyOnce("已确认真签到动作 ✅", "");
    }
  }
  $done({});
} else if (typeof $request !== "undefined") {
  const url = $request.url || "";
  const path = url.split("?")[0];
  const method = ($request.method || "GET").toUpperCase();
  captureCommon(url, $request.headers, $request.body || "");
  if (/checkin|sign|task|redpacket|welfare|point/i.test(path)) {
    let seen = [];
    try { seen = JSON.parse($prefs.valueForKey(KEY_SEEN) || "[]"); } catch (e) {}
    if (seen.indexOf(path) === -1) {
      seen.push(path);
      $prefs.setValueForKey(JSON.stringify(seen.slice(-30)), KEY_SEEN);
      $notify("微博任务中心", "抓到接口", path);
    }
    if (/\/checkin\/add\/?$/.test(path)) {
      // 每次都刷新动作（新 Cookie/头），确认标记独立保留
      $prefs.setValueForKey(JSON.stringify({
        url: url, method: $request.method, headers: cleanH($request.headers), body: $request.body || ""
      }), KEY_REQ);
      notifyOnce("已抓到签到动作 ✅", "");
    } else if (method === "GET" && /checkin|sign|welfare/i.test(path) && /info|status|balance|detail|record|home|index/i.test(path) && !/timeline|statuses/i.test(path)) {
      $prefs.setValueForKey(JSON.stringify({
        url: url, method: "GET", headers: cleanH($request.headers)
      }), KEY_QRY);
    }
  }
  $done({});
} else {
  const saved = $prefs.valueForKey(KEY_REQ);
  if (!saved) {
    $notify("微博任务中心签到", "还没抓到签到动作 ❌", "打开微博用户任务中心点一次签到抓取");
    $done();
  } else {
    let req = {};
    try { req = JSON.parse(saved); } catch (e) {}
    if ($prefs.valueForKey(KEY_CONF) !== "1") {
      $notify("微博任务中心签到", "动作未经响应确认 ⚠️", "打开任务中心手动签一次，看到「已确认真签到动作」后再等定时");
      $done(); return;
    }
    if (!/\/checkin\/add\/?$/.test((req.url || "").split("?")[0])) {
      $prefs.setValueForKey("", KEY_REQ); $prefs.setValueForKey("", KEY_CONF);
      $notify("微博任务中心签到", "旧抓取已作废 ❌", "之前存的不是真签到动作，打开任务中心手动签一次重抓");
      $done(); return;
    }
    const qryRaw = $prefs.valueForKey(KEY_QRY);
    const query = cb => {
      if (!qryRaw) { cb(null, null); return; }
      let q = {}; try { q = JSON.parse(qryRaw); } catch (e) {}
      $task.fetch({ url: q.url, method: "GET", headers: q.headers || {} }).then(r2 => {
        let j2 = {}; try { j2 = JSON.parse(r2.body); } catch (e) {}
        cb(r2, j2);
      }, () => cb(null, null));
    };
    const verifiedOf = (j2, before) => {
      if (!j2) return false;
      const inScore = findNum(j2, "in_score");
      if (inScore !== null && inScore > 0) return true;
      if (before !== null) { const sc = findNum(j2, "score"); if (sc !== null && before.score !== null && sc > before.score) return true; }
      let v = false;
      (function walk(o, d) { if (!o || typeof o !== "object" || d > 5 || v) return; for (const k in o) { const val = o[k]; if (/checkin|sign/i.test(k) && (val === true || val === 1 || val === "1" || /^(true|done|signed|checked)$/i.test(String(val)))) v = true; else if (val && typeof val === "object") walk(val, d + 1); } })(j2, 0);
      return v;
    };
    query((qr0, qj0) => {
      const before = qj0 ? { in_score: findNum(qj0, "in_score"), score: findNum(qj0, "score") } : null;
      if (before && before.in_score !== null && before.in_score > 0) {
        $notify("微博任务中心签到", "今日已签到 👌", "");
        $done(); return;
      }
      // 原样重放优先（刷 t 可能破签名）；非 ok 才刷 t 重试一次
      const doSign = (url2, body2, label) => {
        $task.fetch({ url: url2, method: req.method || "POST", headers: req.headers || {}, body: body2 || "" }).then(r => {
          let j = {}; try { j = JSON.parse(r.body); } catch (e) {}
          if (j.ok !== 1 && label === "verbatim") {
            let common = {}; try { common = JSON.parse($prefs.valueForKey(KEY_COMMON) || "{}"); } catch (e) {}
            if (common.params && (common.params.gsid || common.params.s)) {
              const merged = mergeCommon(req.url, req.body, common);
              const hdrs = req.headers || {}; // 不换 Cookie/X-Validator：微博签名与路径绑定，换别的请求的头必被拒（weibotalk 公开实现教训）
              $task.fetch({ url: merged.url, method: req.method || "POST", headers: hdrs, body: merged.body || "" }).then(r2b => {
                let j2b = {}; try { j2b = JSON.parse(r2b.body); } catch (e) {}
                query((qr, qj) => {
                  const bal = (qj && pickBalance(qj)) || pickBalance(j2b);
                  const verified = verifiedOf(qj, before);
                  if (alreadySigned(j) || alreadySigned(j2b)) { $notify("微博任务中心签到", "今日已签到 👌", ""); $done(); return; }
                  const head = verified ? (j2b.ok === 1 ? "签到成功 🎉" : "今日已签到 👌") : "⚠️ 可能未真正签到";
                  if (verified) $notify("微博任务中心签到", head, ""); else $notify("微博任务中心签到", head, diag(req.url, r, j) + " verbatim被拒后fresh-common: " + diag(merged.url, r2b, j2b) + (bal ? " 余额 " + bal : "") + " in_score未增，请看明细");
                  $done();
                });
              }, e2 => { $notify("微博任务中心签到", "请求失败 ❌", "fresh-common " + String(e2) + " verbatim: " + diag(req.url, r, j)); $done(); });
              return;
            }
          }
          query((qr, qj) => {
            const bal = (qj && pickBalance(qj)) || pickBalance(j);
            const verified = verifiedOf(qj, before);
            if (alreadySigned(j)) { $notify("微博任务中心签到", "今日已签到 👌", ""); $done(); return; }
            const head = verified ? (j.ok === 1 ? "签到成功 🎉" : "今日已签到 👌") : "⚠️ 可能未真正签到";
            if (verified) $notify("微博任务中心签到", head, ""); else $notify("微博任务中心签到", head, diag(req.url, r, j) + " " + label + (bal ? " 余额 " + bal : "") + " in_score未增，请看明细");
            $done();
          });
        }, e => { $notify("微博任务中心签到", "请求失败 ❌", label + " " + String(e)); $done(); });
      };
      doSign(req.url, req.body, "verbatim");
    });
  }
}
