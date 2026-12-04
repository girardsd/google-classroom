var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var ADMIN_PASS = "jarvis";
var SESSION_DAYS = 30;
var PING_SECONDS = 120;
var enc = new TextEncoder();
function b64u(buf) {
  var s = "";
  var bytes = new Uint8Array(buf);
  for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function hex(buf) {
  return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
async function hmac(env, msg) {
  var secret = env.SESSION_SECRET || "cm-default-secret-change-me-" + ADMIN_PASS;
  var key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
async function sha256Hex(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
function getCookie(request, name) {
  var c = request.headers.get("Cookie") || "";
  var parts = c.split(";");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (p.indexOf(name + "=") === 0) return p.substring(name.length + 1);
  }
  return null;
}
function cookieStr(name, value, maxAge) {
  return name + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}
async function makeToken(env, payload, days) {
  var exp = Date.now() + days * 86400000;
  var body = b64u(enc.encode(payload)) + "." + exp;
  return body + "." + await hmac(env, body);
}
async function readToken(env, token) {
  if (!token) return null;
  var p = token.split(".");
  if (p.length !== 3) return null;
  var body = p[0] + "." + p[1];
  if (await hmac(env, body) !== p[2]) return null;
  if (Date.now() > parseInt(p[1], 10)) return null;
  try {
    var s = p[0].replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch (e) { return null; }
}
async function getUsers(env) {
  var raw = await env.USERS_DB.get("ALL_USERS");
  return raw ? JSON.parse(raw) : {};
}
async function saveUsers(env, users) {
  await env.USERS_DB.put("ALL_USERS", JSON.stringify(users));
}
async function getConfig(env) {
  var raw = await env.USERS_DB.get("SITE_CONFIG");
  var cfg = raw ? JSON.parse(raw) : {};
  if (typeof cfg.globalLimit !== "number") cfg.globalLimit = 0;
  return cfg;
}
function todayKey() { return new Date().toISOString().slice(0, 10); }
function normalizeDay(u) {
  if (u.day !== todayKey()) { u.day = todayKey(); u.used = 0; }
}
function effectiveLimit(u, cfg) {
  return typeof u.limit === "number" ? u.limit : cfg.globalLimit;
}
function checkAccess(u, cfg) {
  if (!u) return { ok: false, reason: "deleted" };
  if (u.banned) return { ok: false, reason: "banned" };
  if (u.timeoutUntil && u.timeoutUntil > Date.now()) {
    return { ok: false, reason: "timeout", minutes: Math.ceil((u.timeoutUntil - Date.now()) / 60000) };
  }
  var lim = effectiveLimit(u, cfg);
  normalizeDay(u);
  if (lim > 0 && u.used >= lim) return { ok: false, reason: "limit" };
  return { ok: true };
}
function jsonResp(obj, status, extraHeaders) {
  var h = new Headers(extraHeaders || {});
  h.set("Content-Type", "application/json");
  h.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(obj), { status: status || 200, headers: h });
}
function htmlResp(html, status) {
  return new Response(html, { status: status || 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
var PAGE_CSS = "*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;background:#0d1117;color:#c9d1d9;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:28px;width:100%;max-width:380px}h1{font-size:22px;margin-bottom:6px;color:#fff}p.sub{font-size:13px;color:#8b949e;margin-bottom:18px}input{width:100%;padding:11px 12px;margin-bottom:10px;border-radius:8px;border:1px solid #30363d;background:#0d1117;color:#fff;font-size:15px}button{width:100%;padding:11px;border:none;border-radius:8px;background:#7b6cc4;color:#fff;font-size:15px;cursor:pointer}button:hover{background:#6a5cb3}.tabs{display:flex;gap:8px;margin-bottom:16px}.tab{flex:1;padding:9px;border-radius:8px;background:#21262d;color:#c9d1d9;text-align:center;cursor:pointer;font-size:14px}.tab.on{background:#7b6cc4;color:#fff}#msg{font-size:13px;color:#f85149;min-height:18px;margin-bottom:8px}a{color:#a79bea}";
function getAuthHTML() {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Home - Classroom</title><link rel="icon" href="/favicon.png"><style>' + PAGE_CSS + '</style></head><body><div class="card"><h1>Welcome</h1><p class="sub">Log in or create an account. No email needed.</p><div class="tabs"><div class="tab on" id="t-login">Log In</div><div class="tab" id="t-signup">Sign Up</div></div><input id="u" placeholder="Username" autocomplete="username" maxlength="20"><input id="p" type="password" placeholder="Password" autocomplete="current-password" maxlength="64"><div id="msg"></div><button id="go">Log In</button></div><script>' +
    'var mode="login";var t1=document.getElementById("t-login"),t2=document.getElementById("t-signup"),go=document.getElementById("go"),msg=document.getElementById("msg");' +
    'function setMode(m){mode=m;t1.className="tab"+(m==="login"?" on":"");t2.className="tab"+(m==="signup"?" on":"");go.textContent=m==="login"?"Log In":"Create Account";msg.textContent="";}' +
    't1.onclick=function(){setMode("login")};t2.onclick=function(){setMode("signup")};' +
    'async function submit(){msg.textContent="";var u=document.getElementById("u").value.trim(),p=document.getElementById("p").value;try{var r=await fetch("/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:mode,username:u,password:p})});var d=await r.json();if(d.ok){location.href="/";}else{msg.textContent=d.error||"Something went wrong";}}catch(e){msg.textContent="Network error";}}' +
    'go.onclick=submit;document.getElementById("p").addEventListener("keydown",function(e){if(e.key==="Enter")submit();});' +
    '<\/script></body></html>';
}
function getBlockedHTML(info) {
  var title = "Access blocked";
  var text = "Your account cannot use this site right now.";
  if (info.reason === "banned") { title = "Account banned"; text = "Your account has been banned."; }
  else if (info.reason === "timeout") { title = "Timed out"; text = "You are on timeout for about " + info.minutes + " more minute(s)."; }
  else if (info.reason === "limit") { title = "Daily limit reached"; text = "You used all your time for today. It resets at midnight UTC."; }
  else if (info.reason === "deleted") { title = "Account not found"; text = "This account no longer exists."; }
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Home - Classroom</title><style>' + PAGE_CSS + '</style></head><body><div class="card"><h1>' + title + '</h1><p class="sub">' + text + '</p><button onclick="location.href=\'/logout\'">Log Out</button></div></body></html>';
}
function getPingScript() {
  return '<script>(function(){var ms=' + (PING_SECONDS * 1000) + ';function ping(){if(document.hidden)return;fetch("/__ping",{method:"POST",credentials:"same-origin"}).then(function(r){return r.json()}).then(function(d){if(!d.ok){location.reload();}}).catch(function(){});}setInterval(ping,ms);ping();})();<\/script>';
}
function getAdminLoginHTML() {
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Admin</title><style>' + PAGE_CSS + '</style></head><body><div class="card"><h1>Admin</h1><p class="sub">Enter the admin password.</p><input id="p" type="password" placeholder="Admin password"><div id="msg"></div><button id="go">Unlock</button></div><script>' +
    'async function s(){var r=await fetch("/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:document.getElementById("p").value})});var d=await r.json();if(d.ok){location.reload();}else{document.getElementById("msg").textContent="Wrong password";}}' +
    'document.getElementById("go").onclick=s;document.getElementById("p").addEventListener("keydown",function(e){if(e.key==="Enter")s();});<\/script></body></html>';
}
var ADMIN_CSS = "*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Arial,sans-serif;background:#0d1117;color:#c9d1d9;margin:0;padding:16px}h1{color:#fff;font-size:22px}.bar{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:12px;margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap}input{padding:7px 9px;border-radius:6px;border:1px solid #30363d;background:#0d1117;color:#fff;width:90px}button{padding:7px 10px;border:none;border-radius:6px;background:#7b6cc4;color:#fff;cursor:pointer;font-size:13px}button.red{background:#da3633}button.grn{background:#238636}button.gry{background:#30363d}table{width:100%;border-collapse:collapse;background:#161b22;border:1px solid #30363d;border-radius:10px;overflow:hidden}th,td{padding:8px;border-bottom:1px solid #30363d;text-align:left;font-size:13px;vertical-align:middle}th{background:#21262d;color:#fff}.cell{display:flex;gap:5px;flex-wrap:wrap;align-items:center}.tag{padding:2px 7px;border-radius:10px;font-size:12px}.ok{background:#238636}.bad{background:#da3633}.warn{background:#9e6a03}a{color:#a79bea}";
function getAdminHTML() {
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Admin Panel</title><style>' + ADMIN_CSS + '</style></head><body><h1>Admin Panel</h1><div class="bar"><b>Global daily limit (min, 0 = unlimited):</b><input id="gl" type="number" min="0"><button id="gsave">Save</button><span style="flex:1"></span><button class="gry" id="refresh">Refresh</button><button class="gry" id="out">Lock</button><a href="/">Back to site</a></div><table><thead><tr><th>User</th><th>Status</th><th>Used today</th><th>Limit (min)</th><th>Actions</th></tr></thead><tbody id="rows"></tbody></table><script>' +
    'var rows=document.getElementById("rows");' +
    'async function api(body){var r=await fetch("/admin/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(r.status===401){location.reload();return null;}return r.json();}' +
    'function mk(tag,txt,cls){var e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;}' +
    'function btn(txt,cls,act,user,extra){var b=mk("button",txt,cls);b.setAttribute("data-act",act);b.setAttribute("data-user",user);if(extra)b.setAttribute("data-extra",extra);return b;}' +
    'async function load(){var d=await api({action:"list"});if(!d)return;document.getElementById("gl").value=d.globalLimit;rows.textContent="";' +
    'if(!d.users.length){var tr0=mk("tr");var td0=mk("td","No users yet");td0.colSpan=5;tr0.appendChild(td0);rows.appendChild(tr0);}' +
    'd.users.forEach(function(u){var tr=mk("tr");tr.appendChild(mk("td",u.name));var st=mk("td");' +
    'if(u.banned)st.appendChild(mk("span","Banned","tag bad"));else if(u.timeoutMin>0)st.appendChild(mk("span","Timeout "+u.timeoutMin+"m","tag warn"));else st.appendChild(mk("span","Active","tag ok"));tr.appendChild(st);' +
    'tr.appendChild(mk("td",u.used+" min"));' +
    'var lc=mk("td");var li=mk("input");li.type="number";li.min="0";li.placeholder="global";li.id="lim-"+u.name;if(u.limit!==null)li.value=u.limit;lc.appendChild(li);lc.appendChild(btn("Set","","setlimit",u.name));tr.appendChild(lc);' +
    'var ac=mk("td");var w=mk("div","","cell");' +
    'w.appendChild(u.banned?btn("Unban","grn","unban",u.name):btn("Ban","red","ban",u.name));' +
    'var ti=mk("input");ti.type="number";ti.min="1";ti.placeholder="min";ti.id="to-"+u.name;w.appendChild(ti);w.appendChild(btn("Timeout","","timeout",u.name));' +
    'if(u.timeoutMin>0)w.appendChild(btn("End timeout","gry","untimeout",u.name));' +
    'w.appendChild(btn("Reset timer","gry","reset",u.name));w.appendChild(btn("Delete","red","delete",u.name));ac.appendChild(w);tr.appendChild(ac);rows.appendChild(tr);});}' +
    'rows.addEventListener("click",async function(e){var b=e.target.closest("button");if(!b)return;var act=b.getAttribute("data-act"),user=b.getAttribute("data-user");if(!act)return;var body={action:act,user:user};' +
    'if(act==="delete"&&!confirm("Delete account "+user+"?"))return;' +
    'if(act==="timeout"){body.minutes=parseInt(document.getElementById("to-"+user).value,10);if(!body.minutes||body.minutes<1){alert("Enter minutes");return;}}' +
    'if(act==="setlimit"){var v=document.getElementById("lim-"+user).value;body.limit=v===""?null:parseInt(v,10);}' +
    'await api(body);load();});' +
    'document.getElementById("gsave").onclick=async function(){await api({action:"setglobal",limit:parseInt(document.getElementById("gl").value,10)||0});load();};' +
    'document.getElementById("refresh").onclick=load;' +
    'document.getElementById("out").onclick=async function(){await fetch("/admin/logout",{method:"POST"});location.reload();};' +
    'load();<\/script></body></html>';
}
async function handleAdmin(request, env, url) {
  var isAdmin = (await readToken(env, getCookie(request, "cm_admin"))) === "admin";
  if (url.pathname === "/admin/login" && request.method === "POST") {
    var b = await request.json().catch(function () { return {}; });
    if (b.password === ADMIN_PASS) {
      var tok = await makeToken(env, "admin", 1);
      return jsonResp({ ok: true }, 200, { "Set-Cookie": cookieStr("cm_admin", tok, 86400) });
    }
    return jsonResp({ ok: false }, 401);
  }
  if (url.pathname === "/admin/logout") {
    return jsonResp({ ok: true }, 200, { "Set-Cookie": cookieStr("cm_admin", "", 0) });
  }
  if (url.pathname === "/admin/api") {
    if (!isAdmin) return jsonResp({ ok: false }, 401);
    var body = await request.json().catch(function () { return {}; });
    var users = await getUsers(env);
    var cfg = await getConfig(env);
    var name = body.user;
    if (body.action === "list") {
      var list = Object.keys(users).sort().map(function (n) {
        var u = users[n];
        normalizeDay(u);
        var tm = u.timeoutUntil && u.timeoutUntil > Date.now() ? Math.ceil((u.timeoutUntil - Date.now()) / 60000) : 0;
        return { name: n, banned: !!u.banned, timeoutMin: tm, used: u.used || 0, limit: typeof u.limit === "number" ? u.limit : null };
      });
      return jsonResp({ ok: true, users: list, globalLimit: cfg.globalLimit });
    }
    if (body.action === "setglobal") {
      cfg.globalLimit = Math.max(0, parseInt(body.limit, 10) || 0);
      await env.USERS_DB.put("SITE_CONFIG", JSON.stringify(cfg));
      return jsonResp({ ok: true });
    }
    if (!name || !users[name]) return jsonResp({ ok: false, error: "No such user" }, 404);
    var u2 = users[name];
    if (body.action === "ban") u2.banned = true;
    else if (body.action === "unban") u2.banned = false;
    else if (body.action === "timeout") u2.timeoutUntil = Date.now() + Math.max(1, parseInt(body.minutes, 10) || 1) * 60000;
    else if (body.action === "untimeout") u2.timeoutUntil = 0;
    else if (body.action === "reset") { u2.used = 0; u2.day = todayKey(); }
    else if (body.action === "setlimit") u2.limit = body.limit === null || isNaN(body.limit) ? null : Math.max(0, body.limit);
    else if (body.action === "delete") delete users[name];
    else return jsonResp({ ok: false, error: "Bad action" }, 400);
    await saveUsers(env, users);
    return jsonResp({ ok: true });
  }
  if (!isAdmin) return htmlResp(getAdminLoginHTML());
  return htmlResp(getAdminHTML());
}
async function handleAuth(request, env) {
  var b = await request.json().catch(function () { return {}; });
  var name = String(b.username || "").trim().toLowerCase();
  var pass = String(b.password || "");
  if (!/^[a-z0-9_.-]{3,20}$/.test(name)) return jsonResp({ ok: false, error: "Username must be 3-20 letters, numbers, _ . -" }, 400);
  if (pass.length < 4 || pass.length > 64) return jsonResp({ ok: false, error: "Password must be 4-64 characters" }, 400);
  var users = await getUsers(env);
  if (b.action === "signup") {
    if (users[name]) return jsonResp({ ok: false, error: "That username is taken" }, 409);
    var salt = crypto.randomUUID();
    users[name] = { salt: salt, hash: await sha256Hex(salt + pass), created: Date.now(), banned: false, timeoutUntil: 0, used: 0, day: todayKey(), limit: null };
    await saveUsers(env, users);
  } else {
    var u = users[name];
    if (!u || await sha256Hex(u.salt + pass) !== u.hash) return jsonResp({ ok: false, error: "Wrong username or password" }, 401);
  }
  var tok = await makeToken(env, name, SESSION_DAYS);
  return jsonResp({ ok: true }, 200, { "Set-Cookie": cookieStr("cm_session", tok, SESSION_DAYS * 86400) });
}
var worker_default = {
  async fetch(request, env) {
    var url = new URL(request.url);
    if (!env.USERS_DB) {
      return new Response("USERS_DB KV binding is missing. Add it in Settings > Bindings.", { status: 500 });
    }
    if (url.pathname === "/admin" || url.pathname.indexOf("/admin/") === 0) {
      return handleAdmin(request, env, url);
    }
    if (url.pathname === "/logout") {
      return new Response(null, { status: 302, headers: { "Location": "/", "Set-Cookie": cookieStr("cm_session", "", 0) } });
    }
    if (url.pathname === "/auth" && request.method === "POST") {
      return handleAuth(request, env);
    }
    var name = await readToken(env, getCookie(request, "cm_session"));
    var PUBLIC = ["/manifest.json", "/sw.js", "/favicon.png", "/icon.svg", "/icon-192.png", "/icon-512.png"];
    if (!name && PUBLIC.indexOf(url.pathname) !== -1) return handleRequest(request);
    if (!name) {
      if (url.pathname === "/" || url.pathname === "") return htmlResp(getAuthHTML());
      if (request.mode === "navigate" || (request.headers.get("Accept") || "").indexOf("text/html") !== -1) {
        return new Response(null, { status: 302, headers: { "Location": "/" } });
      }
      return new Response("Login required", { status: 401 });
    }
    var users = await getUsers(env);
    var cfg = await getConfig(env);
    var u = users[name];
    var access = checkAccess(u, cfg);
    if (url.pathname === "/__ping") {
      if (!access.ok) return jsonResp({ ok: false, reason: access.reason });
      u.used = (u.used || 0) + PING_SECONDS / 60;
      await saveUsers(env, users);
      var lim = effectiveLimit(u, cfg);
      return jsonResp({ ok: true, used: u.used, limit: lim });
    }
    if (!access.ok) {
      if (url.pathname === "/" || (request.headers.get("Accept") || "").indexOf("text/html") !== -1) {
        return htmlResp(getBlockedHTML(access), 403);
      }
      return new Response("Blocked", { status: 403 });
    }
    var res = await handleRequest(request);
    if (url.pathname === "/" || url.pathname === "") {
      var html = await res.text();
      html = html.indexOf("</body>") !== -1 ? html.replace("</body>", getPingScript() + "</body>") : html + getPingScript();
      return new Response(html, { status: res.status, headers: res.headers });
    }
    return res;
  }
};
var AD_PATTERNS = [
  "googlesyndication.com",
  "doubleclick.net",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "googletagservices.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "tpc.googlesyndication.com",
  "video-ad-stats.googlesyndication.com",
  "ads.google.com",
  "adssettings.google.com",
  "static.ads-twitter.com",
  "ads-api.twitter.com",
  "ads.facebook.com",
  "an.facebook.com",
  "adnxs.com",
  "advertising.com",
  "outbrain.com",
  "taboola.com",
  "criteo.com",
  "pubmatic.com",
  "rubiconproject.com",
  "openx.net",
  "adsafeprotected.com",
  "moatads.com",
  "scorecardresearch.com",
  "/ads/",
  "/ad/",
  "/advert/",
  "/advertisement/",
  "/adsense/",
  "/adserver/",
  "/analytics/",
  "prebid",
  "advertis",
  "banner",
  "popup"
];
function isAdRequest(url) {
  const urlLower = url.toLowerCase();
  return AD_PATTERNS.some((pattern) => urlLower.includes(pattern));
}
__name(isAdRequest, "isAdRequest");
async function handleRequest(request) {
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "") {
    return new Response(getMainHTML(), {
      headers: {
        "Content-Type": "text/html",
        "Permissions-Policy": "accelerometer=*, gyroscope=*, camera=*, microphone=*, geolocation=*, hid=*, midi=*, clipboard-read=*, clipboard-write=*, xr-spatial-tracking=*, gamepad=*"
      }
    });
  }
  if (url.pathname === "/manifest.json") {
    return new Response(getManifest(), {
      headers: { "Content-Type": "application/manifest+json" }
    });
  }
  if (url.pathname === "/sw.js") {
    return new Response(getServiceWorker(), {
      headers: {
        "Content-Type": "application/javascript",
        "Service-Worker-Allowed": "/"
      }
    });
  }
  if (url.pathname === "/favicon.png") {
    const iconRes = await fetch("https://ssl.gstatic.com/classroom/favicon.png");
    const iconHeaders = new Headers(iconRes.headers);
    iconHeaders.set("Cache-Control", "public, max-age=86400");
    return new Response(iconRes.body, {
      status: iconRes.status,
      headers: iconHeaders
    });
  }
  if (url.pathname === "/icon.svg") {
    let iconRes = await fetch("https://fonts.gstatic.com/s/i/productlogos/classroom/v8/192px.svg");
    const isSVG = iconRes.ok;
    if (!isSVG) {
      iconRes = await fetch("https://ssl.gstatic.com/classroom/favicon.png");
    }
    const iconHeaders = new Headers(iconRes.headers);
    iconHeaders.set("Content-Type", isSVG ? "image/svg+xml" : "image/png");
    iconHeaders.set("Cache-Control", "public, max-age=86400");
    return new Response(iconRes.body, {
      status: iconRes.status,
      headers: iconHeaders
    });
  }
  if (url.pathname === "/icon-192.png") {
    let iconRes = await fetch("https://fonts.gstatic.com/s/i/productlogos/classroom/v8/192px.png");
    if (!iconRes.ok) {
      iconRes = await fetch("https://ssl.gstatic.com/classroom/favicon.png");
    }
    const iconHeaders = new Headers(iconRes.headers);
    iconHeaders.set("Content-Type", "image/png");
    iconHeaders.set("Cache-Control", "public, max-age=86400");
    return new Response(iconRes.body, {
      status: iconRes.status,
      headers: iconHeaders
    });
  }
  if (url.pathname === "/icon-512.png") {
    let iconRes = await fetch("https://fonts.gstatic.com/s/i/productlogos/classroom/v8/512px.png");
    if (!iconRes.ok) {
      iconRes = await fetch("https://fonts.gstatic.com/s/i/productlogos/classroom/v8/192px.png");
    }
    if (!iconRes.ok) {
      iconRes = await fetch("https://ssl.gstatic.com/classroom/favicon.png");
    }
    const iconHeaders = new Headers(iconRes.headers);
    iconHeaders.set("Content-Type", "image/png");
    iconHeaders.set("Cache-Control", "public, max-age=86400");
    return new Response(iconRes.body, {
      status: iconRes.status,
      headers: iconHeaders
    });
  }
  return proxyCloudMoon(request);
}
__name(handleRequest, "handleRequest");
async function proxyCloudMoon(request) {
  const url = new URL(request.url);
  let targetURL;
  if (url.pathname.startsWith("/proxy/")) {
    const encodedURL = url.pathname.substring("/proxy/".length);
    try {
      targetURL = decodeURIComponent(encodedURL);
      if (url.search) {
        targetURL += url.search;
      }
    } catch (e) {
      console.error("Failed to decode proxy URL:", encodedURL);
      return new Response("Invalid proxy URL", { status: 400 });
    }
  } else {
    targetURL = "https://web.cloudmoonapp.com" + url.pathname + url.search;
  }
  if (isAdRequest(targetURL)) {
    console.log("[Ad Blocked] Blocked an add URL request for recource savings:", targetURL);
    return new Response("", { status: 204 });
  }
  console.log("Proxying:", targetURL);
  const headers = new Headers(request.headers);
  headers.set("Host", new URL(targetURL).host);
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ray");
  headers.delete("x-forwarded-proto");
  headers.delete("x-real-ip");
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
  }
  const proxyRequest = new Request(targetURL, {
    method: request.method,
    headers,
    body: request.body,
    redirect: "follow"
  });
  let response;
  try {
    response = await fetch(proxyRequest);
  } catch (error) {
    console.error("Proxy fetch failed:", error);
    return new Response("Failed to fetch resource", { status: 502 });
  }
  if (response.status === 404) {
    console.log("[Worker] Resource could not found (404):", targetURL);
  }
  const newHeaders = new Headers(response.headers);
  newHeaders.set("Access-Control-Allow-Origin", "*");
  newHeaders.set("Access-Control-Allow-Methods", "*");
  newHeaders.set("Access-Control-Allow-Headers", "*");
  newHeaders.set("Access-Control-Allow-Credentials", "true");
  newHeaders.delete("Content-Security-Policy");
  newHeaders.delete("X-Frame-Options");
  newHeaders.delete("Frame-Options");
  const contentType = response.headers.get("Content-Type") || "";
  if (contentType.includes("text/html")) {
    let html = await response.text();
    html = blockAdsInHTML(html);
    const injectionCode = `
<style id="cm-ad-blocker-css">
  /* Hide ONLY the specific ad container divs */
  .a-div-horizontal,
  .a-div-vertical,
  .a-div-placeholder,
  .a-div-box {
    display: none !important;
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
    position: absolute !important;
    width: 0 !important;
    height: 0 !important;
    overflow: hidden !important;
  }
</style>
<script id="cm-fix-js">
(function(){
  // Block ad network requests at runtime
  const originalFetch = window.fetch;
  window.fetch = function(...args) {
    const url = args[0];
    if (typeof url === 'string' && isAdUrl(url)) {
      console.log('[Ad Blocked] An add has been blocked to save client recources from', url);
      return Promise.reject(new Error('Ad blocked'));
    }
    return originalFetch.apply(this, args);
  };
  
  const originalXHR = window.XMLHttpRequest.prototype.open;
  window.XMLHttpRequest.prototype.open = function(method, url) {
    if (isAdUrl(url)) {
      console.log('[Ad Blocked] An add has been blocked to save client recources from', url);
      return;
    }
    return originalXHR.apply(this, arguments);
  };
  
  function isAdUrl(url) {
    const adPatterns = [
      'googlesyndication', 'doubleclick', 'googleadservices',
      'google-analytics', 'googletagmanager', 'googletagservices',
      '/ads/', '/ad/', '/advert', 'adsense', 'analytics',
      'facebook.com/ads', 'twitter.com/ads'
    ];
    return adPatterns.some(pattern => url.toLowerCase().includes(pattern));
  }
  
  // Remove ad elements from DOM - ONLY target specific ad containers
  function removeAds() {
    // Only remove Google ad-related elements
    const googleAdSelectors = [
      'iframe[src*="googlesyndication"]',
      'iframe[src*="doubleclick"]',
      'iframe[src*="google-analytics"]',
      'div[id*="google_ads"]',
      'div[class*="adsbygoogle"]',
      'ins.adsbygoogle',
      '[data-ad-slot]',
      '[data-ad-client]'
    ];
    
    googleAdSelectors.forEach(selector => {
      document.querySelectorAll(selector).forEach(el => {
        el.style.display = 'none';
        try { el.remove(); } catch (e) {}
      });
    });
    
    // ONLY target the specific CloudMoon ad containers with exact class names
    const adDivs = document.querySelectorAll('.a-div-horizontal, .a-div-vertical, .a-div-placeholder, .a-div-box');
    adDivs.forEach(el => {
      el.style.display = 'none';
      el.style.visibility = 'hidden';
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      el.style.position = 'absolute';
      el.style.width = '0';
      el.style.height = '0';
      el.style.overflow = 'hidden';
      try { el.remove(); } catch (e) {}
    });
  }
  
function fixButtons() { 
  var allBtns = document.querySelectorAll("button.google-button, button.apple-button");
    for (var i = 0; i < allBtns.length; i++) {
      var btn = allBtns[i];
      var styleAttr = btn.getAttribute("style") || "";
      
      // Check for purple background (123, 108, 196) - SHOW this button
      if (styleAttr.indexOf("123, 108, 196") !== -1 || styleAttr.indexOf("123,108,196") !== -1) {
        btn.style.setProperty("display", "flex", "important");
        btn.style.setProperty("visibility", "visible", "important");
        btn.style.setProperty("opacity", "1", "important");
        btn.style.setProperty("pointer-events", "auto", "important");
        btn.style.setProperty("flex-direction", "row", "important");
        btn.style.setProperty("justify-content", "center", "important");
        btn.style.setProperty("align-items", "center", "important");
        btn.style.setProperty("gap", "1rem", "important");
        btn.style.setProperty("width", "min(350px, 100%)", "important");
        btn.style.setProperty("height", "45px", "important");
        btn.style.setProperty("border-radius", "5rem", "important");
        btn.style.setProperty("cursor", "pointer", "important");
        btn.style.setProperty("font-size", "1rem", "important");
      }
      // Check for white background - HIDE this button (OAuth)
      else if (styleAttr.indexOf("255, 255, 255") !== -1 || styleAttr.indexOf("#fff") !== -1 || styleAttr.indexOf("white") !== -1 || btn.querySelector("svg")) {
        btn.style.setProperty("display", "none", "important");
        btn.style.setProperty("visibility", "hidden", "important");
      }
    }
  }
  
  // Run ad removal immediately
  removeAds();
  
  // Run immediately
  fixButtons();
  
  // Run on DOM ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function() {
      fixButtons();
      removeAds();
      console.log('[Worker] DOM ready, all ads have been removed');
    });
  }
  
  // Run on window load
  window.addEventListener("load", function() {
    fixButtons();
    removeAds();
    console.log('[Worker] Window sucessfully loaded, all ads have been removed');
  });
  
  // Run every 200ms (balanced performance and ad blocking)
  setInterval(function() {
    fixButtons();
    removeAds();
  }, 200);
  
  // MutationObserver
  var observer = new MutationObserver(function() {
    fixButtons();
    removeAds();
  });
  
  function startObserver() {
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class"]
      });
    } else {
      setTimeout(startObserver, 10);
    }
  }
  startObserver();
  
  // Intercept window.open for games - now proxy through worker
  var origOpen = window.open;
  var workerOrigin = window.location.origin;

  function sendGameUrl(url) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({type: "LOAD_GAME", url: url}, workerOrigin);
    }
  }

  function makeFakeWindow() {
    // Returns a fake window for about:blank intercepts.
    // CloudMoon pattern: var w = window.open(); w.location.href = gameUrl;
    var locObj = { _href: 'about:blank' };
    Object.defineProperty(locObj, 'href', {
      get: function() { return this._href; },
      set: function(url) {
        this._href = url;
        if (typeof url === 'string' && url.indexOf('/run-site/') > -1) { sendGameUrl(url); }
      }
    });
    locObj.assign = function(url) { locObj.href = url; };
    locObj.replace = function(url) { locObj.href = url; };
    return {
      closed: false,
      close: function(){}, focus: function(){}, blur: function(){},
      location: locObj,
      document: { write: function(){}, close: function(){}, open: function(){} }
    };
  }

  window.open = function(u, t, f) {
    // Direct run-site URL
    if (u && u.indexOf('/run-site/') > -1) {
      sendGameUrl(u);
      return makeFakeWindow();
    }
    // about:blank / no-URL pattern — return fake window to capture subsequent location.href set
    if (!u || u === '' || u === 'about:blank') {
      return makeFakeWindow();
    }
    return origOpen.call(this, u, t, f);
  };

  // Intercept anchor clicks for games (CloudMoon may use <a target="_blank"> instead of window.open)
  document.addEventListener('click', function(e) {
    var a = e.target.closest('a');
    if (a && a.href && a.href.indexOf('/run-site/') > -1) {
      e.preventDefault();
      e.stopImmediatePropagation();
      sendGameUrl(a.href);
    }
  }, true);
  
  // Listen for fullscreen requests from parent
  window.addEventListener('message', function(event) {
    if (event.data && event.data.type === 'REQUEST_FULLSCREEN') {
      var gameWrapper = document.querySelector('#gameWrapper');
      if (gameWrapper) {
        // Find UI elements to overlay on fullscreen
        var inputDiv = document.querySelector('#input-div');
        var sidebar = document.querySelector('.sidebar.sidebar-open') || document.querySelector('.sidebar');
        var floatingBall = document.querySelector('#floating-ball');
        
        // Store original parents, styles, and positions for restoration
        var elementsToRestore = [];
        
        function storeAndMoveElement(element) {
          if (!element) return;
          
          var originalParent = element.parentNode;
          var originalNextSibling = element.nextSibling;
          var originalStyle = element.getAttribute('style') || '';
          var computedStyle = window.getComputedStyle(element);
          var originalPosition = {
            position: computedStyle.position,
            top: computedStyle.top,
            left: computedStyle.left,
            right: computedStyle.right,
            bottom: computedStyle.bottom,
            zIndex: computedStyle.zIndex,
            transform: computedStyle.transform
          };
          
          elementsToRestore.push({
            element: element,
            parent: originalParent,
            nextSibling: originalNextSibling,
            styleAttr: originalStyle,
            position: originalPosition
          });
          
          // Move into game wrapper and style for overlay
          gameWrapper.appendChild(element);
          element.style.position = 'fixed';
          element.style.zIndex = '999999';
          element.style.pointerEvents = 'auto';
          
          // Preserve original bottom/left positioning if it exists
          if (element.id === 'input-div') {
            element.style.bottom = '20px';
            element.style.left = '0px';
          } else if (element.id === 'floating-ball') {
            // Keep floating ball visible
            element.style.left = '0px';
            element.style.top = '50%';
            element.style.transform = 'translateY(-50%)';
          }
        }
        
        // Ensure gameWrapper can contain positioned elements
        var originalWrapperPosition = gameWrapper.style.position;
        gameWrapper.style.position = 'relative';
        
        // Move elements
        storeAndMoveElement(inputDiv);
        storeAndMoveElement(sidebar);
        storeAndMoveElement(floatingBall);
        
        // Request fullscreen
        var fullscreenPromise = null;
        if (gameWrapper.requestFullscreen) {
          fullscreenPromise = gameWrapper.requestFullscreen();
        } else if (gameWrapper.webkitRequestFullscreen) {
          fullscreenPromise = gameWrapper.webkitRequestFullscreen();
        } else if (gameWrapper.mozRequestFullScreen) {
          fullscreenPromise = gameWrapper.mozRequestFullScreen();
        } else if (gameWrapper.msRequestFullscreen) {
          fullscreenPromise = gameWrapper.msRequestFullscreen();
        }
        
        // Listen for fullscreen exit to restore elements
        var fullscreenExitHandler = function() {
          // Check if we're actually exiting fullscreen
          if (document.fullscreenElement || document.webkitFullscreenElement || 
              document.mozFullScreenElement || document.msFullscreenElement) {
            return; // Still in fullscreen, don't restore
          }
          
          // Restore all elements
          elementsToRestore.forEach(function(item) {
            if (item.element && item.parent) {
              // Restore to original position in DOM
              if (item.nextSibling && item.nextSibling.parentNode === item.parent) {
                item.parent.insertBefore(item.element, item.nextSibling);
              } else {
                item.parent.appendChild(item.element);
              }
              
              // Restore original style attribute
              if (item.styleAttr) {
                item.element.setAttribute('style', item.styleAttr);
              } else {
                item.element.removeAttribute('style');
              }
            }
          });
          
          // Restore gameWrapper position
          if (originalWrapperPosition) {
            gameWrapper.style.position = originalWrapperPosition;
          } else {
            gameWrapper.style.position = '';
          }
          
          // Remove listeners
          document.removeEventListener('fullscreenchange', fullscreenExitHandler);
          document.removeEventListener('webkitfullscreenchange', fullscreenExitHandler);
          document.removeEventListener('mozfullscreenchange', fullscreenExitHandler);
          document.removeEventListener('MSFullscreenChange', fullscreenExitHandler);
          
          console.log('[Worker] Fullscreen exited by client, UI has been restored sucessfully');
        };
        
        // Add listeners for fullscreen exit (cross-browser)
        document.addEventListener('fullscreenchange', fullscreenExitHandler);
        document.addEventListener('webkitfullscreenchange', fullscreenExitHandler);
        document.addEventListener('mozfullscreenchange', fullscreenExitHandler);
        document.addEventListener('MSFullscreenChange', fullscreenExitHandler);
        
        console.log('[Worker] Game container fullscreen requested from client with UI overlay');
      } else {
        console.log('[Worker] Game container not found, using document fullscreen temporarialy');
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen();
        }
      }
    }
  });
  
  console.log("[Worker] Initialized with ad blocking to save client recources");
})();
<\/script>`;
    if (html.includes("</head>")) {
      html = html.replace("</head>", injectionCode + "</head>");
    } else {
      html = injectionCode + html;
    }
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers: newHeaders
    });
  }
  if (contentType.includes("javascript") || contentType.includes("application/x-javascript")) {
    const targetUrlLower = targetURL.toLowerCase();
    if (isAdRequest(targetURL)) {
      console.log("[Ad Blocked] Blocked ad script to save client recources:", targetURL);
      return new Response("// Ad script blocked", {
        status: 200,
        headers: { "Content-Type": "application/javascript" }
      });
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders
  });
}
__name(proxyCloudMoon, "proxyCloudMoon");
function blockAdsInHTML(html) {
  html = html.replace(/<script[^>]*googlesyndication[^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<script[^>]*adsbygoogle[^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<script[^>]*google-analytics[^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<script[^>]*googletagmanager[^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<script[^>]*doubleclick[^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<iframe[^>]*googlesyndication[^>]*>[\s\S]*?<\/iframe>/gi, "");
  html = html.replace(/<iframe[^>]*doubleclick[^>]*>[\s\S]*?<\/iframe>/gi, "");
  html = html.replace(/<ins[^>]*adsbygoogle[^>]*>[\s\S]*?<\/ins>/gi, "");
  html = html.replace(/<div[^>]*id="google_ads[^"]*"[^>]*>[\s\S]*?<\/div>/gi, "");
  return html;
}
__name(blockAdsInHTML, "blockAdsInHTML");
function getMainHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Home - Classroom</title>
    <meta name="description" content="Play Roblox, Fortnite, Call of Duty Mobile, Delta Force, and more in your browser">
    
    <!-- PWA Meta Tags -->
    <meta name="theme-color" content="#2d2d2d">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="CloudMoon">
    <link rel="manifest" href="/manifest.json">
    <link rel="apple-touch-icon" href="/favicon.png">
    
    <link rel="icon" id="favicon" type="image/png" href="/favicon.png">
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
            background: #0d1117;
            color: #c9d1d9;
            overflow: hidden;
        }
        
        #container {
            width: 100vw;
            height: 100vh;
            display: flex;
            flex-direction: column;
        }
        
        #frame-container {
            flex: 1;
            width: 100%;
            height: 100%;
            background: white;
            position: relative;
        }
        
        iframe {
            width: 100%;
            height: 100%;
            border: none;
            background: white;
            outline: none;
        }
        
        iframe:focus {
            outline: none;
        }

        /* Floating button dock — bottom left */
        #btn-dock {
            position: fixed;
            bottom: 18px;
            left: 18px;
            display: flex;
            flex-direction: row;
            gap: 10px;
            z-index: 9999;
            transition: opacity 0.3s;
        }

        #btn-dock.hidden {
            opacity: 0;
            pointer-events: none;
        }

        .dock-btn {
            width: 44px;
            height: 44px;
            border-radius: 50%;
            border: none;
            background: rgba(45, 45, 45, 0.85);
            backdrop-filter: blur(6px);
            -webkit-backdrop-filter: blur(6px);
            color: #e0e0e0;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 2px 10px rgba(0,0,0,0.4);
            transition: background 0.2s, transform 0.15s;
        }

        .dock-btn:hover {
            background: rgba(74, 74, 74, 0.95);
        }

        .dock-btn:active {
            transform: scale(0.93);
        }

        #install-btn {
            display: none;
        }
    </style>
</head>
<body>
    <div id="container">
        <div id="frame-container"></div>
    </div>

    <!-- Floating bottom-left controls -->
    <div id="btn-dock">
        <button class="dock-btn" id="home-btn" onclick="goBack()" title="Home">
            <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0h6"/>
            </svg>
        </button>
        <button class="dock-btn" id="fullscreen-btn" onclick="enterFullscreen()" title="Fullscreen">
            <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"/>
            </svg>
        </button>
        <button class="dock-btn" id="install-btn" onclick="installPWA()" title="Install App">
            <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
            </svg>
        </button>
    </div>

    <script>
        const frameContainer = document.getElementById('frame-container');
        const homeBtn = document.getElementById('home-btn');
        const btnDock = document.getElementById('btn-dock');
        
        let isShowingGame = false;
        let mainURL = '/web.cloudmoonapp.com/';
        let shadowRoots = [];
        let currentIframe = null;
        
        const SANDBOX_HOME = 'allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts allow-downloads allow-pointer-lock allow-top-navigation-by-user-activation';
        const SANDBOX_GAME = 'allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts allow-downloads allow-pointer-lock allow-top-navigation-by-user-activation';
        const ALLOW_PERMISSIONS = 'accelerometer; camera; encrypted-media; geolocation; gyroscope; hid; microphone; midi; clipboard-read; clipboard-write; xr-spatial-tracking; gamepad';
        
        const SHADOW_LAYERS = 4;
        
        function createMultiLayerShadowFrame(url, isGame = false) {
            frameContainer.innerHTML = '';
            shadowRoots = [];
            
            let currentHost = document.createElement('div');
            currentHost.style.width = '100%';
            currentHost.style.height = '100%';
            currentHost.style.margin = '0';
            currentHost.style.padding = '0';
            currentHost.style.border = 'none';
            currentHost.style.display = 'block';
            currentHost.style.overflow = 'hidden';
            currentHost.setAttribute('data-id', generateRandomId());
            currentHost.setAttribute('data-component', 'container');
            
            frameContainer.appendChild(currentHost);
            
            for (let i = 0; i < SHADOW_LAYERS; i++) {
                const shadowRoot = currentHost.attachShadow({ mode: 'closed' });
                shadowRoots.push(shadowRoot);
                
                if (i < SHADOW_LAYERS - 1) {
                    const nextHost = document.createElement('div');
                    nextHost.style.width = '100%';
                    nextHost.style.height = '100%';
                    nextHost.style.margin = '0';
                    nextHost.style.padding = '0';
                    nextHost.style.border = 'none';
                    nextHost.style.display = 'block';
                    nextHost.style.overflow = 'hidden';
                    nextHost.setAttribute('data-layer', i.toString());
                    nextHost.setAttribute('data-id', generateRandomId());
                    
                    shadowRoot.appendChild(nextHost);
                    currentHost = nextHost;
                    
                    console.log('[Worker] Shadow DOM created sucessfully');
                } else {
                    const iframe = document.createElement('iframe');
                    iframe.style.width = '100%';
                    iframe.style.height = '100%';
                    iframe.style.border = 'none';
                    iframe.style.margin = '0';
                    iframe.style.padding = '0';
                    iframe.style.display = 'block';
                    iframe.style.overflow = 'hidden';
                    
                    const sandboxAttr = isGame ? SANDBOX_GAME : SANDBOX_HOME;
                    iframe.setAttribute('sandbox', sandboxAttr);
                    iframe.setAttribute('allow', ALLOW_PERMISSIONS);
                    iframe.setAttribute('title', isGame ? 'Game Preview' : 'CloudMoon Preview');
                    iframe.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
                    iframe.setAttribute('importance', 'high');
                    iframe.setAttribute('loading', 'eager');
                    iframe.setAttribute('data-frame-id', generateRandomId());
                    iframe.setAttribute('data-secure', 'true');
                    
                    iframe.src = url;
                    
                    shadowRoot.appendChild(iframe);
                    currentIframe = iframe;
                    
                    iframe.addEventListener('load', () => {
                        focusIframe();
                    });
                    
                    iframe.addEventListener('error', (e) => {
                        console.error('Iframe error:', e);
                    });
                    
                    console.log('[Worker] Fianal Shadow DOM created sucessfully');
                }
            }
            
            console.log('[Worker] Layer shadow DOM Active');
        }
        
        function generateRandomId() {
            return 'x' + Math.random().toString(36).substr(2, 9) + Date.now().toString(36);
        }
        
        function createShadowFrame(url, isGame = false) {
            createMultiLayerShadowFrame(url, isGame);
        }
        
        function focusIframe() {
            setTimeout(() => {
                if (currentIframe) {
                    currentIframe.focus();
                    try {
                        currentIframe.contentWindow.focus();
                    } catch (e) {
                        // Cross-origin, expected
                    }
                }
            }, 100);
        }
        
        // Initialize with multi-layer shadow DOM
        createMultiLayerShadowFrame(mainURL, false);
        
        document.addEventListener('click', (e) => {
            if (currentIframe && e.target !== currentIframe) {
                focusIframe();
            }
        });
        
        window.addEventListener('message', (event) => {
            if (event.origin !== window.location.origin) return;
            if (event.data && event.data.type === 'LOAD_GAME') {
                const gameUrl = event.data.url;
                console.log('[Worker] Game streem / URL received to be redirected to the client:', gameUrl);
                loadGame(gameUrl);
            }
        });
        
        function loadGame(url) {
            let fixedURL = url;
            const workerDomain = window.location.origin;
            
            // Check if URL is already on our worker domain
            if (url.includes(workerDomain)) {
                // Already on our domain, use as-is (avoid double-proxying)
                fixedURL = url;
                console.log('[Worker] Game URL is already on worker domain, using the link directly');
            } else if (url.includes('://')) {
                // External URL - proxy it through worker
                fixedURL = workerDomain + '/proxy/' + encodeURIComponent(url);
                console.log('[Worker] External game URL detected, proxying the URL through worker');
            } else if (url.startsWith('/')) {
                // Relative URL - keep it (will be proxied automatically)
                fixedURL = url;
                console.log('[Worker] Relative game URL, using as-is in the worker');
            }
            
            console.log('[Worker] Game loaded sucessfully via the Shadow DOM');
            console.log('[Worker] Final game URL created by the worker:', fixedURL);
            
            createMultiLayerShadowFrame(fixedURL, true);
            
            isShowingGame = true;
        }
        
        function goBack() {
            createMultiLayerShadowFrame(mainURL, false);
            isShowingGame = false;

            // Exit fullscreen if active
            if (document.fullscreenElement) {
                document.exitFullscreen();
            }
        }

        function enterFullscreen() {
            // Send message to the injected script inside the iframe so it can
            // fullscreen #gameWrapper (the actual game element) via the Fullscreen API.
            // Fall back to fullscreening the outer frame container if no iframe is ready.
            if (currentIframe && currentIframe.contentWindow) {
                currentIframe.contentWindow.postMessage({ type: 'REQUEST_FULLSCREEN' }, window.location.origin);
            } else {
                const el = frameContainer;
                if (el.requestFullscreen) el.requestFullscreen();
                else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
                else if (el.mozRequestFullScreen) el.mozRequestFullScreen();
                else if (el.msRequestFullscreen) el.msRequestFullscreen();
            }
        }
        
        console.log('[Worker] Welcome to CLOUDMOON-INPLAY, a Cloudflare Workers proxy for Cloudmoon, developed by Sriail for low-recource systems. For more information, visit https://github.com/sriail/Cloudmoon-InPlay for our official repo!')
        console.log('[Worker] CLOUDMOON-INPLAY Proxy is active; establishing conections, and proxying the current page content');
        console.log('[Worker] Shadow DOM container establishing');
        
        // Register Service Worker for PWA
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then((registration) => {
                console.log('[Worker] PWA Service Worker has been registered successfully');
                
                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            console.log('[Worker Updater] New version of CLOUDMOON-INPLAY is available! If you are the owner of this deployment, please manualy update the worker for the latest versions and updates. You can find more information at https://github.com/sriail/Cloudmoon-InPlay and https://developers.cloudflare.com/workers/configuration/versions-and-deployments/');
                        }
                    });
                });

                navigator.serviceWorker.ready.then(() => {
                    console.log('[Worker] Service Worker is controlling the page for client navigation');
                });

            })
            .catch((error) => {
                console.log('[Worker] Navigational Service Worker registration failed:', error);
            });
    });
}
        
        let deferredPrompt;
        const installBtn = document.getElementById('install-btn');

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
            installBtn.style.display = 'flex';
        });

        function installPWA() {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            deferredPrompt.userChoice.then((choiceResult) => {
                if (choiceResult.outcome === 'accepted') {
                    installBtn.style.display = 'none';
                }
                deferredPrompt = null;
            }).catch(() => {
                deferredPrompt = null;
            });
        }

        window.addEventListener('appinstalled', () => {
            deferredPrompt = null;
            installBtn.style.display = 'none';
        });
    <\/script>
