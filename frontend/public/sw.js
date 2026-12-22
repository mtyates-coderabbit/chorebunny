/* ChoreBunny service worker: offline app shell plus Web Push reminders. /api/* is never cached. */
importScripts("/sw-routing.js");

var SW = self.ChoreBunnySW;

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SW.CACHE_NAME).then(function (cache) {
      return Promise.all(
        SW.PRECACHE_URLS.map(function (url) {
          return fetch(url, { cache: "reload" }).then(function (response) {
            if (!SW.isCacheable(response)) throw new Error("Refusing to precache " + url + " (" + response.status + ")");
            return cache.put(url, response);
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(SW.staleCaches(names).map(function (name) {
        return caches.delete(name);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function offlineFallback() {
  return caches.match(SW.OFFLINE_URL).then(function (cached) {
    return cached || new Response("You're offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  });
}

function cacheFirst(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (response) {
      if (SW.isCacheable(response)) {
        var copy = response.clone();
        caches.open(SW.CACHE_NAME).then(function (cache) {
          cache.put(request, copy);
        });
      }
      return response;
    });
  });
}

self.addEventListener("fetch", function (event) {
  var strategy = SW.strategyFor(event.request, self.location.origin);
  if (strategy === "navigate") {
    event.respondWith(fetch(event.request).catch(offlineFallback));
  } else if (strategy === "cache-first") {
    event.respondWith(cacheFirst(event.request));
  }
});

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { body: event.data ? event.data.text() : "" };
  }
  var routine = data.routine === "evening" ? "evening" : "morning";
  event.waitUntil(
    self.registration.showNotification(data.title || "ChoreBunny", {
      body: data.body || "Time for your chores!",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "chorebunny-" + routine,
      data: { url: "/" + routine },
    })
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (windows) {
      for (var i = 0; i < windows.length; i++) {
        if ("focus" in windows[i]) {
          windows[i].navigate(target);
          return windows[i].focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
