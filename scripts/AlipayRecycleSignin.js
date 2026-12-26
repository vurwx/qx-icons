// 猿回收（回收猿）+ 绿蜜蜂回收 自动签到 v29（v28 实测绿蜜蜂缺 access-token 头、猿回收授权失败：conf 只有 script-request-body 抓不到请求头，v29 conf 加 script-request-header 且 at 同步写 access-token 头。绿蜜蜂签到 m=toSign：公开脚本 lcmovie/YYB-GO-Script-i wx-script/lmf.py 实证，v27 用 m=signInEveryDay 是错的动作名；已签看 data.is_sign=="yes"；失败通知带 msg 原文+body 摘要且结果放正文不截断）
// v8 抓取已通（猿回收登录态+动作均保存），但 Gist 上是按逻辑重构的版本、与本地 v8 有实质差异导致重放全失败：
// ①猿回收 signHsy 被改成 参数串+"&key="+密钥 后 MD5 大写（本地原版：参数串+密钥直接拼、MD5 小写），且重放不刷新 timestamp 用旧值 →「授权失败」；
// ②绿蜜蜂先直签再用不存在的 m=signInEveryDayQuery 回查（本地原版先 m=getSignInEveryDayInfo 查、签后同接口回查），
//   抓取存的请求头未清 HTTP/2 伪头（:authority 等）重放时 $task.fetch 直接抛对象，catch 里 "异常 "+err →「请求异常 [object Object]」。
// v9：签名恢复本地原版；重放刷新已有 time/timestamp/ts/t 参数（保秒/毫秒位数，不新增参数）；cleanH 抓取+重放都清伪头（已存的旧头也能救）；
// 绿蜜蜂存完整 SignInEveryDay URL 作模板、只替换 m 值（保住 URL 里的 token 等参数，兼容旧版只存 origin / 存 &m= 前缀两种 KEY_LMF_BASE）；
// 猿回收动作连 method 一起存、按原 method 重放；所有错误 JSON.stringify 展开。未实测前不算修好，明早对明细验收。
const KEY_LMF = "lmf_signin_headers";
const KEY_HSY = "hsy_signin_headers";
const KEY_HSY_URL = "hsy_signin_url";
const KEY_HSY_NOTIFIED = "hsy_signin_notified_date";
const KEY_HSY_QRY = "hsy_query_url";
const KEY_LMF_BASE = "lmf_signin_base";
const KEY_LMF_URL = "lmf_signin_url";
const KEY_HSY_REQ = "hsy_signin_req";
const KEY_LMF_NOTIFIED = "lmf_signin_notified_date";
const KEY_HSY_USER = "hsy_signin_username";
const KEY_HSY_PARAMS = "hsy_signin_params";
const KEY_HSY_BODY = "hsy_signin_body";
const KEY_LMF_AT = "lmf_signin_at";
const KEY_LMF_REQ = "lmf_signin_req";
const VER = "v33";
const LMF_APP_ID="75762944";
const LMF_APP_SECRET="ZNsLuCwAnnrDuQuyvTQcGpthsmASHSeG";
const LMF_RAND="lv_mi_feng_uni_app";
function diag(url, r, j) {
  const mm = String(url).match(/^https?:\/\/([^/]+)([^?]*)/) || [];
  const host = mm[1] || "", path = mm[2] || String(url).split("?")[0];
  const msg = j && (j.msg || j.message || j.error || j.errmsg);
  const code = j && (j.code !== undefined ? j.code : (j.errno !== undefined ? j.errno : ""));
  const raw = r && r.body ? " body=" + String(r.body).replace(/\s+/g, " ").slice(0, 120) : "";
  return host + path + " HTTP" + (r ? r.statusCode : "?") + (code !== "" ? " code=" + code : "") + (msg ? " msg=" + String(msg).slice(0, 100) : "") + raw;
}
const HSY_SECRET = "eWmQ2b9R0KX5JvF3aLc";
const HSY_WX_APPKEY="1079fb245839e765";
const HSY_WX_SECRET="UppwYkfBlk";
function notify(t, s, b) { $notify(t, s, b); }
function cleanH(h){const o={};for(const k in (h||{})){if(/^(:|host$|content-length$|accept-encoding$|connection$|proxy-connection$)/i.test(k))continue;o[k]=h[k];}return o;}
function errStr(e){try{return typeof e==="string"?e:JSON.stringify(e);}catch(_){return String(e);}}
function pickBalance(obj) {
  const hits = [];
  (function walk(o, d) {
    if (!o || typeof o !== "object" || d > 4) return;
    for (const k in o) {
      const v = o[k];
      if (/point|integral|score|balance|coin|credit|amount|money|hongbao|redpacket|cash|wallet|remain|reward|jifen|fen/i.test(k) && (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v)))) {
        hits.push({k:k,v:Number(v)});
      } else if (v && typeof v === "object") walk(v, d + 1);
    }
  })(obj, 0);
  const tot=hits.filter(h=>/total|balance|available|remain/i.test(h.k)&&!/get_/i.test(h.k)); const pool=tot.length?tot:hits.filter(h=>h.v>=50&&!/get_/i.test(h.k)); if(!pool.length)return ""; pool.sort((a,b)=>b.v-a.v); return "积分 "+pool[0].v;
}
function md5cycle(x, k) {
  let a = x[0], b = x[1], c = x[2], d = x[3];
  a = ff(a, b, c, d, k[0], 7, -680876936); d = ff(d, a, b, c, k[1], 12, -389564586); c = ff(c, d, a, b, k[2], 17, 606105819); b = ff(b, c, d, a, k[3], 22, -1044525330);
  a = ff(a, b, c, d, k[4], 7, -176418897); d = ff(d, a, b, c, k[5], 12, 1200080426); c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
  a = ff(a, b, c, d, k[8], 7, 1770035416); d = ff(d, a, b, c, k[9], 12, -1958414417); c = ff(c, d, a, b, k[10], 17, -42063); b = ff(b, c, d, a, k[11], 22, -1990404162);
  a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101); c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);
  a = gg(a, b, c, d, k[1], 5, -165796510); d = gg(d, a, b, c, k[6], 9, -1069501632); c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
  a = gg(a, b, c, d, k[5], 5, -701558691); d = gg(d, a, b, c, k[10], 9, 38016083); c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
  a = gg(a, b, c, d, k[9], 5, 568446438); d = gg(d, a, b, c, k[14], 9, -1019803690); c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
  a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784); c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);
  a = hh(a, b, c, d, k[5], 4, -378558); d = hh(d, a, b, c, k[8], 11, -2022574463); c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
  a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353); c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
  a = hh(a, b, c, d, k[13], 4, 681279174); d = hh(d, a, b, c, k[0], 11, -358537222); c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
  a = hh(a, b, c, d, k[9], 4, -640364487); d = hh(d, a, b, c, k[12], 11, -421815835); c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);
  a = ii(a, b, c, d, k[0], 6, -198630844); d = ii(d, a, b, c, k[7], 10, 1126891415); c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
  a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606); c = ii(c, d, a, b, k[10], 15, -1051523); b = ii(b, c, d, a, k[1], 21, -2054922799);
  a = ii(a, b, c, d, k[8], 6, 1873313359); d = ii(d, a, b, c, k[15], 10, -30611744); c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
  a = ii(a, b, c, d, k[4], 6, -145523070); d = ii(d, a, b, c, k[11], 10, -1120210379); c = ii(c, d, a, b, k[2], 15, 718787259); b = ii(b, c, d, a, k[9], 21, -343485551);
  x[0] = add32(a, x[0]); x[1] = add32(b, x[1]); x[2] = add32(c, x[2]); x[3] = add32(d, x[3]);
}
function cmn(q, a, b, x, s, t) { a = add32(add32(a, q), add32(x, t)); return add32((a << s) | (a >>> (32 - s)), b); }
function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
function md51(s) {
  const txt = "";
  const n = s.length, state = [1732584193, -271733879, -1732584194, 271733878];
  let i;
  for (i = 64; i <= s.length; i += 64) md5cycle(state, md5blk(s.substring(i - 64, i)));
  s = s.substring(i - 64);
  const tail = new Array(16).fill(0);
  for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
  tail[i >> 2] |= 0x80 << ((i % 4) << 3);
  if (i > 55) { md5cycle(state, tail); tail.fill(0); }
  tail[14] = n * 8;
  md5cycle(state, tail);
  return state;
}
function md5blk(s) {
  const md5blks = [];
  for (let i = 0; i < 64; i += 4) md5blks[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) + (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
  return md5blks;
}
function rhex(n) { const s = "0123456789abcdef"; let r = ""; for (let j = 0; j < 4; j++) r += s.charAt((n >> (j * 8 + 4)) & 0x0F) + s.charAt((n >> (j * 8)) & 0x0F); return r; }
function hex(x) { return x.map(rhex).join(""); }
function md5(s) { return hex(md51(unescape(encodeURIComponent(s)))); }
function add32(a, b) { return (a + b) & 0xFFFFFFFF; }
function signHsy(params, secret) {
  const keys = Object.keys(params).sort();
  let str = "";
  keys.forEach(k => { str += k + "=" + params[k] + "&"; });
  str = str.slice(0, -1) + (secret || HSY_SECRET);
  return md5(str);
}
function parseQuery(url) {
  const q = {};
  const s = (url.split("?")[1] || "").split("&");
  s.forEach(p => { const i = p.indexOf("="); if (i > 0) q[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1)); });
  return q;
}
function buildQuery(params) {
  return Object.keys(params).map(k => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
}
function todayStr() {
  const t = new Date();
  return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
}
function hasAuth(h) {
  return Object.keys(h || {}).some(k => /cookie|token|authorization/i.test(k) && String(h[k]).length > 8);
}
function mergeHeaders(oldRaw, headers) {
  let merged = {};
  try { merged = JSON.parse(oldRaw || "{}"); } catch (e) {}
  for (const k in headers) { for (const ok in merged) if (ok.toLowerCase() === k.toLowerCase() && ok !== k) delete merged[ok]; merged[k] = headers[k]; }
  return JSON.stringify(merged);
}
if (typeof $request !== "undefined" && $request && $request.url) {
  const url = $request.url;
  const headers = cleanH($request.headers || {});
  const today = todayStr();
  if (/hshou\.net|lvmifo\.com/.test(url)) {
    // 绿蜜蜂：打开签到页的任意请求（查询/已签状态都行）就抓登录态，不等签到动作
    const val = mergeHeaders($prefs.valueForKey(KEY_LMF) || "", headers);
    $prefs.setValueForKey(val, KEY_LMF);
    const origin = (url.match(/^https?:\/\/[^/]+/) || [])[0];
    if (origin) $prefs.setValueForKey(origin, KEY_LMF_BASE);
    // 存完整 SignInEveryDay URL 作模板（URL 里可能带 token/uid，只存 origin 重放会丢）
    if (/SignInEveryDay/i.test(url)) {
      $prefs.setValueForKey(url, KEY_LMF_URL);
      $prefs.setValueForKey(JSON.stringify({ url, method: ($request.method || "GET").toUpperCase(), headers, body: $request.body || "" }), KEY_LMF_REQ);
    }
    const atBody = $request.body || ""; const atm = (url + "&" + atBody).match(/[?&]at=([^&]+)/) || atBody.match(/^at=([^&]+)/) || atBody.match(/"at"\s*:\s*"([^"]+)"/);
    if (atm) { let atVal = atm[1]; try { atVal = decodeURIComponent(atVal); } catch (e) {} $prefs.setValueForKey(atVal, KEY_LMF_AT); }
    if (/\/api\/5a60c77b79875/.test(url)) { $prefs.setValueForKey(JSON.stringify({url,body:$request.body||""}),"lmf_token_req"); const at2=(url.match(/[?&]appType=([^&]+)/)||[])[1]||"?"; notify("回收签到","抓到绿蜜蜂token请求","appType="+decodeURIComponent(at2)+" 键:"+Object.keys(parseQuery("?"+($request.body||""))).join(",")); }
    if (/\/api\/5e05692405c63/.test(url)) { $prefs.setValueForKey(JSON.stringify({url,bodyKeys:Object.keys(parseQuery("?"+($request.body||"")))}),"lmf_login_req"); const at3=(url.match(/[?&]appType=([^&]+)/)||[])[1]||"?"; notify("回收签到","抓到绿蜜蜂token请求","login appType="+decodeURIComponent(at3)+" 键:"+Object.keys(parseQuery("?"+($request.body||""))).join(",")); }
    if (atm) { let av=atm[1]; try{av=decodeURIComponent(av);}catch(e){} $prefs.setValueForKey(av===$prefs.valueForKey("lmf_access_token")?"1":"0","lmf_at_eq_access"); $prefs.setValueForKey(av===$prefs.valueForKey("lmf_user_token")?"1":"0","lmf_at_eq_user"); }
        for (const k in headers) { if (/^access-token$/i.test(k) && String(headers[k]).length > 8) $prefs.setValueForKey(headers[k], "lmf_access_token"); if (/^user-token$/i.test(k) && String(headers[k]).length > 8) $prefs.setValueForKey(headers[k], "lmf_user_token"); }
    if ((hasAuth(headers) || /SignInEveryDay/i.test(url)) && $prefs.valueForKey(KEY_LMF_NOTIFIED) !== today) {
      $prefs.setValueForKey(today, KEY_LMF_NOTIFIED);
      notify("回收签到", "已抓到绿蜜蜂登录态 ✅", "打开页面即抓到（已签也能抓），定时任务将自动签到");
    }
  } else if (/recycle\.alipay\.com|h5api\.m\.taobao\.com|www\.52bjy\.com/.test(url)) {
    // 猿回收：任意请求抓登录态；只有像签到动作的 URL 才存为签到动作，不被打开页面的查询请求覆盖
    const val = mergeHeaders($prefs.valueForKey(KEY_HSY) || "", headers);
    $prefs.setValueForKey(val, KEY_HSY);
    const um = url.match(/[?&]username=([^&]+)/); if (um) $prefs.setValueForKey(decodeURIComponent(um[1]), KEY_HSY_USER);
    if (um && /www\.52bjy\.com\/api\/app\/hsy\.php/.test(url)) { // 只认 hsy.php 的 username，支付宝/淘宝域名的 username 参数会造出假槽位
      const uname = decodeURIComponent(um[1]);
      const ref = String(headers.Referer || headers.referer || headers["User-Agent"] || headers["user-agent"] || "");
      const appParam = (url.match(/[?&]app=([^&]+)/) || [])[1] || "";
      const plat = /hsywx/i.test(appParam) ? "微信" : appParam ? "支付宝" : /servicewechat|wechat|micromessenger/i.test(ref) ? "微信" : /alipay/i.test(ref) ? "支付宝" : "";
      let accts = {}; try { accts = JSON.parse($prefs.valueForKey("hsy_accounts") || "{}"); } catch (e) {}
      const slot = accts[uname] || {};
      slot.headers = JSON.parse(mergeHeaders(JSON.stringify(slot.headers || {}), headers));
      if (plat) slot.platform = plat;
      if (/hsy\.php/.test(url)) { const q0 = parseQuery(url); slot.params = slot.params || {};
for (const k in q0) if (k !== "sign") slot.params[k] = q0[k];
      if (q0.method && q0.sign) { slot.urls = slot.urls || {}; slot.urls[q0.method] = url; }
      }
      slot.capturedAt = Date.now();
      accts[uname] = slot;
      $prefs.setValueForKey(JSON.stringify(accts), "hsy_accounts");
    }
    if (/hsy\.php/.test(url)) {
      const q = parseQuery(url); let keep = {};
      try { keep = JSON.parse($prefs.valueForKey(KEY_HSY_PARAMS) || "{}"); } catch (e) {}
      for (const k in q) if (k !== "sign") keep[k] = q[k];
      if (Object.keys(keep).length) $prefs.setValueForKey(JSON.stringify(keep), KEY_HSY_PARAMS);
    }
    const isSignUrl = /\/(sign|checkin|qiandao)/i.test(url.split("?")[0]) || (/hsy\.php/i.test(url) && /[?&](act|action|m|method)=[^&]*(sign|checkin|qiandao)/i.test(url));
    if (isSignUrl) {
      $prefs.setValueForKey(url, KEY_HSY_URL);
      $prefs.setValueForKey(JSON.stringify({ url, method: ($request.method || "GET").toUpperCase() }), KEY_HSY_REQ); if ($request.body) $prefs.setValueForKey($request.body, KEY_HSY_BODY);
    }
    const level = today + (isSignUrl || $prefs.valueForKey(KEY_HSY_URL) ? ":full" : ":login");
    const notified = $prefs.valueForKey(KEY_HSY_NOTIFIED) || "";
    if ((hasAuth(headers) || isSignUrl) && notified !== level && !(notified === today + ":full" && level === today + ":login")) {
      $prefs.setValueForKey(level, KEY_HSY_NOTIFIED);
      if (level.endsWith(":full")) {
        notify("回收签到", "已抓到猿回收登录态 ✅", "已存动作 " + (($prefs.valueForKey(KEY_HSY_URL)||"").split("?")[0]));
      } else {
        notify("回收签到", "已抓到猿回收登录态 ✅", "但还没抓到签到动作（已签状态抓不到），明早未签时打开点一次签到即可");
      }
    }
  }
  $done({});
} else {
  console.log("回收签到 " + VER + " 运行中");
  const results = [];
  let pending = 2;
  function finish() {
    if (--pending > 0) return;
    const byLabel = {}; results.forEach(x => { const m = x.match(/^(猿回收\([^)]+\)|绿蜜蜂|猿回收)/); const k = m ? m[1] : x; const bad = /失败|失效|⚠️/.test(x); if (!byLabel[k] || (byLabel[k].bad && !bad)) byLabel[k] = { x, bad }; });
    const deduped = Object.keys(byLabel).map(k => byLabel[k].x);
    console.log(deduped.join("；")); notify("回收签到", deduped.some(x => /失败|失效|⚠️/.test(x)) ? "有失败，看正文 ❌" : "完成 ✅", deduped.join("\n") || "无结果");
    $done();
  }
  const lmfRaw = $prefs.valueForKey(KEY_LMF) || "";
  let lmfFreshNote = "";
  const startLmf = () => {
  if (!lmfRaw) { results.push("绿蜜蜂未抓到登录态 ⚠️"); finish(); }
  else {
    let headers = {};
    try { headers = cleanH(JSON.parse(lmfRaw)); } catch (e) {}
    // 拼 m 接口：优先完整模板 URL 只换 m 值；兼容旧 KEY_LMF_BASE（origin 或 &m= 前缀两种存法）
    const lmfUrl = m => {
      const tpl = $prefs.valueForKey(KEY_LMF_URL) || "";
      if (/SignInEveryDay/i.test(tpl)) {
        return /[?&]m=[^&]*/.test(tpl) ? tpl.replace(/([?&]m=)[^&]*/, "$1" + m)
          : tpl + (tpl.indexOf("?") >= 0 ? "&" : "?") + "m=" + m;
      }
      const saved = $prefs.valueForKey(KEY_LMF_BASE) || "https://api.hshou.net";
      if (/SignInEveryDay/i.test(saved)) return saved.replace(/([?&]m=)[^&]*/, "$1" + m) + (/[?&]m=/.test(saved) ? "" : "&m=" + m);
      return saved.replace(/\/$/, "") + "/?a=SignInEveryDay&m=" + m;
    };
    let lmfTpl = null; try { lmfTpl = JSON.parse($prefs.valueForKey(KEY_LMF_REQ) || "null"); } catch (e) {}
    const lmfFetch = (u0, ok, err) => {
      const at = $prefs.valueForKey(KEY_LMF_AT);
      const mVal = (u0.match(/[?&]m=([^&]+)/) || [])[1] || "";
      let u = u0, method = "GET", body = undefined, hdrs = headers;
      if (lmfTpl && lmfTpl.url) {
        method = lmfTpl.method || "GET";
        hdrs = Object.assign({}, lmfTpl.headers || {}, headers);
        u = /[?&]m=[^&]*/.test(lmfTpl.url) ? lmfTpl.url.replace(/([?&]m=)[^&]*/, "$1" + mVal) : lmfTpl.url + (lmfTpl.url.indexOf("?") >= 0 ? "&" : "?") + "m=" + mVal;
        if (lmfTpl.body) {
          body = /([?&]|^)m=[^&]*/.test(lmfTpl.body) ? lmfTpl.body.replace(/((?:[?&]|^)m=)[^&]*/, "$1" + mVal) : lmfTpl.body;
          try { const bj = JSON.parse(body); if (bj && typeof bj === "object" && "m" in bj) { bj.m = mVal; body = JSON.stringify(bj); } } catch (e) {}
        }
      }
      const accessToken = $prefs.valueForKey("lmf_access_token"), userToken = $prefs.valueForKey("lmf_user_token");
if (accessToken) hdrs = Object.assign({}, hdrs, { "access-token": accessToken });
if (userToken) hdrs = Object.assign({}, hdrs, { "user-token": userToken });
if (at && /[?&]at=[^&]*/.test(u)) u = u.replace(/([?&]at=)[^&]*/, "$1" + encodeURIComponent(at));
if (at && body && /([?&]|^)at=[^&]*/.test(body)) body = body.replace(/((?:[?&]|^)at=)[^&]*/, "$1" + encodeURIComponent(at));
      const opts = { url: u, method, headers: hdrs };
      if (body) opts.body = body;
      $task.fetch(opts).then(ok, e => {
        const alt = u.indexOf("api.hshou.net") >= 0 ? u.replace("api.hshou.net", "lmf.lvmifo.com")
          : u.indexOf("lmf.lvmifo.com") >= 0 ? u.replace("lmf.lvmifo.com", "api.hshou.net") : "";
        if (!alt) { err(e); return; }
        const opts2 = { url: alt, method, headers: hdrs }; if (body) opts2.body = body;
        $task.fetch(opts2).then(ok, err);
      });
    };
    lmfFetch(lmfUrl("getSignInEveryDayInfo"), r1 => {
      let j1 = {};
      try { j1 = JSON.parse(r1.body); } catch (e) {}
      if(/<html|<!DOCTYPE/i.test(r1.body||"")){results.push("绿蜜蜂登录态失效 ❌ 打开支付宝绿蜜蜂签到页刷新一次");finish();return;}
      const st = j1.data || {};
      if (String(j1.code) !== "1" && !j1.data) { results.push("绿蜜蜂查询失败 ❌ " + diag(lmfUrl("getSignInEveryDayInfo"), r1, j1) + " 打开绿蜜蜂签到页刷新一次"); finish(); return; }
      if (String(st.is_sign).toLowerCase() === "yes" || st.is_sign_in_today) { results.push("绿蜜蜂今日已签到 👌"+" 连续" + (st.sign_in_day || "?") + "天 " + pickBalance(j1)); finish(); return; }
      lmfFetch(lmfUrl("toSign"), r2 => {
        let j2 = {};
        try { j2 = JSON.parse(r2.body); } catch (e) {}
        if (String(j2.code) === "1") {
          const d = j2.data || {};
          lmfFetch(lmfUrl("getSignInEveryDayInfo"), r3 => {
            let j3 = {}; try { j3 = JSON.parse(r3.body); } catch (e) {}
            const st3 = j3.data || {};
            if (String(st3.is_sign).toLowerCase() === "yes" || st3.is_sign_in_today) results.push("绿蜜蜂签到成功 🎉"+" 连续" + (st3.sign_in_day || d.sign_in_day || "?") + "天 " + (pickBalance(j3) || pickBalance(j2)));
            else results.push("绿蜜蜂⚠️ 接口回成功但回查未见今日签到，请手动确认");
            finish();
          }, () => { results.push("绿蜜蜂⚠️ 已发签到请求但回查失败，请手动确认"); finish(); });
          return;
        } else {
          if (/已签|重复/.test(j2.msg || j2.message || "")) results.push("绿蜜蜂今日已签到 👌"+" 连续" + (st.sign_in_day || "?") + "天");
          else results.push("绿蜜蜂签到失败 ❌ code=" + (j2.code !== undefined ? j2.code : "?") + " " + (j2.msg || j2.message || ""));
        }
        finish();
      }, e => { results.push("绿蜜蜂请求失败 ❌ " + errStr(e)); finish(); });
    }, e => { results.push("绿蜜蜂请求失败 ❌ " + errStr(e)); finish(); });
  }
  };
  // 现签 access-token（应用级 token，公开脚本 lmf.py 同逻辑）；失败回退存量 token
  (() => {
    let cap=null; try{cap=JSON.parse($prefs.valueForKey("lmf_token_req")||"null");}catch(e){}
    const appType = cap && cap.url && /[?&]appType=([^&]+)/.test(cap.url) ? decodeURIComponent(cap.url.match(/[?&]appType=([^&]+)/)[1]) : "WX_APP";
    if (!cap) lmfFreshNote = "试签";
    const capParams = cap && cap.body ? parseQuery("?"+cap.body) : {};
    const ts = String(Math.floor(Date.now()/1000));
    const signed = {app_id: capParams.app_id||LMF_APP_ID, app_secret: LMF_APP_SECRET, device_id: ts+String(Math.floor(1000+Math.random()*9000)), rand_str: capParams.rand_str||LMF_RAND, timestamp: ts};
    const sig = md5(Object.keys(signed).sort().map(k=>k+"="+signed[k]).join("&"));
    const form = buildQuery({app_id:signed.app_id, device_id:signed.device_id, rand_str:signed.rand_str, timestamp:ts, signature:sig});
    const capQuery = cap && cap.url && cap.url.indexOf("?")>=0 ? parseQuery(cap.url.slice(cap.url.indexOf("?"))) : {};
    const tokenUrl = "https://lmf.lvmifo.com/api/5a60c77b79875?"+buildQuery(Object.assign({}, capQuery, {appType}));
    $task.fetch({url:tokenUrl, method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body:form}).then(r=>{
      let j={}; try{j=JSON.parse(r.body);}catch(e){}
      const tok = j.data && j.data.access_token;
      if (tok) { $prefs.setValueForKey(String(tok),"lmf_access_token"); console.log("绿蜜蜂 access-token 现签成功"+(lmfFreshNote?"（试签）":"")); }
      else { lmfFreshNote = "现签失败回退旧token "+diag(tokenUrl,r,j); console.log("绿蜜蜂现签失败 "+diag(tokenUrl,r,j)); }
      startLmf();
    }, e=>{ lmfFreshNote="现签失败回退旧token "+errStr(e).slice(0,120); console.log("绿蜜蜂现签请求失败 "+errStr(e)); startLmf(); });
  })();
  let hsyAccts = {}; try { hsyAccts = JSON.parse($prefs.valueForKey("hsy_accounts") || "{}"); } catch (e) {}
  const hsyAll = Object.keys(hsyAccts).map(u => ({ user: u, headers: cleanH(hsyAccts[u].headers || {}), params: hsyAccts[u].params || {}, urls: hsyAccts[u].urls || {}, platform: hsyAccts[u].platform || "", capturedAt: Number(hsyAccts[u].capturedAt || 0), label: "猿回收" + (hsyAccts[u].platform ? "(" + hsyAccts[u].platform + ")" : "") }));
  const hsyList = hsyAll;
  if (!hsyList.length && $prefs.valueForKey(KEY_HSY_USER)) {
    let lh = {}; try { lh = cleanH(JSON.parse($prefs.valueForKey(KEY_HSY) || "{}")); } catch (e) {}
    let lp = {}; try { lp = JSON.parse($prefs.valueForKey(KEY_HSY_PARAMS) || "{}"); } catch (e) {}
    hsyList.push({ user: $prefs.valueForKey(KEY_HSY_USER), headers: lh, params: lp, label: "猿回收" });
  }
  if (!hsyList.length) { results.push("猿回收未抓到 username ⚠️ 打开猿回收签到页即可抓"); finish(); }
  else {
    pending += hsyList.length - 1;
    hsyList.forEach(acct => {
      const headers = acct.headers;
      const mk = method => {
        if (acct.urls && acct.urls[method]) return acct.urls[method];
        const cp = acct.params || {}; const isWx = /微信/.test(acct.label); const params = { action: "user", app: cp.app || (isWx ? "hsywx" : "hsy"), appkey: cp.appkey || (isWx ? HSY_WX_APPKEY : "20f45751ab1cc7e0"), merchant_id: cp.merchant_id || "2", method, username: acct.user, version: cp.version || "4" };
        delete params.sign; delete params.channel;
        for (const k in params) if (/^(time|timestamp|ts|t)$/i.test(k) && /^\d+$/.test(String(params[k]))) params[k] = String(params[k]).length > 10 ? String(Date.now()) : String(Math.floor(Date.now() / 1000));
        params.sign = signHsy(params, (params.app === "hsywx" || params.appkey === HSY_WX_APPKEY) ? HSY_WX_SECRET : HSY_SECRET);
        return "https://www.52bjy.com/api/app/hsy.php?" + buildQuery(params);
      };
      const hsyOk = j => j.isSucess === true || j.is_success === true || String(j.isSucess) === "true" || String(j.is_success) === "true";
      const hsyVerify = (j2, r2) => { $task.fetch({ url: mk("getsigninfo"), method: "GET", headers }).then(r3 => { let j3 = {}; try { j3 = JSON.parse(r3.body); } catch (e) {} const st3 = j3.data || {}; if (String(st3.hassign) === "1") results.push(acct.label + "签到成功 🎉"); else if (hsyOk(j2)) results.push(acct.label + "⚠️ 接口回成功但回查未见今日签到 " + diag(mk("qiandao"), r2, j2)); else results.push(acct.label + "签到失败 ❌ " + (j2.message || "") + " 原样重放=" + (acct.urls && acct.urls.qiandao ? "有" : "无")); finish(); }, () => { results.push(hsyOk(j2) ? acct.label + "⚠️ 已发签到请求但回查失败" : acct.label + "签到失败 ❌ " + diag(mk("qiandao"), r2, j2)); finish(); }); };
      $task.fetch({ url: mk("getsigninfo"), method: "GET", headers }).then(r => {
        let j = {}; try { j = JSON.parse(r.body); } catch (e) {}
        const st = j.data || {};
        if (String(st.hassign) === "1") { results.push(acct.label + "今日已签到 👌"); finish(); return; }
        $task.fetch({ url: mk("qiandao"), method: "GET", headers }).then(r2 => {
          let j2 = {}; try { j2 = JSON.parse(r2.body); } catch (e) {}
          hsyVerify(j2, r2);
        }, e => { results.push(acct.label + "请求失败 ❌ " + errStr(e)); finish(); });
      }, e => { results.push(acct.label + "请求失败 ❌ " + errStr(e)); finish(); });
    });
  }
}
