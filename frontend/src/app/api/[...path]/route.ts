import { requireLogin } from "@/lib/server-auth";

export const runtime = "nodejs";

const UNLOCK_COOKIE = "cb_parent_unlock";

/** Build a Set-Cookie value scoped to the API proxy; maxAge 0 clears it. */
function unlockCookie(request: Request, value: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${UNLOCK_COOKIE}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

/** Move an issued unlock token from the backend's JSON body into an HttpOnly cookie so page scripts never see it. */
async function storeUnlockToken(request: Request, upstream: Response): Promise<Response> {
  const { token, unlocked_until } = (await upstream.json()) as { token: string; unlocked_until: string };
  const maxAge = Math.max(0, Math.floor((Date.parse(unlocked_until) - Date.now()) / 1000));
  return Response.json({ unlocked_until }, {
    status: upstream.status,
    headers: { "Cache-Control": "no-store", "Set-Cookie": unlockCookie(request, token, maxAge) },
  });
}

/** Forward allowlisted API requests with server credentials and any parent-unlock cookie (as X-Parent-Unlock) after login and origin checks; preserve upstream status/body, return 401/403/404/503 for rejected requests, and convert forwarding failures to 502. */
async function forward(request: Request): Promise<Response> {
  const denied = requireLogin(request);
  if (denied) return denied;

  const url = new URL(request.url);
  if (!/^\/api\/(tasks(?:\/\d+(?:\/reorder|\/assignments)?)?|completions(?:\/toggle)?|summary(?:\/range)?|streaks|children(?:\/\d+(?:\/balance)?)?|settings|rewards(?:\/(?:\d+|import))?|redemptions(?:\/\d+(?:\/approve|\/deny))?|goals(?:\/\d+(?:\/complete)?)?|parent-lock(?:\/(?:unlock|lock|pin))?)$/.test(url.pathname)) {
    return new Response("Not found", { status: 404 });
  }

  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response("Forbidden", { status: 403 });
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    const origin = request.headers.get("origin");
    try {
      if (!origin || new URL(origin).host !== request.headers.get("host")) {
        return new Response("Forbidden", { status: 403 });
      }
    } catch {
      return new Response("Forbidden", { status: 403 });
    }
  }

  const apiKey = process.env.API_KEY;
  if (!apiKey) return new Response("API is not configured", { status: 503 });

  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Api-Key": apiKey };
  const unlockToken = new RegExp(`(?:^|;\\s*)${UNLOCK_COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
  if (unlockToken) headers["X-Parent-Unlock"] = unlockToken;

  try {
    const upstream = await fetch(new URL(url.pathname + url.search, process.env.API_URL ?? "http://localhost:8000"), {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.text(),
      cache: "no-store",
      redirect: "error",
    });
    const issuesToken = (url.pathname === "/api/parent-lock/unlock" && request.method === "POST")
      || (url.pathname === "/api/parent-lock/pin" && request.method === "PUT");
    if (issuesToken && upstream.ok) return await storeUnlockToken(request, upstream);
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
    });
    const revokesToken = url.pathname === "/api/parent-lock/lock"
      || (url.pathname === "/api/parent-lock/pin" && request.method === "DELETE" && upstream.ok);
    if (revokesToken) responseHeaders.set("Set-Cookie", unlockCookie(request, "", 0));
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return new Response("API unavailable", { status: 502 });
  }
}

export { forward as GET, forward as POST, forward as PUT, forward as DELETE, forward as HEAD };
