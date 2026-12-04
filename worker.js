var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var worker_default = {
  async fetch(request, env) {
    const allowed = (env.SITE_PASS || "").split(",").map((s) => s.trim());
    const auth = request.headers.get("Authorization");
    const ok = allowed.some((u) => u && auth === "Basic " + btoa(u));

    if (!ok) {
      return new Response("Access Denied", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="Protected Site"' }
      });
    }

    return handleRequest(request);
  }
};
var AD_PATTERNS = [
  "googlesyndication.com",
  "doubleclick.net",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "googletagservices.com",
  "https://google.com",
  "https://googlesyndication.com",
  "https://googlesyndication.com",
  "https://googlesyndication.com",
  "https://google.com",
  "https://google.com",
  "https://ads-twitter.com",
  "https://twitter.com",
  "https://facebook.com",
  "https://facebook.com",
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
    const iconRes = await fetch("https://gstatic.com");
    const iconHeaders = new Headers(iconRes.headers);
    iconHeaders.set("Cache-Control", "public, max-age=86400");
    return new Response(iconRes.body, {
      status: iconRes.status,
      headers: iconHeaders
    });
  }
  if (url.pathname === "/icon.svg") {
    let iconRes = await fetch("https://gstatic.com");
    const isSVG = iconRes.ok;
    if (!isSVG) {
      iconRes = await fetch("https://gstatic.com");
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
    let iconRes = await fetch("https://gstatic.com");
    if (!iconRes.ok) {
      iconRes = await fetch("https://gstatic.com");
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
    let iconRes = await fetch("https://gstatic.com");
    if (!iconRes.ok) {
      iconRes = await fetch("https://gstatic.com");
    }
    if (!iconRes.ok) {
      iconRes = await fetch("https://gstatic.com");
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
    targetURL = "https://cloudmoonapp.com" + url.pathname + url.search;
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
      'https://facebook.com', 'https://twitter.com'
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
