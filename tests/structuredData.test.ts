// @vitest-environment node
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render, staticRoutes } from "@/prerender/entry";
import { about, contact, resume, siteMeta } from "@/lib/content";
import { SITE_URL } from "@/lib/route-meta";
import { identityGraph, jsonLd } from "@/lib/structured-data";

interface Node {
  "@type": string;
  "@id": string;
  [key: string]: unknown;
}

const graphIn = (head: string): Node[][] =>
  [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu)].map(
    (match) => (JSON.parse(match[1]!) as { "@graph": Node[] })["@graph"],
  );

const nodeOf = (type: string) => {
  const node = identityGraph()["@graph"].find((n) => n["@type"] === type);
  if (!node) throw new Error(`no ${type} in the identity graph`);
  return node as Node;
};

describe("the identity graph", () => {
  it("rides in every static route's head exactly once", () => {
    for (const route of staticRoutes()) {
      const graphs = graphIn(render(route).head);
      expect(graphs, route).toHaveLength(1);
      expect(graphs[0]).toEqual(identityGraph()["@graph"]);
    }
  });

  it("names the person the way the issue does", () => {
    const person = nodeOf("Person");
    expect(person.name).toBe(siteMeta.name);
    expect(person.url).toBe(`${SITE_URL}/`);
    expect(person.description).toBe(siteMeta.description);
    expect(person.affiliation).toEqual({
      "@type": "CollegeOrUniversity",
      name: resume.education[0]!.institution,
    });

    /* The portrait is the official headshot, and the file really ships. */
    const portrait = about.photos[0]!;
    expect(person.image).toBe(`${SITE_URL}${portrait.src}`);
    expect(existsSync(join(process.cwd(), "public", portrait.src))).toBe(true);
  });

  it("links every outbound profile from the contact ledger, and never the mail link", () => {
    const sameAs = nodeOf("Person").sameAs as string[];
    expect(sameAs).toEqual(contact.links.filter((l) => l.external).map((l) => l.href));
    expect(sameAs.length).toBeGreaterThan(0);
    for (const href of sameAs) expect(href).toMatch(/^https:\/\//u);
  });

  it("names the website after its author for search results", () => {
    const site = nodeOf("WebSite");
    expect(site.name).toBe(siteMeta.name);
    expect(site.url).toBe(`${SITE_URL}/`);
    expect(site.author).toEqual({ "@id": nodeOf("Person")["@id"] });
  });
});

describe("jsonLd", () => {
  it("cannot be closed early by a string inside the graph", () => {
    const hostile = { text: "</script><script>alert(1)</script><!-- & \u2028\u2029" };
    const printed = jsonLd(hostile);
    expect(printed).not.toMatch(/[<>&\u2028\u2029]/u);
    expect(JSON.parse(printed)).toEqual(hostile);
  });
});
