import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { OfflineBanner } from "@/components/OfflineBanner";
import { registerServiceWorker } from "@/lib/service-worker";

interface RoutingRules {
  CACHE_NAME: string;
  OFFLINE_URL: string;
  PRECACHE_URLS: string[];
  strategyFor(request: { url: string; method: string; mode: string }, origin: string): string;
  isCacheable(response: { status: number; type: string; redirected: boolean } | undefined): boolean;
  staleCaches(names: string[]): string[];
}

const publicDir = join(__dirname, "..", "..", "public");

function loadRoutingRules(): RoutingRules {
  const self: { ChoreBunnySW?: RoutingRules } = {};
  runInNewContext(readFileSync(join(publicDir, "sw-routing.js"), "utf8"), { self, URL });
  return self.ChoreBunnySW as RoutingRules;
}

const origin = "https://chores.example";
const get = (path: string, mode = "cors") => ({ url: `${origin}${path}`, method: "GET", mode });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("web app manifest", () => {
  it("describes an installable standalone ChoreBunny app", () => {
    const result = manifest();
    expect(result).toMatchObject({
      name: "ChoreBunny",
      short_name: "ChoreBunny",
      start_url: "/",
      display: "standalone",
      background_color: "#FFF8F0",
      theme_color: "#F97316",
    });
    const sizes = (result.icons ?? []).map((icon) => `${icon.sizes} ${icon.purpose}`);
    expect(sizes).toEqual(
      expect.arrayContaining(["192x192 any", "512x512 any", "512x512 maskable"]),
    );
  });

  it("points at icon files that exist", () => {
    for (const icon of manifest().icons ?? []) {
      expect(() => readFileSync(join(publicDir, icon.src))).not.toThrow();
    }
  });
});

describe("service worker routing", () => {
  const sw = loadRoutingRules();

  it("never intercepts API calls, so completion data always comes from the network", () => {
    expect(sw.strategyFor(get("/api/completions?date=2026-12-21"), origin)).toBe("passthrough");
    expect(sw.strategyFor(get("/api"), origin)).toBe("passthrough");
    expect(sw.strategyFor({ ...get("/api/completions"), method: "POST" }, origin)).toBe("passthrough");
    expect(sw.strategyFor(get("/api/tasks", "navigate"), origin)).toBe("passthrough");
  });

  it("falls back to the offline page for page navigations", () => {
    expect(sw.strategyFor(get("/morning", "navigate"), origin)).toBe("navigate");
    expect(sw.strategyFor(get("/", "navigate"), origin)).toBe("navigate");
  });

  it("serves hashed static assets and shell files cache-first", () => {
    expect(sw.strategyFor(get("/_next/static/chunks/app.js"), origin)).toBe("cache-first");
    expect(sw.strategyFor(get("/icons/icon-192.png"), origin)).toBe("cache-first");
    expect(sw.PRECACHE_URLS).toContain(sw.OFFLINE_URL);
  });

  it("ignores cross-origin and other same-origin requests", () => {
    expect(sw.strategyFor({ url: "https://fonts.example/a.woff2", method: "GET", mode: "cors" }, origin)).toBe("passthrough");
    expect(sw.strategyFor(get("/manifest.webmanifest"), origin)).toBe("passthrough");
  });

  it("refuses to cache auth challenges, redirects, and opaque responses", () => {
    expect(sw.isCacheable({ status: 200, type: "basic", redirected: false })).toBe(true);
    expect(sw.isCacheable({ status: 401, type: "basic", redirected: false })).toBe(false);
    expect(sw.isCacheable({ status: 200, type: "basic", redirected: true })).toBe(false);
    expect(sw.isCacheable({ status: 200, type: "opaque", redirected: false })).toBe(false);
    expect(sw.isCacheable(undefined)).toBe(false);
  });

  it("removes only older ChoreBunny caches on activate", () => {
    expect(sw.CACHE_NAME).toMatch(/^chorebunny-shell-v\d+$/);
    expect(sw.staleCaches(["chorebunny-shell-v0", sw.CACHE_NAME, "other-app"])).toEqual(["chorebunny-shell-v0"]);
  });
});

describe("OfflineBanner", () => {
  it("appears when the browser goes offline and hides when it reconnects", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    onLine.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status")).toHaveTextContent("You're offline");

    onLine.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("registerServiceWorker", () => {
  it("registers /sw.js at the root scope", async () => {
    const registration = {} as ServiceWorkerRegistration;
    const register = vi.fn().mockResolvedValue(registration);
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    await expect(registerServiceWorker()).resolves.toBe(registration);
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });

  it("resolves to undefined when registration fails or is unsupported", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("navigator", { serviceWorker: { register: vi.fn().mockRejectedValue(new Error("blocked")) } });
    await expect(registerServiceWorker()).resolves.toBeUndefined();
    vi.stubGlobal("navigator", {});
    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });
});
