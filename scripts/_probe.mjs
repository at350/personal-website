import { firefox } from "playwright-core";
import { serve } from "./bench/serve.mjs";
const { url } = await serve("dist");
const prefs = { "webgl.force-enabled": true, "webgl.disabled": false };
for (const [name, opt] of [["headless", {}], ["headless+prefs", { firefoxUserPrefs: prefs }], ["headed", { headless: false }], ["headed+prefs", { headless: false, firefoxUserPrefs: prefs }]]) {
  try {
    const b = await firefox.launch(opt);
    const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
    p.on("console", (m) => console.log(name, "console", m.type(), m.text().slice(0, 300)));
    p.on("pageerror", (e) => console.log(name, "pageerror", e.message));
    const t = Date.now();
    await p.goto(`${url}/projects`);
    for (let i = 0; i < 12; i += 1) {
      await p.waitForTimeout(2000);
      const s = await p.evaluate(() => {
        const g = document.createElement("canvas").getContext("webgl2");
        return { gl: g ? g.getParameter(g.RENDERER) : null, root: [...document.querySelectorAll("#root > *")].map((n) => n.className || n.tagName), drawn: !!document.querySelector(".bstage__canvas--drawn"), canvas: !!document.querySelector(".bstage__canvas canvas"), arrow: !!document.querySelector(".bstage__arrow:not([disabled])") };
      });
      if (i % 3 === 0 || s.arrow) console.log(name, Date.now() - t, JSON.stringify(s));
      if (s.arrow) break;
    }
    await b.close();
  } catch (e) { console.log(name, "ERR", e.message.slice(0, 400)); }
}
process.exit(0);
