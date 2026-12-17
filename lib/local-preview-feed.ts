const publicOrigin = "https://nervos-lens.vercel.app";
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const publicFeedPaths = {
  x: "/api/grok-x/published",
  "nervos-talk": "/api/nervos-talk",
  reddit: "/api/reddit",
} as const;
const previewHeaders = { "Cache-Control": "no-store" };

async function readPublicFeed(url: URL, signal: AbortSignal) {
  try {
    const upstream = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    const contentType = upstream.headers.get("Content-Type");
    if (!upstream.body || !contentType || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
      await upstream.body?.cancel();
      throw new Error("Expected public feed JSON.");
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...previewHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  } catch {
    return Response.json({ error: "The public Nervos Lens feed is temporarily unavailable." }, {
      status: 502,
      headers: previewHeaders,
    });
  }
}

export function localPreviewFeed(request: Request | undefined, source: keyof typeof publicFeedPaths) {
  if (!request || process.env.VERCEL_ENV || process.env.NERVOS_LENS_LIVE_PREVIEW !== "1") return null;
  const local = new URL(request.url);
  if (!loopbackHosts.has(local.hostname)) return null;

  const params = local.searchParams;
  if (request.headers.has("x-vercel-cron-schedule") || params.get("refresh") === "1") {
    return Response.json({ error: "Local preview supports read-only feed requests." }, {
      status: 405,
      headers: previewHeaders,
    });
  }

  const upstream = new URL(publicFeedPaths[source], publicOrigin);
  if (source === "nervos-talk") {
    for (const key of ["scope", "participantTopic"]) {
      const value = params.get(key);
      if (value !== null) upstream.searchParams.set(key, value);
    }
  }
  // Only the fixed path and known public query parameters are sent, without incoming headers.
  return readPublicFeed(upstream, request.signal);
}
