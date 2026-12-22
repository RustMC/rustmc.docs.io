// Compares what whole pictures cost, in milliseconds, for several builds in turn: node passes.mjs WxH URL URL ...
// Why in turn: other programs slow every build down alike, so only the difference counts.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [size, ...urls] = process.argv.slice(2), [width, height] = size.split("x").map(Number);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const pages = [];
for (const url of urls) {
  const p = await b.newPage({ viewport: { width, height } });
  let told = 0;
  p.on("console", (m) => ["error", "warning"].includes(m.type()) && told++ < 2 && console.log(url, "[" + m.type() + "]", m.text().slice(0, 700)));
  await p.goto(url + "#debug");
  await p.waitForSelector("#loading.over", { state: "attached", timeout: 40000 });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const e = window.engine; e.stop(); e.pace = () => {}; });
  pages.push([url, p, {}]);
}
for (let round = 0; round < 9; round++)
  for (const [, p, all] of pages) {
    const t = await p.evaluate(async () => {
      const e = window.engine, gl = e.renderer.getContext(), px = new Uint8Array(4), out = {};
      for (const s of [1, 0.7]) {
        e.scale = s; e.resize();
        const list = [];
        for (let i = 0; i < 12; i++) { const a = performance.now(); e.render(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); list.push(performance.now() - a); }
        out[s] = Math.min(...list.slice(2));
      }
      return out;
    });
    for (const [s, ms] of Object.entries(t)) all[s] = Math.min(all[s] ?? 1e9, ms);
  }
for (const [url, , all] of pages) console.log(url, Object.entries(all).sort((a, c) => c[0] - a[0]).map(([s, ms]) => `scale ${s}: ${ms.toFixed(1)} ms`).join(", "));
await b.close();
