import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { projects } from "@/lib/content";
import { metaForPath } from "@/lib/route-meta";
import { CaseStudyPage } from "@/routes/CaseStudyPage";
import { ProjectsOpener } from "@/spreads/ProjectsOpener";
import { ProjectWell } from "@/spreads/ProjectWell";

afterEach(cleanup);

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/projects/:id" element={<CaseStudyPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe("case studies", () => {
  it.each(caseStudies.map((study) => [study.id, study] as const))(
    "%s prints its whole story under its project's name",
    (id, study) => {
      const project = projects.find((entry) => entry.id === id)!;
      open(caseStudyPath(id));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(project.name);
      for (const { text } of study.passages) expect(screen.getByText(text)).toBeTruthy();
      for (const { href } of [...(project.links ?? []), ...(study.links ?? [])]) {
        expect(document.querySelectorAll(`a[href="${href}"]`), href).toHaveLength(1);
      }
      expect(metaForPath(caseStudyPath(id)).title).toContain(project.name);
    },
  );

  it("stays short, because the pictures carry the page", () => {
    for (const { id, passages } of caseStudies) {
      const words = passages.flatMap(({ text }) => text.split(/\s+/)).length;
      expect(words, id).toBeLessThanOrEqual(200);
    }
  });

  it("declares the real size of every picture, so the page never jumps", async () => {
    const figures = caseStudies.flatMap((study) => [
      study.opening,
      ...study.passages.flatMap((passage) => passage.figures ?? []),
    ]);
    for (const { src, width, height, alt } of figures) {
      const file = await sharp(join(process.cwd(), "public", src)).metadata();
      expect({ width, height }, src).toEqual({ width: file.width, height: file.height });
      expect(alt.length, src).toBeGreaterThan(20);
    }
  });

  it("leads from the feature page to the case study, and from one to the next", () => {
    render(
      <MemoryRouter>
        <ProjectWell face="verso" mode="reader" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Read the case study: Peel" }).getAttribute("href")).toBe(
      "/projects/peel",
    );
    cleanup();
    open(caseStudyPath(caseStudies.at(-1)!.id));
    const foot = document.querySelector<HTMLElement>(".case__foot")!;
    expect(within(foot).getByRole("link", { name: /^Next/ }).getAttribute("href")).toBe(
      caseStudyPath(caseStudies[0]!.id),
    );
  });

  it("starts the next case study at its top, with the focus on its title", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(caseStudyPath(caseStudies[0]!.id));
    // Opened by its address: the browser's own business.
    expect(scrollTo).not.toHaveBeenCalled();
    for (const { id } of [...caseStudies.slice(1), caseStudies[0]!]) {
      scrollTo.mockClear();
      fireEvent.click(screen.getByRole("link", { name: /^Next/ }));
      const title = screen.getByRole("heading", { level: 1 });
      expect(title.textContent).toBe(projects.find((entry) => entry.id === id)!.name);
      expect(document.activeElement).toBe(title);
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    }
    scrollTo.mockRestore();
  });

  it("opens each case study from its picture and from its row in the index", () => {
    render(
      <MemoryRouter>
        <ProjectsOpener face="verso" mode="reader" />
        <ProjectsOpener face="recto" mode="reader" />
      </MemoryRouter>,
    );
    for (const { id } of caseStudies) {
      const { name } = projects.find((entry) => entry.id === id)!;
      const picture = screen.getByRole("link", { name: new RegExp(`${name}, read the case study`) });
      expect(picture.getAttribute("href")).toBe(caseStudyPath(id));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
      const inRow = screen.getByRole("link", { name: `Read the case study: ${name}` });
      expect(inRow.getAttribute("href")).toBe(caseStudyPath(id));
    }
  });

  it("shows Not Found for a project without one", () => {
    open("/projects/handoff");
    expect(document.querySelector(".case")).toBeNull();
    expect(metaForPath("/projects/handoff").path).not.toBe("/projects/handoff");
  });
});
