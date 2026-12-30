// Keep the portfolio static. Only /bear-peak and its descendants invoke this
// Worker (see _routes.json). The published game remains the release source.
const mount = "/bear-peak";
const origin = "https://bear-peak-summit.zhang-ziling.chatgpt.site";
const publicURL = "https://ziling.ai" + mount;
const shortcuts = new Set([
  "/unreal", "/windows", "/mac", "/macos", "/hike", "/hike/", "/hike.html",
  "/mark.svg", "/credits.txt"
]);

// Never forward portfolio credentials, cookies or the visitor's Host header.
function copyHeaders(source, names) {
  const headers = new Headers();
  for (const name of names) {
    if (source.has(name)) headers.set(name, source.get(name));
  }
  return headers;
}

function unavailable() {
  return new Response("Bear Peak is temporarily unavailable.", {
    status: 502, headers: { "Cache-Control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== mount && !url.pathname.startsWith(mount + "/")) {
      return env.ASSETS.fetch(request);
    }
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }

    // Only public game routes, including the old hike and download shortcuts.
    // Do not expose any staging or upload endpoints on the game host.
    const path = url.pathname.slice(mount.length) || "/";
    const landing = path === "/" || path === "/index.html";
    // The book uses the live game's own module, without starting Unreal.
    if (path === "/moon-cat" || path === "/moon-cat/" ||
        (landing && ["mooncat", "moon-cat"].includes(url.searchParams.get("start")))) {
      return env.ASSETS.fetch(new Request(new URL(mount + "/moon-cat", url), { method }));
    }
    if (!landing && !shortcuts.has(path) && !/^\/(unreal|assets|video|downloads)\//.test(path)) {
      return new Response(null, { status: 404 });
    }

    const target = new URL(origin);
    target.pathname = path;
    target.search = url.search;
    // The landing HTML changes size. Request the whole document, without
    // validators for the original representation. Stream everything else.
    const forward = landing ? new Headers() : copyHeaders(request.headers, [
      "Range", "If-Range", "If-None-Match", "If-Modified-Since"
    ]);
    let upstream;
    try {
      upstream = await fetch(target, { method, headers: forward, redirect: "manual" });
    } catch {
      return unavailable();
    }
    const { status } = upstream;
    const headers = copyHeaders(upstream.headers, [
      "Content-Type", "Content-Length", "Content-Encoding", "Content-Range",
      "Accept-Ranges", "Content-Disposition", "ETag", "Last-Modified",
      "Cache-Control", "Vary", "Retry-After"
    ]);
    headers.set("X-Content-Type-Options", "nosniff");

    // The portfolio's zone sets a four-hour browser TTL on cacheable file
    // extensions. A new release can reuse the names of scripts and installers.
    if (headers.get("Cache-Control")?.includes("no-cache")) {
      headers.set("Cloudflare-CDN-Cache-Control", "no-store");
      headers.set("Cache-Control", path.startsWith("/downloads/")
        ? "private, no-store, no-transform" : "private, no-cache, must-revalidate");
    }

    if (upstream.headers.has("Location")) {
      const next = new URL(upstream.headers.get("Location"), target);
      if (next.origin !== origin) {
        await upstream.body?.cancel();
        return unavailable();
      }
      headers.set("Location", mount + next.pathname + next.search + next.hash);
    }

    if (landing && status === 200 && headers.get("Content-Type")?.startsWith("text/html")) {
      // A base preserves the exact slashless URL and the launcher's relative
      // link selectors. The two native downloads have root-absolute hrefs.
      const html = method === "HEAD" ? null : (await upstream.text())
        .replace(/<head>/i, '<head>\n<base href="' + mount + '/">')
        .replaceAll('href="/downloads/', 'href="' + mount + '/downloads/')
        .replaceAll(origin, publicURL);
      for (const name of ["Content-Length", "Content-Encoding", "Accept-Ranges", "ETag", "Last-Modified"]) {
        headers.delete(name);
      }
      return new Response(html, { status, headers });
    }

    // Enable threaded WebAssembly on the first navigation. Keep the game
    // service worker scoped to /bear-peak/unreal/ by its script location.
    if (path === "/unreal/" || path === "/unreal/index.html") {
      headers.set("Cross-Origin-Opener-Policy", "same-origin");
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    }
    if (path.startsWith("/unreal/") && path.endsWith(".js")) {
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    }
    return new Response(upstream.body, { status, headers });
  }
};
