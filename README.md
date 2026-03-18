# Blog Guard

A Cloudflare Worker that acts as a path allowlist security layer for static sites. Redirects any request to an unknown path back to the homepage — preventing origin probing while creating a bot trap through the rate limiter.

Built for Hugo sites using the [PaperMod](https://github.com/adityatelange/hugo-PaperMod/) theme, but works with any static site by customising the allowlist.

## How It Works

```
Request → CF WAF Rules → Bot Fight Mode → blog-guard → Origin
                                               ↓
                                         Path allowed?
                                         YES → pass to origin
                                         NO  → 302 redirect to /
```

Valid paths are defined in a KV allowlist. Everything else — `/wp-admin/`, `/.env`, `/random.php` — gets silently redirected to the homepage. Scanners following redirects burn through the rate limit without learning anything about the site structure.

### Why not just return 404?

A 404 tells an attacker "this path doesn't exist — try another." A redirect to the homepage tells them nothing. They can't distinguish between an intentional URL restructure and a security measure. And every redirect costs them 2 requests against the rate limit (the probe + the redirect).

## The Allowlist

Stored in Cloudflare KV under key `allowlist` as JSON:

```json
{
  "paths": ["/posts/", "/about/", "/search/", "/tags/", "/categories/", "/images/", "/assets/"],
  "extensions": [".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".xml", ".json", ".html", ".txt"],
  "exact": ["/", "/sitemap.xml", "/index.xml", "/index.json", "/robots.txt", "/favicon.ico", "/favicon-16x16.png", "/favicon-32x32.png", "/apple-touch-icon.png", "/safari-pinned-tab.svg"]
}
```

Three match types:
- **Exact** — path must match exactly (e.g., `/sitemap.xml`)
- **Prefix** — path starts with a listed directory (e.g., `/posts/my-article/`)
- **Extension** — file has an allowed extension (e.g., `/stylesheet.abc123.css`)

Update the KV value to add new paths — **no redeployment needed**. The worker caches the allowlist in memory and refreshes on cold start (~30s of inactivity).

## Setup

```bash
# Clone
git clone https://github.com/el-bakkali/blog-guard.git
cd blog-guard

# Create KV namespace
npx wrangler kv namespace create ALLOWLIST

# Update wrangler.toml with your KV namespace ID and domain

# Seed the allowlist
npx wrangler kv key put --binding=ALLOWLIST "allowlist" '{"paths":["/posts/","/about/","/search/","/tags/","/categories/","/images/","/assets/"],"extensions":[".css",".js",".png",".jpg",".jpeg",".gif",".webp",".svg",".ico",".xml",".json",".html",".txt"],"exact":["/","/sitemap.xml","/index.xml","/index.json","/robots.txt","/favicon.ico","/favicon-16x16.png","/favicon-32x32.png","/apple-touch-icon.png","/safari-pinned-tab.svg"]}'

# Deploy
npx wrangler deploy
```

### Route Configuration

In Cloudflare dashboard → Workers Routes:

| Pattern | Worker |
|---------|--------|
| `yourdomain.com/*` | blog-guard |
| `yourdomain.com/robots.txt` | *(none)* |

The `/robots.txt` exclusion lets Cloudflare's managed robots.txt pass through.

## Customise the Allowlist

The default allowlist is built for a Hugo + PaperMod blog. Adapt it to your site:

- **Add a new section**: add `"/projects/"` to `paths`
- **Add a file type**: add `".woff2"` to `extensions`
- **Add a specific file**: add `"/manifest.json"` to `exact`

Edit the KV value in the Cloudflare dashboard (Workers & Pages → KV → blog-guard-allowlist → `allowlist` key) or via CLI:

```bash
npx wrangler kv key put --binding=ALLOWLIST "allowlist" '{ ... your updated JSON ... }'
```

## What It Costs

Nothing. Runs entirely within Cloudflare's free tier.

| Resource | Free Limit | Usage |
|----------|:----------:|:-----:|
| Worker requests | 100,000/day | all traffic |
| KV reads | 100,000/day | ~1/cold start |
| KV writes | 1,000/day | 0 |
| CPU time | 10ms/request | <1ms/request |

## Security Architecture

This worker is designed as the **last layer** in a defence-in-depth stack:

1. **WAF Custom Rules** — block known bad UAs, attack paths, suspicious clients
2. **Bot Fight Mode** — TLS fingerprinting catches Chrome-spoofing bots
3. **Rate Limiting** — prevents request flooding (e.g., 30 req/10s)
4. **blog-guard** — catches anything that slips through all other layers

The worker never blocks — it redirects. This means:
- No false-positive 403s for legitimate visitors
- Scanners waste time following redirects
- Rate limiter catches scanners in redirect loops
- Origin server never sees probing traffic

## License

MIT
