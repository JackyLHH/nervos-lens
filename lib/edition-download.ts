import { archiveFileUrl } from "./briefing-archive";

const mediaOrigin = "https://jackylhh.github.io/nervos-lens";

export async function editionDownload(asset: string, allowed: readonly string[], fetcher = fetch) {
  const file = /^Nervos-Today-(\d{4}-\d\d-\d\d)\.(jpg|pdf)$/.exec(asset);
  const path = "/editions/" + asset;
  if (!file || !allowed.includes(path)) return new Response(null, { status: 404 });
  const type = file[2] === "pdf" ? "application/pdf" : "image/jpeg";
  // Send neither cookies nor caller headers to GitHub. Keep the download same-origin.
  for (const url of [mediaOrigin + path, ...(file[2] === "pdf" ? [archiveFileUrl(file[1], "pdf")] : [])]) {
    try {
      const source = await fetcher(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000) });
      const received = source.headers.get("content-type")?.split(";")[0];
      // raw.githubusercontent.com serves the verified PDF as generic binary data.
      const archivePdf = file[2] === "pdf" && url.startsWith("https://raw.githubusercontent.com/")
        && received === "application/octet-stream";
      if (source.status !== 200 || !source.body || (received !== type && !archivePdf)) {
        await source.body?.cancel();
        continue;
      }
      return new Response(source.body, { headers: {
        "Content-Type": type,
        "Content-Disposition": 'inline; filename="' + asset + '"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=300",
        "Vercel-CDN-Cache-Control": "public, s-maxage=3600, stale-while-revalidate=300",
      } });
    } catch { /* Try the independent PDF archive on a network failure. */ }
  }
  return new Response("This download is temporarily unavailable.", { status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
}
