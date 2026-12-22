// Accessibility check of the built site, by day and by night: node access.mjs URL
// Why without the 3D world: the pages have to be complete for people who do not get it.
// Exits with an error when axe-core finds something or a page logs an error.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
const need = createRequire(new URL("../site/package.json", import.meta.url));
const { chromium } = need("playwright-core");
const axe = readFileSync(need.resolve("axe-core/axe.min.js"), "utf8");
const base = process.argv[2] ?? "http://127.0.0.1:4400/";
const chrome = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
const pages = ["", "docs/", "docs/parity/", "docs/server/", "blog/", "blog/inside-the-chunk-engine/", "progress/", "updates/", "download/", "sponsor/", "tester/", "404.html"];
const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--disable-gpu", "--disable-3d-apis"] });
let bad = 0;
for (const night of [false, true]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  if (night) await context.addInitScript(() => localStorage.setItem("sky", "night"));
  await Promise.all(pages.map(async (path) => {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(base + path);
    await page.evaluate(axe);
    const { violations } = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
    bad += violations.length + errors.length;
    for (const v of violations) console.log(night ? "night" : "day", "/" + path, v.id, v.nodes.length, v.nodes[0].target.join(" ").slice(0, 90), (v.nodes[0].any[0]?.message ?? "").slice(0, 160));
    for (const e of errors) console.log(night ? "night" : "day", "/" + path, "error:", e.slice(0, 200));
    await page.close();
  }));
  await context.close();
}
await browser.close();
console.log(`${pages.length * 2} views checked, ${bad} problems`);
process.exit(bad ? 1 : 0);
