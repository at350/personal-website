import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  faceImageUrl,
  fontsInUse,
  parseStylesheet,
  rasterizeFace,
  resolveStylesheet,
  sampleCharacter,
  type FontFaceRule,
} from "@/book3d/faceRaster";

const BASE = "https://example.test/assets/site.css";
const VIEWPORT = { width: 1440, height: 900 };

describe("reading a stylesheet", () => {
  it("lifts out the fonts, resolved against the sheet, and leaves the rules", () => {
    const { css, fonts } = parseStylesheet(
      `@charset "utf-8"; /* url(ghost.png) */ @font-face{font-family:"Two Words";src:url(./a-1.woff2) format("woff2-variations");font-weight:200 800;font-style:italic;unicode-range:U+0000-00FF,U+20AC,U+4??;font-display:swap} .a{color:red}`,
      BASE,
    );
    expect(css.trim()).toBe(".a{color:red}");
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toMatchObject({
      family: "two words",
      italic: true,
      weight: [200, 800],
      ranges: [[0, 0xff], [0x20ac, 0x20ac], [0x400, 0x4ff]],
      url: "https://example.test/assets/a-1.woff2",
    });
    // The rule goes back together around whatever stands in for the file.
    const { before, after } = fonts[0]!;
    expect(`${before}DATA${after}`).toContain('src:url("DATA") format("woff2-variations")');
  });

  it("answers media conditions for the window, nested ones included", () => {
    const sheet = parseStylesheet(
      `@media (max-width: 700px){.a{color:red}} @media screen and (min-width:900px){.b{color:blue} @media (hover: hover){.c{color:green}}} @container (max-width: 500px){.d{color:tan}}`,
      BASE,
    );
    expect(sheet.conditions).toEqual([
      "(max-width: 700px)", "screen and (min-width:900px)", "(hover: hover)",
    ]);
    const css = resolveStylesheet(sheet, VIEWPORT, (condition) => condition !== "(max-width: 700px)");
    expect(css).toContain("@media not all{.a{color:red}}");
    expect(css).toContain("@media all{.b{color:blue} @media all{.c{color:green}}}");
    // The face is its own container, so these stay for the browser to answer.
    expect(css).toContain("@container (max-width: 500px){.d{color:tan}}");
  });

  it("puts viewport lengths in the window's pixels and touches nothing that only looks like one", () => {
    const css = resolveStylesheet(
      {
        css: ".a{width:50vw;height:calc(100dvh - 2.5vmin);margin:-1vh .5vmax;--gap10vw:1px;inset:3cqw}.w-10vw{color:#10fa00}",
        conditions: [],
      },
      VIEWPORT,
      () => true,
    );
    expect(css).toBe(
      ".a{width:720px;height:calc(900px - 22.5px);margin:-9px 7.2px;--gap10vw:1px;inset:3cqw}.w-10vw{color:#10fa00}",
    );
  });
});

describe("choosing a page's fonts", () => {
  const font = (family: string, over: Partial<FontFaceRule> = {}): FontFaceRule => ({
    family,
    italic: false,
    weight: [400, 400],
    ranges: null,
    url: `/${family}`,
    before: "",
    after: "",
    ...over,
  });
  const text = (value: string) => new Set(Array.from(value, (c) => c.codePointAt(0)!));

  it("takes every family in the stack, the weight that covers, and only the ranges the page uses", () => {
    const latin = font("serif text", { weight: [200, 800], ranges: [[0, 0xff]] });
    const vietnamese = font("serif text", { weight: [200, 800], ranges: [[0x1ea0, 0x1ef9]] });
    const italic = font("serif text", { weight: [200, 800], italic: true, ranges: [[0, 0xff]] });
    const regular = font("ui");
    const bold = font("ui", { weight: [700, 700] });
    const unused = font("elsewhere");
    const all = [latin, vietnamese, italic, regular, bold, unused];

    expect(
      fontsInUse(all, [{ families: ["serif text", "georgia"], italic: false, weight: 550 }], text("Hello")),
    ).toEqual([latin]);
    expect(fontsInUse(all, [{ families: ["ui"], italic: false, weight: 700 }], text("a"))).toEqual([bold]);
  });

  it("tries a font out on a character it has and the page draws, one sure to leave a mark", () => {
    const latin = font("serif text", { ranges: [[0, 0xff]] });
    const vietnamese = font("serif text", { ranges: [[0x1ea0, 0x1ef9]] });
    expect(sampleCharacter(latin, text(" — “Chào” ế"))).toBe("C");
    expect(sampleCharacter(vietnamese, text(" — “Chào” ế"))).toBe("ế");
    expect(sampleCharacter(font("ui"), text(" №7"))).toBe("7");
    expect(sampleCharacter(latin, text(" «»"))).toBe("«");
    expect(sampleCharacter(latin, text(" \u00a0ế"))).toBeNull();
  });

  it("keeps every candidate when nothing matches exactly, and lets the browser choose", () => {
    const regular = font("ui");
    const bold = font("ui", { weight: [700, 700] });
    expect(
      fontsInUse([regular, bold], [{ families: ["ui"], italic: true, weight: 550 }], text("a")),
    ).toEqual([regular, bold]);
  });
});

