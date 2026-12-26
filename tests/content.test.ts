import { access } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod/mini";
import { about, contact, dispatches, projects, resume, siteMeta } from "@/lib/content";
import {
  AboutSchema,
  ContactSchema,
  DispatchSchema,
  ProjectSchema,
  ResumeSchema,
  SiteMetaSchema,
} from "@/lib/content-types";

describe("content integrity", () => {
  it("all content passes its schema", () => {
    SiteMetaSchema.parse(siteMeta);
    AboutSchema.parse(about);
    z.parse(z.array(ProjectSchema).check(z.minLength(1)), projects);
    ResumeSchema.parse(resume);
    ContactSchema.parse(contact);
    z.parse(z.array(DispatchSchema).check(z.minLength(2)), dispatches);
  });

  it("every resume entry carries a margin note (the hover-aside requirement)", () => {
    for (const entry of resume.entries) {
      expect(entry.marginalia.text.length).toBeGreaterThan(10);
      expect(entry.marginalia.ariaLabel.length).toBeGreaterThan(5);
    }
  });

  it("all referenced images exist on disk", async () => {
    const publicDir = join(process.cwd(), "public");
    const sources = [
      ...about.photos.map((p) => p.src),
      ...projects.flatMap((p) => (p.image ? [p.image.src] : [])),
    ];
    expect(sources.length).toBeGreaterThan(0);
    await Promise.all(sources.map((src) => access(publicDir + src)));
  });

  it("email link is present and first among contacts", () => {
    expect(contact.links[0]?.kind).toBe("email");
    expect(contact.links[0]?.href).toMatch(/^mailto:/);
  });

  it("project files stay uniquely addressable with two explicit features", () => {
    const ids = projects.map((project) => project.id);
    const featureOrders = projects.flatMap((project) =>
      project.featureOrder === undefined ? [] : [project.featureOrder],
    );

    expect(new Set(ids).size).toBe(ids.length);
    expect([...featureOrders].sort()).toEqual([1, 2]);
    expect(new Set(featureOrders).size).toBe(featureOrders.length);
  });

  it("every project image carries its own useful description", () => {
    for (const project of projects) {
      if (!project.image) continue;
      expect(project.image.alt.length).toBeGreaterThan(20);
    }
  });

  it("gives every role and note an address of its own", () => {
    for (const ids of [resume.entries.map((e) => e.id), dispatches.map((d) => d.id)]) {
      expect(ids).toEqual([...new Set(ids)]);
      // They end up in web addresses.
      for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it("links out over https, once to each place", () => {
    const links = [...projects.flatMap((project) => project.links ?? []), ...contact.links]
      .map(({ href }) => href)
      .filter((href) => !href.startsWith("mailto:"));
    for (const href of links) expect(new URL(href).protocol).toBe("https:");
    expect(links).toEqual([...new Set(links)]);
    for (const link of contact.links) {
      expect(link.external, link.label).toBe(link.href.startsWith("https:"));
    }
  });

  it("dates a role from a month to a later one, or to the present", () => {
    // A term counts from the month it starts in.
    const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
    const TERMS: Record<string, string> = { Winter: "Jan", Spring: "Apr", Summer: "Jun", Fall: "Sep" };
    const count = (date: string) => {
      const [, name = "", year] = /^([A-Z][a-z]+) (20\d\d)$/.exec(date) ?? [];
      const month = MONTHS.indexOf(TERMS[name] ?? name);
      return month < 0 ? NaN : Number(year) * 12 + month;
    };
    for (const { id, dates } of resume.entries) {
      const [from = "", to = "", ...rest] = dates.split(" to ");
      expect(rest, id).toEqual([]);
      expect(count(from), id).toBeGreaterThan(0);
      if (to !== "Present") expect(count(to), id).toBeGreaterThanOrEqual(count(from));
    }
  });

  it("prints the notes newest first, none from the future", () => {
    const published = dispatches.map((d) => d.published);
    expect(published).toEqual([...published].sort().reverse());
    // A day's grace: it can be tomorrow already where the note was written.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const day of published) expect(day <= tomorrow, day).toBe(true);
  });
});
