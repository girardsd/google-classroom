var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ==========================================
// AUTH, BAN, TIMEOUT & DAILY LIMIT SYSTEM
// ==========================================
const ADMIN_PASS = "jarvis";
const COOKIE_NAME = "cm_session";

function getTodayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > -1) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

async function signValue(val) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(ADMIN_PASS + "_secret_salt_v1"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(val));
  const hex = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${val}.${hex}`;
}

async function verifyValue(signed) {
  if (!signed || !signed.includes(".")) return null;
  const idx = signed.lastIndexOf(".");
  const val = signed.slice(0, idx);
  const expected = await signValue(val);
  return signed === expected ? val : null;
}

async function hashPass(pass) {
  const data = new TextEncoder().encode(pass + "_cm_pw_salt");
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function getAllUsers(env) {
  const raw = await env.USERS_DB.get("ALL_USERS");
  return raw ? JSON.parse(raw) : {};
}

async function saveAllUsers(env, users) {
  await env.USERS_DB.put("ALL_USERS", JSON.stringify(users));
}

async function getConfig(env) {
  const raw = await env.USERS_DB.get("SITE_CONFIG");
  return raw ? JSON.parse(raw) : { globalDailyLimit: 0 };
}

async function saveConfig(env, cfg) {
  await env.USERS_DB.put("SITE_CONFIG", JSON.stringify(cfg));
}

function getEffectiveLimit(user, cfg) {
  if (user.dailyLimit !== null && user.dailyLimit !== undefined && user.dailyLimit !== "") {
    return Number(user.dailyLimit);
  }
  return Number(cfg.globalDailyLimit || 0);
}

function checkUserAccess(user, cfg) {
  if (!user) return { ok: false, reason: "not_logged_in" };
  if (user.banned) {
    return { ok: false, reason: "banned", message: "Your account has been banned by the admin." };
  }
  const now = Date.now();
  if (user.timeoutUntil && user.timeoutUntil > now) {
    const minsLeft = Math.ceil((user.timeoutUntil - now) / 60000);
    return {
      ok: false,
      reason: "timeout",
      message: `You are in timeout for ${minsLeft} more minute${minsLeft === 1 ? "" : "s"}.`
    };
  }
  const today = getTodayUTC();
  const used = user.lastDate === today ? (user.usedMinutes || 0) : 0;
  const limit = getEffectiveLimit(user, cfg);
  if (limit > 0 && used >= limit) {
    return {
      ok: false,
      reason: "limit",
      message: `You reached your daily limit of ${limit} minute${limit === 1 ? "" : "s"}. Come back tomorrow!`
    };
  }
  return { ok: true, used, limit };
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderAuthHTML(errorMsg = "", statusMsg = "") {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Home - Classroom</title>
<link rel="icon" type="image/png" href="https://ssl.gstatic.com/classroom/favicon.png">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; }
  body { background: #0d1117; color: #e6edf3; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 14px; padding: 28px; width: 100%; max-width: 380px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); }
  h1 { font-size: 1.4rem; margin-bottom: 6px; text-align: center; }
  p.sub { color: #8b949e; font-size: 0.88rem; text-align: center; margin-bottom: 20px; }
  .tabs { display: flex; background: #0d1117; border-radius: 8px; padding: 4px; margin-bottom: 18px; border: 1px solid #30363d; }
  .tab { flex: 1; padding: 8px; border: none; background: transparent; color: #8b949e; font-weight: 600; border-radius: 6px; cursor: pointer; }
  .tab.active { background: #238636; color: #fff; }
  label { display: block; font-size: 0.82rem; color: #8b949e; margin-bottom: 6px; }
  input { width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #30363d; background: #0d1117; color: #fff; font-size: 0.95rem; margin-bottom: 14px; }
  input:focus { outline: none; border-color: #58a6ff; }
  button.submit { width: 100%; padding: 11px; border: none; border-radius: 8px; background: #238636; color: #fff; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
  button.submit:hover { background: #2ea043; }
  .alert { padding: 10px 12px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 14px; text-align: center; }
  .alert.err { background: rgba(248,81,73,0.15); border: 1px solid #f85149; color: #ff7b72; }
  .alert.ok { background: rgba(46,160,67,0.15); border: 1px solid #2ea043; color: #7ee787; }
</style>
</head>
<body>
<div class="card">
  <h1 id="form-title">Sign In</h1>
  <p class="sub">Username &amp; password only — no email required</p>
  ${errorMsg ? `<div class="alert err">${escapeHTML(errorMsg)}</div>` : ""}
  ${statusMsg ? `<div class="alert ok">${escapeHTML(statusMsg)}</div>` : ""}
  <div class="tabs">
    <button type="button" class="tab active" id="tab-login" onclick="setMode('login')">Log In</button>
    <button type="button" class="tab" id="tab-signup" onclick="setMode('signup')">Create Account</button>
  </div>
  <form method="POST" action="/auth">
    <input type="hidden" name="mode" id="mode-input" value="login">
    <label>Username</label>
    <input type="text" name="username" required minlength="2" maxlength="20" pattern="[a-zA-Z0-9_-]+" title="Letters, numbers, _ or - only" placeholder="Enter username" autocomplete="username">
    <label>Password</label>
    <input type="password" name="password" required minlength="3" maxlength="50" placeholder="Enter password" autocomplete="current-password">
    <button type="submit" class="submit" id="submit-btn">Log In</button>
  </form>
</div>
<script>
function setMode(m) {
  document.getElementById('mode-input').value = m;
  document.getElementById('tab-login').classList.toggle('active', m === 'login');
  document.getElementById('tab-signup').classList.toggle('active', m === 'signup');
  document.getElementById('form-title').textContent = m === 'login' ? 'Sign In' : 'Create Account';
  document.getElementById('submit-btn').textContent = m === 'login' ? 'Log In' : 'Create Account';
}
</script>
</body>
</html>`;
}