describe("the image a face becomes", () => {
  const PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
  const size = { width: 640, height: 853.33, imagePlaceholder: PLACEHOLDER };
  const styles: HTMLStyleElement[] = [];

  const style = (css: string) => {
    const sheet = document.createElement("style");
    sheet.textContent = css;
    document.head.append(sheet);
    styles.push(sheet);
  };
  /** The SVG document a face's URL decodes to. */
  const decode = (url: string) => {
    const [prefix, body] = [url.slice(0, url.indexOf(",")), url.slice(url.indexOf(",") + 1)];
    expect(prefix).toBe("data:image/svg+xml;charset=utf-8");
    const svg = new DOMParser().parseFromString(decodeURIComponent(body), "image/svg+xml");
    expect(svg.querySelector("parsererror")).toBeNull();
    return svg;
  };

  /** What the probe that looks for foreign styles finds, instead of its own. */
  let restyled: Partial<CSSStyleDeclaration> = {};

  beforeEach(() => {
    // jsdom calls itself Safari.
    vi.spyOn(navigator, "vendor", "get").mockReturnValue("Google Inc.");
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("hover"), media }));
    vi.stubGlobal("fetch", async (url: string) => ({
      ok: !url.includes("missing"),
      status: url.includes("missing") ? 404 : 200,
      blob: async () => new Blob([`bytes of ${new URL(url).pathname}`], { type: "image/webp" }),
    }));
    // jsdom has no generated content to report, and says so on every call.
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (pseudo) return { content: "none" } as CSSStyleDeclaration;
      const style = computed(element);
      const { fontFamily, color, backgroundColor } = style;
      return element.matches("body > p[hidden]")
        ? ({ fontFamily, color, backgroundColor, ...restyled } as CSSStyleDeclaration)
        : style;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    restyled = {};
    styles.splice(0).forEach((sheet) => sheet.remove());
    document.body.replaceChildren();
    document.documentElement.className = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("carries the page, its styles, its ancestors' names and its pictures", async () => {
    style(".js .page{color:red} @media (hover: hover){.page{color:blue}}");
    document.documentElement.className = "js";
    document.body.innerHTML = `<div class="farm" style="opacity:0.01"><div class="page"><p>Fish &amp; “chips” &lt;b&gt;</p>
      <img src="/art.webp" srcset="/art2.webp 2x" loading="lazy" alt="art"><img src="/missing.webp" alt="">
      <i style="background-image:url(/plate.webp)"></i></div></div>`;
    const face = document.querySelector<HTMLElement>(".page")!;

    const url = await faceImageUrl(face, size);
    const svg = decode(url);
    const page = svg.querySelector(".page")!;
    expect(page.querySelector("p")!.textContent).toBe("Fish & “chips” <b>");

    const [art, missing] = [...page.querySelectorAll("img")];
    expect(atob(art!.getAttribute("src")!.split(",")[1]!)).toBe("bytes of /art.webp");
    expect(art!.hasAttribute("srcset")).toBe(false);
    expect(art!.hasAttribute("loading")).toBe(false);
    // Safari would draw the page first and the picture later.
    expect(art!.getAttribute("decoding")).toBe("sync");
    expect(missing!.getAttribute("src")).toBe(PLACEHOLDER);
    expect(page.querySelector("i")!.getAttribute("style")).toContain("data:image/webp;base64,");
    expect(url).not.toContain("face-picture-");

    // `.js .page` still matches, and no ancestor draws a box of its own.
    const farm = page.parentElement!;
    expect(farm.getAttribute("class")).toBe("farm");
    for (let shell: Element | null = farm; shell && shell.localName !== "foreignObject"; shell = shell.parentElement) {
      expect(shell.getAttribute("style")).toContain("display: contents !important");
    }
    expect(svg.querySelector("html.js .farm .page")).not.toBeNull();
    expect(svg.querySelector("style")!.textContent).toContain("@media all{.page{color:blue}}");
  });

  it("goes without a font or a picture it cannot fetch, and says so each time", async () => {
    style(
      `@font-face{font-family:"Gone";src:url(/missing.woff2)} @font-face{font-family:"Here";src:url(/here.woff2)}` +
        `.page{font-family:"Gone","Here",serif}`,
    );
    document.body.innerHTML = `<div class="page">Words <img src="/art.webp" alt=""><img src="/missing.webp" alt=""></div>`;
    const onMissing = vi.fn();
    const svg = decode(await faceImageUrl(document.querySelector<HTMLElement>(".page")!, { ...size, onMissing }));
    const css = svg.querySelector("style")!.textContent!;
    expect(css).toMatch(/font-family:\s*"Here"[^}]*url\("data:image\/webp;base64,/);
    expect(css).not.toMatch(/@font-face\s*\{[^}]*"Gone"/);
    expect([...svg.querySelectorAll("img")].map((img) => img.getAttribute("src") === PLACEHOLDER)).toEqual([
      false,
      true,
    ]);
    expect(onMissing).toHaveBeenCalledTimes(2);
  });

  it("falls back on the rules the browser holds when a stylesheet cannot be fetched", async () => {
    const rules = [{ cssText: ".page { color: teal; }" }];
    const sheets = [
      { href: "https://example.test/missing.css", media: { mediaText: "" }, disabled: false, cssRules: rules },
      {
        href: "https://elsewhere.test/missing.css",
        media: { mediaText: "" },
        disabled: false,
        get cssRules(): never {
          throw new DOMException("not yours to read", "SecurityError");
        },
      },
    ];
    vi.spyOn(document, "styleSheets", "get").mockReturnValue(sheets as unknown as StyleSheetList);
    document.body.innerHTML = `<div class="page">Words</div>`;
    const onMissing = vi.fn();
    const svg = decode(await faceImageUrl(document.querySelector<HTMLElement>(".page")!, { ...size, onMissing }));
    expect(svg.querySelector("style")!.textContent).toContain(".page { color: teal; }");
    expect(onMissing).not.toHaveBeenCalled();
  });

  it("leaves out pictures that are off the page, and keeps their places", async () => {
    document.body.innerHTML = `<div class="page"><img src="/shown.webp" alt=""><img src="/edge.webp" alt="">
      <img src="/below.webp" alt="" style="width: 160px; height: 240px"><img src="/beside.webp" alt=""></div>`;
    const places: Record<string, DOMRect> = {
      "/shown.webp": new DOMRect(20, 40, 160, 240),
      "/edge.webp": new DOMRect(20, 853, 160, 240),
      "/below.webp": new DOMRect(20, 1200, 160, 240),
      "/beside.webp": new DOMRect(-200, 40, 160, 240),
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return places[this.getAttribute("src") ?? ""] ?? new DOMRect(0, 0, 640, 853.33);
    });
    const url = await faceImageUrl(document.querySelector<HTMLElement>(".page")!, size);
    const [shown, edge, below, beside] = [...decode(url).querySelectorAll("img")];
    // A third of a pixel of this one is on the page, and that is enough.
    for (const image of [shown!, edge!]) {
      expect(image.getAttribute("src")).toMatch(/^data:image\/webp;base64,/);
    }
    for (const image of [below!, beside!]) expect(image.getAttribute("src")).toBe(PLACEHOLDER);
    expect(below!.getAttribute("style")).toContain("width: 160px; height: 240px");
  });

  it("goes without a picture whose request stalls, and fails when the image itself does", async () => {
    vi.useFakeTimers();
    try {
      // Node keeps its own time for this one.
      vi.spyOn(AbortSignal, "timeout").mockImplementation((delay) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new Error("stalled")), delay);
        return controller.signal;
      });
      vi.stubGlobal(
        "fetch",
        (_url: string, { signal }: RequestInit) =>
          new Promise((_, reject) => {
            signal!.addEventListener("abort", () => reject(signal!.reason as Error));
          }),
      );
      document.body.innerHTML = `<div class="page"><img src="/stalled.webp" alt=""></div>`;
      const face = document.querySelector<HTMLElement>(".page")!;
      const page = faceImageUrl(face, size);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(decode(await page).querySelector("img")!.getAttribute("src")).toBe(PLACEHOLDER);

      // jsdom loads no images, so this one is never heard from again.
      const raster = rasterizeFace(face, { ...size, pixelRatio: 1, backgroundColor: "#fff" });
      const outcome = expect(raster).rejects.toThrow("could not be read");
      await vi.advanceTimersByTimeAsync(40_000);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits a little for a slow picture, once for all the pages it is on, and hands it over", async () => {
    vi.useFakeTimers();
    let land = () => {};
    vi.stubGlobal("fetch", () =>
      new Promise((resolve) => {
        land = () => resolve({ ok: true, blob: async () => new Blob(["late"], { type: "image/webp" }) });
      }),
    );
    document.body.innerHTML = `<div class="page"><img src="/slow.webp" alt=""></div>`;
    const face = document.querySelector<HTMLElement>(".page")!;
    const picture = async (page: Promise<string>) =>
      decode(await page).querySelector("img")!.getAttribute("src");
    const files: (Promise<string> | undefined)[] = [];
    const draw = () => faceImageUrl(face, { ...size, onMissing: (file) => files.push(file) });

    let drawn = false;
    const first = draw();
    void first.then(() => (drawn = true));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(drawn).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(drawn).toBe(true);
    expect(await picture(first)).toBe(PLACEHOLDER);

    // The next page that shows it has nothing to wait for.
    const second = draw();
    await vi.advanceTimersByTimeAsync(1);
    expect(await picture(second)).toBe(PLACEHOLDER);
    expect(files).toHaveLength(2);

    land();
    vi.useRealTimers();
    expect(await files[0]).toMatch(/^data:image\/webp;base64,/);
    expect(await picture(draw())).toBe(await files[0]);
    expect(files).toHaveLength(2);
  });

  describe("in WebKit", () => {
    /** Every image the browser was given: its SVG, and how often it was drawn. */
    interface Given {
      svg: Document;
      draws: number;
    }
    let given: Given[] = [];
    /** How many times a font has to be drawn before it is there. */
    let arrival: (family: string) => number;

    const familyOf = ({ svg }: Given) =>
      /font-family:\s*"([^"]+)"/.exec(svg.querySelector("style")!.textContent!)![1]!;
    /** The images that try a font out, by its name. */
    const tried = () => given.filter(({ svg }) => svg.querySelector("text")).map(familyOf);

    beforeEach(() => {
      given = [];
      arrival = () => 1;
      vi.spyOn(navigator, "vendor", "get").mockReturnValue("Apple Computer, Inc.");
      vi.stubGlobal(
        "Image",
        class {
          onload = () => {};
          given: Given | null = null;
          set src(url: string) {
            this.given = { svg: decode(url), draws: 0 };
            given.push(this.given);
            queueMicrotask(() => this.onload());
          }
        },
      );
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
        let drawn: Given | null = null;
        return {
          fillRect() {},
          drawImage(image: { given: Given }) {
            drawn = image.given;
            drawn.draws += 1;
          },
          getImageData(_x: number, _y: number, width: number, height: number) {
            const data = new Uint8ClampedArray(width * height * 4);
            if (drawn!.draws >= arrival(familyOf(drawn!))) data[371] = 40;
            return { data };
          },
        };
      }) as never);
    });

    const page = (families: string, words = "Words") => {
      document.body.innerHTML = `<div class="page" style="font-family: ${families}">${words}</div>`;
      return document.querySelector<HTMLElement>(".page")!;
    };
    const face = (family: string, more = "") =>
      `@font-face{font-family:"${family}";src:url(/${family}.woff2);font-display:swap;${more}}`;

    it("holds a page back until its fonts are there, and gives each font only once", async () => {
      style(face("Early") + face("Late") + face("Other"));
      arrival = (family) => (family === "Late" ? Infinity : 1);
      let url = "";
      const drawing = faceImageUrl(page("Early, Late"), size).then((made) => (url = made));
      const draws = (family: string) => given.find((one) => familyOf(one) === family)?.draws ?? 0;
      await vi.waitFor(() => expect(draws("Late")).toBeGreaterThan(3));
      expect(draws("Early")).toBe(1);
      expect(url).toBe("");
      arrival = () => 1;
      await drawing;
      expect(tried().sort()).toEqual(["Early", "Late"]);
      // One character in one font, and nothing in its place meanwhile.
      const [{ svg }] = given as [Given];
      expect(svg.querySelector("text")!.textContent).toBe("W");
      expect(svg.querySelector("style")!.textContent!.match(/@font-face/g)).toHaveLength(1);
      expect(svg.querySelector("style")!.textContent).toContain("font-display:block");
      // The page itself says what the site says.
      expect(decode(url).querySelector("style")!.textContent).toContain("font-display:swap");

      await faceImageUrl(page("Late, Other", "Next"), size);
      expect(tried().sort()).toEqual(["Early", "Late", "Other"]);
    });

    it("draws the page without a font that never comes, says so, and tries it again", async () => {
      vi.useFakeTimers();
      style(face("Never") + face("Fine"));
      arrival = (family) => (family === "Never" ? Infinity : 1);
      const onMissing = vi.fn();
      const drawing = faceImageUrl(page("Never, Fine"), { ...size, onMissing });
      await vi.advanceTimersByTimeAsync(5_000);
      await drawing;
      expect(onMissing).toHaveBeenCalledTimes(1);

      arrival = () => 1;
      const again = faceImageUrl(page("Never, Fine"), { ...size, onMissing });
      await vi.advanceTimersByTimeAsync(100);
      await again;
      expect(onMissing).toHaveBeenCalledTimes(1);
      expect(tried().sort()).toEqual(["Fine", "Never", "Never"]);
    });

    it("does not try a font the page draws nothing visible in", async () => {
      style(face("Vietnamese", "unicode-range:U+1EA0-1EF9") + face("Spaces", "unicode-range:U+20"));
      await faceImageUrl(page("Vietnamese, Spaces"), size);
      expect(tried()).toEqual([]);
    });
  });

  it("asks no other browser to try its fonts out", async () => {
    style('@font-face{font-family:"Plain";src:url(/plain.woff2)} .page{font-family:"Plain"}');
    document.body.innerHTML = `<div class="page">Words</div>`;
    const made = vi.fn();
    vi.stubGlobal("Image", made);
    const svg = decode(await faceImageUrl(document.querySelector<HTMLElement>(".page")!, size));
    expect(svg.querySelector("style")!.textContent).toContain("Plain");
    expect(made).not.toHaveBeenCalled();
  });

  it("leaves a page that something else restyles to the slow way", async () => {
    document.body.innerHTML = `<div class="page">Words</div>`;
    const face = document.querySelector<HTMLElement>(".page")!;
    const draw = () => rasterizeFace(face, { ...size, pixelRatio: 1, backgroundColor: "#fff" });
    vi.stubGlobal(
      "Image",
      class {
        onerror = () => {};
        set src(_: string) {
          queueMicrotask(() => this.onerror());
        }
      },
    );
    // It gets as far as the image, which is as far as anything does here.
    await expect(draw()).rejects.toThrow("could not be read");
    for (const change of [
      { fontFamily: "OpenDyslexic" },
      { color: "rgb(232, 230, 227)" },
      { backgroundColor: "rgb(24, 26, 27)" },
    ]) {
      restyled = change;
      await expect(draw()).rejects.toThrow("more than its own stylesheets");
    }
    expect(document.body.children).toHaveLength(1);

    // Windows' contrast themes change every colour too, and no way of drawing has those.
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("forced-colors"), media }));
    await expect(draw()).rejects.toThrow("could not be read");
  });

  it("never gives a picture reference to an element the page's own document would load", async () => {
    document.body.innerHTML = `<div class="page"><img src="/art.webp" alt=""></div>`;
    const loading: string[] = [];
    const setAttribute = Element.prototype.setAttribute;
    vi.spyOn(Element.prototype, "setAttribute").mockImplementation(function (this: Element, name, value) {
      if (this.localName === "img" && name === "src" && this.ownerDocument.defaultView) loading.push(value);
      setAttribute.call(this, name, value);
    });
    await faceImageUrl(document.querySelector<HTMLElement>(".page")!, size);
    expect(loading).toEqual([]);
  });
});

/* Only fonts and pictures in the markup are fetched for a captured page. A
   picture named in a stylesheet would show on the live page and be missing the
   moment the paper moves. */
describe("the site's own stylesheets", () => {
  const files = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? files(path) : path.endsWith(".css") ? [path] : [];
    });

  it("name no picture by address, only inline ones", () => {
    const sheets = files(join(process.cwd(), "src"));
    expect(sheets.length).toBeGreaterThan(20);
    for (const path of sheets) {
      const { css } = parseStylesheet(readFileSync(path, "utf8"), BASE);
      const addresses = [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/g)]
        .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
        .filter((url) => !url.startsWith("data:") && !url.startsWith("#"));
      expect(addresses, path).toEqual([]);
    }
  });

  it("import nothing the rasterizer would have to follow", () => {
    for (const path of files(join(process.cwd(), "src"))) {
      expect(readFileSync(path, "utf8"), path).not.toMatch(/@import\b/);
    }
  });
});
