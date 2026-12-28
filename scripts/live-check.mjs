/* Asks the published site the questions a build cannot answer: is every page
   there, with and without a slash on the end, and does each file it needs
   arrive? deploy.yml runs it after each deploy; by hand:

     node scripts/live-check.mjs [https://alantai.me]

   It needs nothing installed. GitHub's edge can take a moment to let go of the
   last deploy, so a failure is asked again before it counts. */

const site = (process.argv[2] || "https://alantai.me").replace(/\/$/, "");
const ATTEMPTS = 6;
const WAIT = 15_000;
/* A query of its own steps past copies the edge still holds. */
const fresh = `live-check=${Date.now()}`;

const get = (path) =>
  fetch(`${site}${path}${path.includes("?") ? "&" : "?"}${fresh}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });

/** What is wrong with the published site, one line each. */
async function problems() {
  const found = [];
  const expect = async (path, status) => {
    const response = await get(path);
    if (response.status !== status) found.push(`${path} answers ${response.status}, not ${status}`);
    return response.text();
  };

  const sitemap = await expect("/sitemap.xml", 200);
  const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, address]) => new URL(address).pathname,
  );
  if (routes.length === 0) found.push("/sitemap.xml lists no pages");

  const files = new Set(["/rss.xml", "/robots.txt"]);
  const pages = [...routes, "/reader"];
  await Promise.all(
    pages.map(async (route) => {
      const html = await expect(route, 200);
      if (!html.includes('id="root"')) found.push(`${route} is not a page of the site`);
      for (const [, file] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) files.add(file);
      const card = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
      if (card) files.add(new URL(card).pathname);
      else found.push(`${route} names no picture to share`);
    }),
  );
  await Promise.all([
    ...pages.filter((route) => route !== "/").map((route) => expect(`${route}/`, 200)),
    ...[...files].map((file) => expect(file, 200)),
    expect("/no-such-page", 404),
  ]);
  if (![...files].some((file) => file.endsWith(".js"))) found.push("no page asks for the app");
  console.log(`${pages.length} pages and ${files.size} files asked for`);
  return found;
}

let found = [];
for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
  found = await problems().catch((error) => [error.message]);
  if (found.length === 0) break;
  console.log(`attempt ${attempt} of ${ATTEMPTS}:\n  ${found.join("\n  ")}`);
  if (attempt < ATTEMPTS) await new Promise((done) => setTimeout(done, WAIT));
}
console.log(found.length ? `${site} has ${found.length} problems` : `${site} is up`);
process.exitCode = found.length ? 1 : 0;
