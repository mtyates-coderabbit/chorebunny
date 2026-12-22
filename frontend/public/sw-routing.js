/* Pure request-routing rules for sw.js; kept separate so they can be unit tested outside a worker. */
(function (scope) {
  var CACHE_VERSION = "v1";
  var CACHE_NAME = "chorebunny-shell-" + CACHE_VERSION;
  var OFFLINE_URL = "/offline.html";
  var PRECACHE_URLS = [
    OFFLINE_URL,
    "/icons/icon-192.png",
    "/icons/icon-512.png",
    "/icons/apple-touch-icon.png",
  ];

  /**
   * Decide how the worker handles a request:
   * "passthrough" (let the browser go to the network untouched), "navigate" (network, falling back to
   * the offline page), or "cache-first" (immutable static assets).
   */
  function strategyFor(request, origin) {
    var url = new URL(request.url);
    if (request.method !== "GET" || url.origin !== origin) return "passthrough";
    if (url.pathname === "/api" || url.pathname.indexOf("/api/") === 0) return "passthrough";
    if (request.mode === "navigate") return "navigate";
    if (url.pathname.indexOf("/_next/static/") === 0) return "cache-first";
    if (PRECACHE_URLS.indexOf(url.pathname) !== -1) return "cache-first";
    return "passthrough";
  }

  /** Only plain same-origin 200s may be cached, so 401 auth challenges and redirects never become the shell. */
  function isCacheable(response) {
    return Boolean(response) && response.status === 200 && response.type === "basic" && !response.redirected;
  }

  /** Names of caches left over from older worker versions that should be deleted on activate. */
  function staleCaches(names) {
    return names.filter(function (name) {
      return name.indexOf("chorebunny-") === 0 && name !== CACHE_NAME;
    });
  }

  scope.ChoreBunnySW = {
    CACHE_NAME: CACHE_NAME,
    OFFLINE_URL: OFFLINE_URL,
    PRECACHE_URLS: PRECACHE_URLS,
    strategyFor: strategyFor,
    isCacheable: isCacheable,
    staleCaches: staleCaches,
  };
})(self);