function renderBlockedHTML(title, message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Access Restricted</title>
<style>
  body { background: #0d1117; color: #e6edf3; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; margin: 0; }
  .box { background: #161b22; border: 1px solid #f85149; border-radius: 14px; padding: 28px; max-width: 400px; width: 100%; text-align: center; }
  h1 { color: #ff7b72; font-size: 1.35rem; margin-bottom: 10px; }
  p { color: #8b949e; font-size: 0.95rem; margin-bottom: 20px; line-height: 1.45; }
  a { display: inline-block; padding: 9px 18px; background: #21262d; color: #c9d1d9; text-decoration: none; border-radius: 8px; border: 1px solid #30363d; font-size: 0.88rem; }
  a:hover { background: #30363d; }
</style>
</head>
<body>
<div class="box">
  <h1>${escapeHTML(title)}</h1>
  <p>${escapeHTML(message)}</p>
  <a href="/logout">Log Out / Switch Account</a>
</div>
</body>
</html>`;
}

function renderAdminLoginHTML(err = "") {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Admin Panel</title>
<style>
  body { background: #0d1117; color: #e6edf3; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; margin: 0; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 14px; padding: 26px; width: 100%; max-width: 340px; }
  h2 { margin-bottom: 14px; text-align: center; }
  input { width: 100%; padding: 10px; border-radius: 8px; border: 1px solid #30363d; background: #0d1117; color: #fff; margin-bottom: 12px; box-sizing: border-box; }
  button { width: 100%; padding: 10px; border: none; border-radius: 8px; background: #1f6feb; color: #fff; font-weight: 600; cursor: pointer; }
  .err { color: #ff7b72; font-size: 0.85rem; text-align: center; margin-bottom: 10px; }
</style>
</head>
<body>
<div class="card">
  <h2>Admin Access</h2>
  ${err ? `<div class="err">${escapeHTML(err)}</div>` : ""}
  <form method="POST" action="/admin">
    <input type="hidden" name="action" value="admin_login">
    <input type="password" name="admin_pass" placeholder="Admin password" required autofocus>
    <button type="submit">Unlock Panel</button>
  </form>
</div>
</body>
</html>`;
}

function renderAdminDashboardHTML(users, cfg, msg = "") {
  const today = getTodayUTC();
  const now = Date.now();
  const names = Object.keys(users).sort();

  const rows = names.map((uname) => {
    const safeName = escapeHTML(uname);
    const u = users[uname];
    const usedToday = u.lastDate === today ? (u.usedMinutes || 0) : 0;
    const effLimit = getEffectiveLimit(u, cfg);
    const inTimeout = u.timeoutUntil && u.timeoutUntil > now;
    const timeoutMins = inTimeout ? Math.ceil((u.timeoutUntil - now) / 60000) : 0;

    let statusBadge = `<span style="color:#7ee787;">Active</span>`;
    if (u.banned) statusBadge = `<span style="color:#ff7b72;font-weight:bold;">BANNED</span>`;
    else if (inTimeout) statusBadge = `<span style="color:#d29922;font-weight:bold;">Timeout (${timeoutMins}m)</span>`;

    return `
    <tr>
      <td><strong>${safeName}</strong><br><small style="color:#8b949e;">${statusBadge}</small></td>
      <td>${usedToday}m / ${effLimit > 0 ? effLimit + "m" : "unlimited"}</td>
      <td>
        <div class="actions">
          <form method="POST" action="/admin" class="inline">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="${u.banned ? "unban" : "ban"}">
            <button type="submit" class="btn ${u.banned ? "green" : "red"}">${u.banned ? "Unban" : "Ban"}</button>
          </form>

          <form method="POST" action="/admin" class="inline">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="timeout">
            <input type="number" name="minutes" min="1" max="10080" placeholder="mins" class="num" required>
            <button type="submit" class="btn yellow">Timeout</button>
          </form>

          ${inTimeout ? `
          <form method="POST" action="/admin" class="inline">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="clear_timeout">
            <button type="submit" class="btn">End Timeout</button>
          </form>` : ""}

          <form method="POST" action="/admin" class="inline">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="user_limit">
            <input type="number" name="minutes" min="0" max="1440" value="${u.dailyLimit ?? ""}" placeholder="cap" class="num">
            <button type="submit" class="btn blue">Set Cap</button>
          </form>

          <form method="POST" action="/admin" class="inline">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="reset_time">
            <button type="submit" class="btn">Reset Timer</button>
          </form>

          <form method="POST" action="/admin" class="inline" onsubmit="return confirm('Delete ${safeName}?')">
            <input type="hidden" name="username" value="${safeName}">
            <input type="hidden" name="action" value="delete">
            <button type="submit" class="btn red">Delete</button>
          </form>
        </div>
      </td>
    </tr>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Admin Panel</title>
<style>
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; }
  body { background: #0d1117; color: #e6edf3; padding: 20px; margin: 0; }
  .wrap { max-width: 960px; margin: 0 auto; }
  .top { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 18px; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 18px; margin-bottom: 18px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 12px 10px; border-bottom: 1px solid #30363d; vertical-align: middle; }
  th { color: #8b949e; font-size: 0.85rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .inline { display: inline-flex; gap: 4px; align-items: center; }
  .num { width: 64px; padding: 5px 6px; border-radius: 6px; border: 1px solid #30363d; background: #0d1117; color: #fff; font-size: 0.82rem; }
  .btn { padding: 5px 10px; border-radius: 6px; border: 1px solid #30363d; background: #21262d; color: #e6edf3; font-size: 0.8rem; cursor: pointer; font-weight: 600; }
  .btn:hover { background: #30363d; }
  .btn.red { background: #da3633; border-color: #f85149; color: #fff; }
  .btn.green { background: #238636; border-color: #2ea043; color: #fff; }
  .btn.yellow { background: #9e6a03; border-color: #d29922; color: #fff; }
  .btn.blue { background: #1f6feb; border-color: #388bfd; color: #fff; }
  .msg { background: rgba(46,160,67,0.15); border: 1px solid #2ea043; color: #7ee787; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-size: 0.9rem; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <h2>Admin Controls (${names.length} users)</h2>
    <div>
      <a href="/" class="btn" style="text-decoration:none;">Back to Site</a>
      <a href="/logout" class="btn" style="text-decoration:none;">Log Out</a>
    </div>
  </div>
  ${msg ? `<div class="msg">${escapeHTML(msg)}</div>` : ""}
  <div class="card">
    <form method="POST" action="/admin" class="inline" style="flex-wrap:wrap;gap:10px;">
      <input type="hidden" name="action" value="global_limit">
      <label><strong>Global Daily Limit (minutes/day, 0 = unlimited):</strong></label>
      <input type="number" name="minutes" min="0" max="1440" value="${Number(cfg.globalDailyLimit || 0)}" class="num" style="width:80px;">
      <button type="submit" class="btn blue">Save Global Limit</button>
    </form>
    <p style="color:#8b949e;font-size:0.82rem;margin-top:8px;">Tip: Leave a user's individual "cap" blank to use the Global Daily Limit, or set a custom number (0 = unlimited for that user).</p>
    <table>
      <thead>
        <tr>
          <th>User</th>
          <th>Today / Cap</th>
          <th>Controls</th>
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="3" style="color:#8b949e;text-align:center;">No accounts created yet.</td></tr>`}
      </tbody>
    </table>
  </div>
</div>
</body>
</html>`;
}

// ==========================================
// MAIN WORKER ENTRYPOINT
// ==========================================
var worker_default = {
  async fetch(request, env) {
    if (!env.USERS_DB) {
      return new Response("Setup incomplete: Please bind your USERS_DB KV namespace in Cloudflare Settings > Bindings.", { status: 500 });
    }

    const url = new URL(request.url);
    const cookies = parseCookies(request.headers.get("Cookie"));

    if (url.pathname === "/logout") {
      return new Response(null, {
        status: 302,
        headers: {
          "Location": "/",
          "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
        }
      });
    }

    if (url.pathname === "/admin") {
      const adminCookie = await verifyValue(cookies["cm_admin"]);
      const isAdmin = adminCookie === "admin_ok";

      if (request.method === "POST") {
        const form = await request.formData();
        const action = form.get("action");

        if (action === "admin_login") {
          if (form.get("admin_pass") === ADMIN_PASS) {
            const signedAdmin = await signValue("admin_ok");
            return new Response(null, {
              status: 302,
              headers: {
                "Location": "/admin",
                "Set-Cookie": `cm_admin=${signedAdmin}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
              }
            });
          }
          return new Response(renderAdminLoginHTML("Wrong admin password."), {
            headers: { "Content-Type": "text/html;charset=UTF-8" }
          });
        }

        if (!isAdmin) {
          return new Response(renderAdminLoginHTML("Session expired."), {
            headers: { "Content-Type": "text/html;charset=UTF-8" }
          });
        }

        const users = await getAllUsers(env);
        const cfg = await getConfig(env);
        const uname = (form.get("username") || "").toString();
        let notice = "Updated.";

        if (action === "global_limit") {
          cfg.globalDailyLimit = Math.max(0, Number(form.get("minutes") || 0));
          await saveConfig(env, cfg);
          notice = `Global daily limit set to ${cfg.globalDailyLimit} minutes.`;
        } else if (users[uname]) {
          if (action === "ban") {
            users[uname].banned = true;
            notice = `Banned ${uname}.`;
          } else if (action === "unban") {
            users[uname].banned = false;
            notice = `Unbanned ${uname}.`;
          } else if (action === "timeout") {
            const mins = Math.max(1, Number(form.get("minutes") || 10));
            users[uname].timeoutUntil = Date.now() + mins * 60000;
            notice = `Timed out ${uname} for ${mins} minutes.`;
          } else if (action === "clear_timeout") {
            users[uname].timeoutUntil = 0;
            notice = `Cleared timeout for ${uname}.`;
          } else if (action === "user_limit") {
            const rawCap = (form.get("minutes") || "").toString().trim();
            users[uname].dailyLimit = rawCap === "" ? null : Math.max(0, Number(rawCap));
            notice = `Updated daily cap for ${uname}.`;
          } else if (action === "reset_time") {
            users[uname].usedMinutes = 0;
            users[uname].lastDate = getTodayUTC();
            notice = `Reset daily timer for ${uname}.`;
          } else if (action === "delete") {
            delete users[uname];
            notice = `Deleted account ${uname}.`;
          }
          await saveAllUsers(env, users);
        }

        return new Response(renderAdminDashboardHTML(users, cfg, notice), {
          headers: { "Content-Type": "text/html;charset=UTF-8" }
        });
      }

      if (!isAdmin) {
        return new Response(renderAdminLoginHTML(), {
          headers: { "Content-Type": "text/html;charset=UTF-8" }
        });
      }

      const users = await getAllUsers(env);
      const cfg = await getConfig(env);
      return new Response(renderAdminDashboardHTML(users, cfg), {
        headers: { "Content-Type": "text/html;charset=UTF-8" }
      });
    }

    if (url.pathname === "/auth" && request.method === "POST") {
      const form = await request.formData();
      const mode = (form.get("mode") || "login").toString();
      const username = (form.get("username") || "").toString().trim().toLowerCase();
      const password = (form.get("password") || "").toString();

      if (!/^[a-z0-9_-]{2,20}$/.test(username)) {
        return new Response(renderAuthHTML("Username must be 2-20 letters, numbers, _ or -."), {
          headers: { "Content-Type": "text/html;charset=UTF-8" }
        });
      }

      const users = await getAllUsers(env);
      const passHash = await hashPass(password);

      if (mode === "signup") {
        if (users[username]) {
          return new Response(renderAuthHTML("That username is already taken."), {
            headers: { "Content-Type": "text/html;charset=UTF-8" }
          });
        }
        users[username] = {
          passHash,
          banned: false,
          timeoutUntil: 0,
          dailyLimit: null,
          usedMinutes: 0,
          lastDate: getTodayUTC()
        };
        await saveAllUsers(env, users);
      } else {
        const u = users[username];
        if (!u || u.passHash !== passHash) {
          return new Response(renderAuthHTML("Invalid username or password."), {
            headers: { "Content-Type": "text/html;charset=UTF-8" }
          });
        }
      }

      const signedUser = await signValue(username);
      return new Response(null, {
        status: 302,
        headers: {
          "Location": "/",
          "Set-Cookie": `${COOKIE_NAME}=${signedUser}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`
        }
      });
    }

    const verifiedUser = await verifyValue(cookies[COOKIE_NAME]);
    if (!verifiedUser) {
      return new Response(renderAuthHTML(), {
        status: 401,
        headers: { "Content-Type": "text/html;charset=UTF-8" }
      });
    }

    const users = await getAllUsers(env);
    const cfg = await getConfig(env);
    const userObj = users[verifiedUser];
    const access = checkUserAccess(userObj, cfg);

    if (!access.ok) {
      if (access.reason === "not_logged_in") {
        return new Response(renderAuthHTML(), {
          status: 401,
          headers: {
            "Content-Type": "text/html;charset=UTF-8",
            "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
          }
        });
      }
      const titleMap = {
        banned: "Account Banned",
        timeout: "Account in Timeout",
        limit: "Daily Time Limit Reached"
      };
      return new Response(renderBlockedHTML(titleMap[access.reason] || "Access Denied", access.message), {
        status: 403,
        headers: { "Content-Type": "text/html;charset=UTF-8" }
      });
    }

    if (url.pathname === "/__ping" && request.method === "POST") {
      const today = getTodayUTC();
      if (userObj.lastDate !== today) {
        userObj.lastDate = today;
        userObj.usedMinutes = 0;
      }
      userObj.usedMinutes = (userObj.usedMinutes || 0) + 2;
      await saveAllUsers(env, users);
      const recheck = checkUserAccess(userObj, cfg);
      return new Response(JSON.stringify({ ok: recheck.ok, reason: recheck.reason || null }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return handleRequest(request);
  }
};

// ==========================================
// ORIGINAL PROXY & AD-BLOCKER CODE
// ==========================================
