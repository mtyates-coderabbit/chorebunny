// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PUT, DELETE } from "@/app/api/[...path]/route";
import { proxy } from "@/proxy";
import { fetchTasks, importReward } from "@/lib/api";

const authorization = `Basic ${Buffer.from("parent:test-password").toString("base64")}`;
const upstream = vi.fn();

function request(path = "/api/tasks", init: RequestInit = {}) {
  return new Request(`https://chores.example${path}`, {
    ...init,
    headers: { authorization, host: "chores.example", ...init.headers },
  });
}

beforeEach(() => {
  vi.stubEnv("APP_USERNAME", "parent");
  vi.stubEnv("APP_PASSWORD", "test-password");
  vi.stubEnv("API_KEY", "server-secret");
  vi.stubEnv("API_URL", "https://backend.example");
  vi.stubGlobal("fetch", upstream);
  upstream.mockResolvedValue(Response.json([]));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("authorized API proxy", () => {
  it.each(["", "Bearer token", "Basic invalid", `Basic ${Buffer.from("parent:wrong").toString("base64")}`])("rejects invalid login %s before forwarding", async (value) => {
    const response = await GET(request(undefined, { headers: { authorization: value } }));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Basic");
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["APP_USERNAME", "APP_PASSWORD", "API_KEY"])("fails closed without %s", async (name) => {
    vi.stubEnv(name, "");
    expect((await GET(request())).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards queries and only server credentials, with caching and redirects disabled", async () => {
    const response = await GET(request("/api/tasks?routine=morning", {
      headers: { "X-Api-Key": "attacker-key", cookie: "private-cookie" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    const [url, options] = upstream.mock.calls[0];
    expect(String(url)).toBe("https://backend.example/api/tasks?routine=morning");
    expect(options).toMatchObject({ cache: "no-store", redirect: "error" });
    expect(options.headers).toEqual({ "Content-Type": "application/json", "X-Api-Key": "server-secret" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-api-key")).toBeNull();
  });

  it.each([undefined, "null", "https://attacker.example"])("rejects writes with origin %s", async (origin) => {
    const headers: Record<string, string> = origin ? { origin } : {};
    expect((await POST(request(undefined, { method: "POST", headers, body: "{}" }))).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects cross-site reads", async () => {
    expect((await GET(request(undefined, { headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([["POST", POST], ["PUT", PUT], ["DELETE", DELETE]] as const)("forwards authorized %s and preserves response status", async (method, handler) => {
    upstream.mockResolvedValue(new Response(null, { status: 204 }));
    const response = await handler(request("/api/tasks/1", {
      method, body: "{}", headers: { origin: "https://chores.example" },
    }));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(upstream.mock.calls[0][1]).toMatchObject({ method, body: "{}" });
  });

  it("preserves backend validation errors", async () => {
    upstream.mockResolvedValue(Response.json({ detail: "invalid" }, { status: 422 }));
    const response = await GET(request());
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ detail: "invalid" });
  });

  it("forwards an authorized reorder request", async () => {
    upstream.mockResolvedValue(new Response(null, { status: 204 }));
    const response = await POST(request("/api/tasks/1/reorder", {
      method: "POST", body: '{"direction":-1}', headers: { origin: "https://chores.example" },
    }));
    expect(response.status).toBe(204);
    expect(String(upstream.mock.calls[0][0])).toBe("https://backend.example/api/tasks/1/reorder");
    expect(upstream.mock.calls[0][1]).toMatchObject({ method: "POST", body: '{"direction":-1}' });
  });

  it("forwards the reward import payload and preserves the backend's 422 detail", async () => {
    const payload = { url: "https://www.amazon.com/dp/B000TEST" };
    const error = { detail: "Couldn't find a product name and price on that page." };
    upstream.mockResolvedValue(Response.json(error, { status: 422 }));

    const response = await POST(request("/api/rewards/import", {
      method: "POST", body: JSON.stringify(payload), headers: { origin: "https://chores.example" },
    }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(error);
    expect(upstream).toHaveBeenCalledWith(new URL("https://backend.example/api/rewards/import"), expect.objectContaining({
      method: "POST",
      body: JSON.stringify(payload),
    }));
  });

  it("does not allow extra segments on the reward import route", async () => {
    const response = await POST(request("/api/rewards/import/extra", {
      method: "POST", body: "{}", headers: { origin: "https://chores.example" },
    }));

    expect(response.status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("returns a generic upstream failure", async () => {
    upstream.mockRejectedValue(new Error("sensitive details"));
    const response = await GET(request());
    expect(response.status).toBe(502);
    expect(await response.text()).toBe("API unavailable");
  });

  it.each(["/api/unknown", "/api/tasks%2f..%2fadmin", "/api/tasks/1/extra", "/api/tasks/reorder", "/api/tasks/1/reorder/extra", "/api/rewards/1/extra", "/api/goals/abc", "/api/redemptions/1", "/api/redemptions/abc/approve", "/api/redemptions/1/approved", "/api/redemptions/1/deny/extra"])("rejects paths outside the API allowlist: %s", async (path) => {
    expect((await GET(request(path))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/api/rewards", "/api/rewards/1", "/api/redemptions", "/api/redemptions/1/approve", "/api/redemptions/1/deny", "/api/goals", "/api/goals/1", "/api/goals/1/complete"])("allows reward, redemption, and goal routes: %s", async (path) => {
    const response = await GET(request(path));
    expect(response.status).toBe(200);
    expect(upstream).toHaveBeenCalled();
  });

  it("forwards child payout reads and writes", async () => {
    expect((await GET(request("/api/children/1/payouts?limit=1"))).status).toBe(200);
    const response = await POST(request("/api/children/1/payouts", {
      method: "POST", headers: { origin: "https://chores.example" }, body: '{"carrots":30,"note":null}',
    }));
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe("https://backend.example/api/children/1/payouts?limit=1");
    expect(upstream.mock.calls[1][1]).toMatchObject({ method: "POST", body: '{"carrots":30,"note":null}' });
  });

  it.each(["/api/children/abc/payouts", "/api/children/1/payouts/2", "/api/children/payouts"])("rejects malformed payout paths: %s", async (path) => {
    expect((await GET(request(path))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards child carrot adjustment reads and writes", async () => {
    expect((await GET(request("/api/children/1/adjustments?limit=5"))).status).toBe(200);
    const response = await POST(request("/api/children/1/adjustments", {
      method: "POST", headers: { origin: "https://chores.example" }, body: '{"amount":-3,"reason":"x"}',
    }));
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe("https://backend.example/api/children/1/adjustments?limit=5");
    expect(upstream.mock.calls[1][1]).toMatchObject({ method: "POST", body: '{"amount":-3,"reason":"x"}' });
  });

  it.each(["/api/children/abc/adjustments", "/api/children/1/adjustments/2", "/api/children/adjustments"])("rejects malformed adjustment paths: %s", async (path) => {
    expect((await GET(request(path))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/api/completions/pending", "/api/completions/1/approve", "/api/completions/1/reject"])("forwards completion approval routes: %s", async (path) => {
    const response = await POST(request(path, { method: "POST", headers: { origin: "https://chores.example" }, body: "{}" }));
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe(`https://backend.example${path}`);
  });

  it.each(["/api/completions/1", "/api/completions/abc/approve", "/api/completions/1/approved", "/api/completions/pending/1", "/api/completions/1/reject/extra"])("rejects malformed completion paths: %s", async (path) => {
    expect((await GET(request(path))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/api/bonus-chores", "/api/bonus-chores/1", "/api/bonus-chores/1/toggle"])("forwards bonus chore routes: %s", async (path) => {
    expect((await GET(request(`${path}?date=2026-11-07`))).status).toBe(200);
    const response = await POST(request(path, { method: "POST", headers: { origin: "https://chores.example" }, body: "{}" }));
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[1][0])).toBe(`https://backend.example${path}`);
  });

  it.each(["/api/bonus-chores/abc", "/api/bonus-chores/1/extra", "/api/bonus-chores/toggle", "/api/bonus-chores/1/toggle/extra"])("rejects malformed bonus chore paths: %s", async (path) => {
    expect((await GET(request(path))).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/api/redemptions", "/api/redemptions/1/approve", "/api/redemptions/1/deny"])("forwards redemption writes: %s", async (path) => {
    const response = await POST(request(path, { method: "POST", headers: { origin: "https://chores.example" }, body: "{}" }));
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe(`https://backend.example${path}`);
  });
});

it("challenges page navigation and permits the configured login", () => {
  expect(proxy(new NextRequest("https://chores.example/morning")).status).toBe(401);
  expect(proxy(new NextRequest("https://chores.example/morning", { headers: { authorization } })).status).toBe(200);
});

it("browser API calls use the same origin without a shared key", async () => {
  await fetchTasks("morning");
  expect(upstream).toHaveBeenCalledWith("/api/tasks?routine=morning&active_only=true", {
    headers: { "Content-Type": "application/json" },
  });
});

it("requests a reward import from the same origin and returns its suggestions", async () => {
  const url = "https://www.amazon.com/dp/B000TEST?ref=sample";
  const suggestions = { name: "Build Kit", price: 19.99, suggested_carrot_cost: 300, image_url: null };
  upstream.mockResolvedValue(Response.json(suggestions));

  await expect(importReward(url)).resolves.toEqual(suggestions);
  expect(upstream).toHaveBeenCalledWith("/api/rewards/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
});