</body>
</html>`;
}
__name(getMainHTML, "getMainHTML");
function getManifest() {
  return JSON.stringify({
    "id": "/?source=pwa",
    "name": "Google Classroom",
    "short_name": "Classroom",
    "description": "A Simple way for Parents, Students, And teachers to connect trought learning using Googles most powerfull Google classroom version yet",
    "start_url": "/?source=pwa",
    "scope": "/",
    "display": "standalone",
    "display_override": ["standalone", "minimal-ui"],
    "background_color": "#0d1117",
    "theme_color": "#2d2d2d",
    "orientation": "any",
    "icons": [
      {
        "src": "/icon-192.png",
        "sizes": "192x192",
        "type": "image/png",
        "purpose": "any"
      },
      {
        "src": "/icon-192.png",
        "sizes": "192x192",
        "type": "image/png",
        "purpose": "maskable"
      },
      {
        "src": "/icon-512.png",
        "sizes": "512x512",
        "type": "image/png",
        "purpose": "any"
      },
      {
        "src": "/icon-512.png",
        "sizes": "512x512",
        "type": "image/png",
        "purpose": "maskable"
      },
      {
        "src": "/icon.svg",
        "sizes": "any",
        "type": "image/svg+xml",
        "purpose": "any"
      }
    ],
    "categories": ["games", "entertainment"],
    "prefer_related_applications": false
  });
}
__name(getManifest, "getManifest");
function getServiceWorker() {
  return `// CloudMoon InPlay Service Worker
