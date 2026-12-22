// Pictures of a few places at a fixed drawing scale, to compare sharpness: node sharp.mjs URL OUT_PREFIX SCALE [section,...]
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [url, out, scale, places = "hero,world-made"] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[" + m.type() + "]", m.text().slice(0, 400)));
p.on("pageerror", (e) => console.log("[pageerror]", e.stack.slice(0, 400)));
await p.goto(url + "#debug");
await p.waitForSelector("[data-flight]:not([hidden])", { timeout: 40000, state: "attached" });
await p.evaluate((s) => { const e = window.engine; e.pace = () => {}; e.scale = s; e.resize(); }, +scale);
for (const id of places.split(",")) {
  await p.evaluate((id) => { const e = document.getElementById(id); scrollTo({ top: e.getBoundingClientRect().top + scrollY + (e.offsetHeight - innerHeight) / 2, behavior: "instant" }); }, id);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}-${id}.png` });
  // The same while the page moves: nothing may leave a trail.
  await p.mouse.move(960, 500);
  for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 45); await p.waitForTimeout(30); }
  await p.screenshot({ path: `${out}-${id}-moving.png` });
}
await b.close();
