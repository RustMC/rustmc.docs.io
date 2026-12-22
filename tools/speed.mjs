// Measures loading time and frames per second at a few places of the home page.
// node speed.mjs URL WxH     (run it alone; other work makes the numbers wrong)
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [url, size] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=" + (process.env.ANGLE ?? "default"), "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width, height } });
p.on("pageerror", (e) => console.log("[pageerror]", e.message));
p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[" + m.type() + "]", m.text().slice(0, 200)));
const start = Date.now();
await p.goto(url + "#debug");
await p.waitForSelector("html.live", { timeout: 25000 }); const first = Date.now() - start;
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
console.log(size, "first chunks", first, "ms, all", Date.now() - start, "ms,", await p.evaluate(() => { const g = window.engine.renderer.getContext(), x = g.getExtension("WEBGL_debug_renderer_info"); return g.getParameter(x.UNMASKED_RENDERER_WEBGL); }));
await p.waitForTimeout(2500);
for (const [id, wait] of [["hero", 0], ["world-made", 0], ["race", 9500], ["stages", 0], ["plan", 0], ["end", 0]]) {
  await p.evaluate((id) => { const e = document.getElementById(id); scrollTo({ top: e.getBoundingClientRect().top + scrollY + (e.offsetHeight - innerHeight) / 2, behavior: "instant" }); }, id);
  await p.waitForTimeout(1500 + wait);
  console.log(" ", id, await p.evaluate(() => new Promise((done) => {
    const t = []; let last = performance.now(); const end = last + 2000;
    const f = (n) => { t.push(n - last); last = n; n < end ? requestAnimationFrame(f) : done((t.sort((a, b) => a - b), `${Math.round(1000 * t.length / t.reduce((a, b) => a + b))} fps, slowest twentieth ${Math.round(t[Math.floor(t.length * .95)])} ms, scale ${window.engine.renderer.getPixelRatio().toFixed(2)}`)); };
    requestAnimationFrame(f);
  })));
}
await b.close();