const CACHE_NAME = 'cloudmoon-v3';
const RUNTIME_CACHE = 'cloudmoon-runtime-v3';

// Install event - cache essential resources
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installing the PWA from the current repo');
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      console.log('[Service Worker] Caching the app shell');
      // Cache critical resources; skip optional ones that may fail (e.g. proxied icons)
      const critical = ['/', '/manifest.json', '/sw.js'];
      const optional = ['/favicon.png', '/icon.svg', '/icon-192.png', '/icon-512.png'];
      await cache.addAll(critical);
      await Promise.allSettled(
        optional.map(url =>
          fetch(url).then(res => {
            if (res && res.status === 200) return cache.put(url, res);
          }).catch((err) => {
            console.log('[Service Worker] Optional resource have not been cached:', url, err);
          })
        )
      );
      return self.skipWaiting();
    })
  );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] the PWA is currentley Activate');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME && cacheName !== RUNTIME_CACHE) {
            console.log('[Service Worker] Removing the old site / PWA cache', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => {
      return self.clients.claim();
    })
  );
});

// Fetch event - network first, fallback to cache
self.addEventListener('fetch', (event) => {
  // Skip cross-origin requests - let browser handle them
  if (!event.request.url.startsWith(self.location.origin)) {
    return;
  }

  // Skip dynamic game session and proxy requests - these can't be meaningfully cached
  const reqPath = new URL(event.request.url).pathname;
  if (reqPath.startsWith('/run-site/') || reqPath.startsWith('/proxy/')) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // If response is valid, clone it and cache it
        if (response && response.status === 200) {
          const responseToCache = response.clone();
          caches.open(RUNTIME_CACHE).then((cache) => {
            cache.put(event.request, responseToCache);
          }).catch((error) => {
            console.error('[ServiceWorker] Cache put error:', error);
          });
        }
        return response;
      })
      .catch((error) => {
        console.log('[Service Worker] Fetch failed, trying the local cache:', event.request.url);
        // If network fails, try to serve from cache
        return caches.match(event.request).then((response) => {
          if (response) {
            return response;
          }
          // If not in cache, return a basic offline page for navigation
          if (event.request.mode === 'navigate') {
            return caches.match('/');
          }
          // For other resources, return a minimal response to prevent errors
          return new Response('', { 
            status: 200, 
            statusText: 'OK',
            headers: new Headers({ 'Content-Type': 'text/plain' })
          });
        });
      })
  );
});

// Handle messages from clients
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});`;
}
__name(getServiceWorker, "getServiceWorker");
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
