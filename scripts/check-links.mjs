/* Follows every link that leaves the site and reports the dead ones.
   .github/workflows/links.yml runs it each week; by hand:

     node scripts/check-links.mjs [https://alantai.me]

   The library is left out: its links come from live feeds, and there are
   hundreds. It needs nothing installed. */

const site = (process.argv[2] || "https://alantai.me").replace(/\/$/, "");
/* LinkedIn, X and others turn every script away. That says nothing about the
   page, so it is listed and not counted. */
const TURNED_AWAY = new Set([401, 403, 405, 429, 999]);
const LIBRARY = /<section id="spread-library"[\s\S]*?<\/section>/;

const page = async (path) => {
  const response = await fetch(site + path, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${site}${path} answers ${response.status}`);
  return response.text();
};

/** Each outside address, and a page it is on. */
async function outsideLinks() {
  const sitemap = await page("/sitemap.xml");
  const inner = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map(([, address]) => new URL(address).pathname)
    // The reader holds every page of the issue; these have one of their own.
    .filter((path) => path.split("/").length > 2);
  const links = new Map();
  for (const path of ["/reader", ...inner]) {
    const html = (await page(path)).replace(LIBRARY, "");
    for (const [, href] of html.matchAll(/<a\b[^>]*\shref="(https?:[^"]+)"/g)) {
      const address = href.replaceAll("&amp;", "&");
      if (new URL(address).origin !== new URL(site).origin && !links.has(address)) {
        links.set(address, path);
      }
    }
  }
  return links;
}

/** "" for a link that works, else what is wrong with it. */
async function follow(address) {
  let wrong = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (attempt > 1) await new Promise((done) => setTimeout(done, 5_000));
    try {
      const response = await fetch(address, {
        headers: { accept: "text/html,*/*", "user-agent": "Mozilla/5.0 (compatible; link-check)" },
        signal: AbortSignal.timeout(20_000),
      });
      await response.body?.cancel();
      if (response.ok || TURNED_AWAY.has(response.status)) return response.ok ? "" : `? ${response.status}`;
      wrong = String(response.status);
    } catch (error) {
      wrong = String(error.cause?.code ?? error.name);
    }
  }
  return wrong;
}

const links = [...(await outsideLinks())];
if (links.length === 0) throw new Error(`no outside links found on ${site}`);
const results = await Promise.all(
  links.map(async ([address, path]) => ({ address, path, wrong: await follow(address) })),
);
const unclear = results.filter(({ wrong }) => wrong.startsWith("?"));
const dead = results.filter(({ wrong }) => wrong && !wrong.startsWith("?"));
console.log(`${results.length} links followed`);
for (const { address, wrong } of unclear) console.log(`could not tell (${wrong.slice(2)}): ${address}`);
for (const { address, path, wrong } of dead) {
  console.log(`::error::Dead link (${wrong}) on ${path}: ${address}`);
}
process.exitCode = dead.length ? 1 : 0;
