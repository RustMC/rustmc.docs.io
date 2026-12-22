// Walks through the home page once and takes a picture at every stop.
// node tour.mjs URL OUTDIR WxH "name:selector:progress,..."
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [url, dir, size, stops, extra = ""] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width, height }, hasTouch: extra.includes("touch"), colorScheme: "light" });
p.on("console", (m) => /vite/.test(m.text()) || console.log("[" + m.type() + "]", m.text().slice(0, 400)));
p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 400)));
await p.goto(url, { waitUntil: "load" });
if (extra.includes("night")) await p.click("#sky");
const hour = extra.match(/hour=([\d.]+)/)?.[1];
if (hour) await p.evaluate((h) => { const e = document.getElementById("hour"); e.value = h; e.dispatchEvent(new Event("input")); }, hour);
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
await p.waitForTimeout(1200);
for (const stop of stops.split(",")) {
  const [name, selector, progress, wait = "2300"] = stop.split(":");
  await p.evaluate(([s, q]) => {
    const e = document.querySelector(s), top = e.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top + (e.offsetHeight - innerHeight) * +q, behavior: "instant" });
  }, [selector, progress]);
  await p.waitForTimeout(+wait);
  await p.screenshot({ path: `${dir}/${name}.png` });
}
console.log("wide:", await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), "scale", await p.evaluate(() => window.engine?.renderer.getPixelRatio()));
await b.close();
