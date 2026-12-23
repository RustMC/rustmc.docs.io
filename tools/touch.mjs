// The home page as a phone or tablet has it: pictures of every section, and how smoothly it scrolls.
// node touch.mjs URL OUTDIR WIDTHxHEIGHT [CPU_SLOWDOWN]     such as 390x844 4 for a cheap phone
// Why slowed down: this computer's processor is several times faster than a phone's.
import { mkdirSync } from "node:fs";
import { chromium, chrome } from "./chrome.mjs";
const [url, dir, size, slower = "1"] = process.argv.slice(2), [width, height] = size.split("x").map(Number);
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: chrome, headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p = await c.newPage();
p.on("pageerror", (e) => console.log("[pageerror]", e.message));
p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[" + m.type() + "]", m.text().slice(0, 200)));
await (await c.newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: +slower });
await p.goto(url + "#debug"); // makes window.engine available
await p.waitForSelector("#loading.over", { state: "attached", timeout: 40000 });
await p.waitForTimeout(1500);
console.log(size, JSON.stringify(await p.evaluate(async () => {
  const end = document.documentElement.scrollHeight - innerHeight, times = [];
  let last = performance.now();
  const from = last;
  await new Promise((done) => {
    const step = (now) => {
      times.push(now - last);
      last = now;
      const part = Math.min(1, (now - from) / 9000);
      scrollTo({ top: end * part, behavior: "instant" });
      part < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
  times.sort((x, y) => x - y);
  const rate = (ms) => Math.round(1000 / ms);
  return { "pictures a second": rate(times.reduce((x, y) => x + y) / times.length), "slowest twentieth": rate(times[Math.floor(times.length * 0.95)]), level: window.engine.level, "sideways scroll": document.documentElement.scrollWidth > innerWidth };
})));
let n = 10;
for (const [id, at, wait] of [["hero", 0, 900], ["world-made", 0, 900], ["race", 0.5, 9800], ["stages", 0.15, 1100], ["stages", 0.95, 1100], ["works", 0, 900], ["plan", 0, 900], ["start", 0, 900], ["end", 0, 900], ["end", 1, 900]]) {
  // Phones leave some sections out.
  if (!await p.locator("#" + id).isVisible()) continue;
  await p.evaluate(([id, at]) => {
    const s = document.getElementById(id), r = s.getBoundingClientRect();
    scrollTo({ top: scrollY + r.top + (r.height - innerHeight) * at, behavior: "instant" });
  }, [id, at]);
  await p.waitForTimeout(wait);
  await p.screenshot({ path: `${dir}/${n++}-${id}.png` });
}
await b.close();
