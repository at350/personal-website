import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { Markup } from "@/lib/ownMarkup";

const load = async () =>
  (await import(/* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/content-policy.mjs")).href)) as {
    policyFor: (html: string, pictureHosts?: readonly string[]) => string;
    withPolicy: (html: string) => string;
  };

const hash = (code: string) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`;
const directive = (policy: string, name: string) =>
  policy.split("; ").find((part) => part.startsWith(`${name} `));

const page = (scripts: string) =>
  `<!doctype html><html><head><meta charset="UTF-8" /><title>x</title></head><body>${scripts}</body></html>`;

describe("the content policy", () => {
  it("names every inline script that runs, and no script that is only data", async () => {
    const { policyFor } = await load();
    const policy = policyFor(
      page(
        `<script>boot()</script><script type="application/ld+json">{"a":1}</script>` +
          `<script type="text/plain" id="first-page"><p>hi</p></script>` +
          `<script type="module" src="/assets/index.js"></script><script>clock()</script\n x>`,
      ),
    );
    expect(directive(policy, "script-src")).toBe(
      `script-src 'self' ${hash("boot()")} ${hash("clock()")}`,
    );
  });

  it("never lets an unnamed inline script or eval run", async () => {
    const { policyFor } = await load();
    const scripts = directive(policyFor(page("<script>boot()</script>")), "script-src");
    expect(scripts).not.toContain("unsafe");
  });

  it("lets in the sites the library shows pictures from, and no other", async () => {
    const { policyFor } = await load();
    expect(directive(policyFor(page("")), "img-src")).toBe("img-src 'self' data: blob:");
    const policy = policyFor(page(""), ["https://i.ytimg.com"]);
    expect(directive(policy, "img-src")).toContain("https://i.ytimg.com");
    // The book fetches them too, to draw them into its pages.
    expect(directive(policy, "connect-src")).toContain("https://i.ytimg.com");
    expect(directive(policy, "script-src")).not.toContain("ytimg");
  });

  it("lets Cloudflare's counter in only when the build has one", async () => {
    const { policyFor } = await load();
    expect(policyFor(page(""))).not.toContain("cloudflareinsights");
    const counted = policyFor(
      page(`<script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script>`),
    );
    expect(directive(counted, "script-src")).toContain(
      "https://static.cloudflareinsights.com/beacon.min.js",
    );
    expect(directive(counted, "connect-src")).toContain("https://cloudflareinsights.com");
  });

  it("takes no string as HTML but what the site's own rules let in", async () => {
    const { policyFor } = await load();
    const policy = policyFor(page(""));
    expect(directive(policy, "require-trusted-types-for")).toBe("require-trusted-types-for 'script'");
    const names: Record<Markup, true> = { "first-page": true, "printed-copy": true };
    expect(directive(policy, "trusted-types")).toBe(`trusted-types ${Object.keys(names).join(" ")}`);
  });

  it("stands ahead of every script, and stops the press if it cannot", async () => {
    const { withPolicy } = await load();
    const html = withPolicy(page("<script>boot()</script>"));
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<title>"));
    expect(() => withPolicy("<html></html>")).toThrow(/charset/u);
  });
});
