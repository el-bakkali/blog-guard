// blog-guard — path allowlist security layer for Cloudflare Workers
// Redirects unknown paths to homepage, preventing origin probing.
// Allowlist is stored in KV for hot-reload without redeployment.

const KV_KEY = "allowlist";
const HOMEPAGE_FALLBACK = "https://yourdomain.com/";

// Default allowlist — used if KV is empty or unreadable.
// Update the KV value to change without redeploying.
const DEFAULT_ALLOWLIST = {
  paths: ["/posts/", "/about/", "/search/", "/tags/", "/categories/", "/images/", "/assets/"],
  extensions: [".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".xml", ".json", ".html", ".txt"],
  exact: ["/", "/sitemap.xml", "/index.xml", "/index.json", "/robots.txt", "/favicon.ico", "/favicon-16x16.png", "/favicon-32x32.png", "/apple-touch-icon.png", "/safari-pinned-tab.svg"]
};

// In-memory cache — survives across requests within the same worker instance.
// Refreshed on cold start (~30s of inactivity).
let cachedAllowlist = null;

async function getAllowlist(env) {
  if (cachedAllowlist) return cachedAllowlist;

  try {
    const raw = await env.ALLOWLIST.get(KV_KEY);
    if (raw) {
      cachedAllowlist = JSON.parse(raw);
      return cachedAllowlist;
    }
  } catch {
    // KV read failed — fall through to default
  }

  cachedAllowlist = DEFAULT_ALLOWLIST;
  return cachedAllowlist;
}

function isAllowedPath(pathname, allowlist) {
  // Normalise: lowercase for extension matching only
  const lower = pathname.toLowerCase();

  // 1. Exact match (case-sensitive — Hugo generates lowercase paths)
  if (allowlist.exact.includes(pathname)) return true;

  // 2. Prefix match — path starts with an allowed directory
  for (const prefix of allowlist.paths) {
    if (pathname.startsWith(prefix)) return true;
  }

  // 3. Extension match — file has an allowed extension
  const dotIndex = pathname.lastIndexOf(".");
  if (dotIndex > 0) {
    const ext = lower.slice(dotIndex);
    if (allowlist.extensions.includes(ext)) return true;
  }

  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const homepage = `https://${env.BLOG_DOMAIN || url.hostname}/`;

    // Let Cloudflare-internal paths pass through (challenge scripts, etc.)
    if (url.pathname.startsWith("/cdn-cgi/")) {
      return fetch(request);
    }

    const allowlist = await getAllowlist(env);

    if (isAllowedPath(url.pathname, allowlist)) {
      // Valid path — pass through to origin transparently
      return fetch(request);
    }

    // Unknown path — redirect to homepage
    return Response.redirect(homepage, 302);
  }
};
