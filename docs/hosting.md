# Hosting

The site is static files on GitHub Pages. `.github/workflows/deploy.yml` builds
and publishes it on every push to `main`.

## Content policy

GitHub Pages cannot send headers, so each page carries its
Content-Security-Policy in a `<meta>` that `scripts/content-policy.mjs` prints
at build time. Scripts run from this site only, and the few inline ones are
allowed by hash, worked out from the finished page. The dev server has no
policy. The browser also refuses to turn a string into HTML, except the site's
own printed pages, which go through `src/lib/ownMarkup.ts`. A new outside host (an image, an API) has to be added in that file;
`npm run test:browser` fails when the policy stops something.

## Analytics

One counter, and it keeps nothing: [Cloudflare Web
Analytics](https://developers.cloudflare.com/web-analytics/). It is free,
cookieless, and sets no client-side state at all (no cookies, no
`localStorage`), and Cloudflare does not fingerprint visitors by IP or user
agent, so there is no consent banner to draw. The colophon says "no cookies"
and means it.

The beacon is a single deferred script with a per-site token in a
`data-cf-beacon` JSON attribute. The token is public by design (it ships in
the page source), so it lives in a repository **variable**, not a secret, and
`scripts/cf-beacon-plugin.mjs` prints the tag into `<head>` of
`dist/index.html` at build time. No token, no tag: local builds and forks
ship no counter.

- **Get the token** — Cloudflare dashboard → **Analytics & Logs → Web
  Analytics → Add a site**, hostname `alantai.me` (it is not proxied, so
  choose the manual JS snippet), then copy the `token` out of the snippet
  shown under **Manage site**.
- **Set it** — `gh variable set CF_BEACON_TOKEN --body "<token>"`, then push
  or re-run the *Deploy to GitHub Pages* workflow. `deploy.yml` hands the
  variable to `npm run build` as `CF_BEACON_TOKEN`.
- **Verify locally** — `CF_BEACON_TOKEN=test npm run build && grep -c
  cloudflareinsights dist/index.html` prints `1`; without the variable it
  prints `0`. The tag is
  `<script defer src="https://static.cloudflareinsights.com/beacon.min.js"
  data-cf-beacon='{"token":"<token>","spa":true}'></script>`.
- **Verify in production** — open the network panel on alantai.me and look
  for a request to `cloudflareinsights.com` (the script) and a `POST` to
  `/cdn-cgi/rum`; the dashboard shows page views within a few minutes.
- **Routes** — the site is a single-page book, so turns are History-API
  navigations, not page loads. The beacon watches the History and Navigation
  APIs and reports each route change as its own page view; `spa` is `true` by
  default in the beacon and is written out anyway so the page source says so.
  Checked against `beacon.min.js` itself: the attribute is parsed as JSON,
  `spa` is on unless it is explicitly `false`, and the script never touches
  `document.cookie` or `localStorage`.
