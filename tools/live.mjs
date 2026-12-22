// Visits a published copy like a person would and says whether its parts work: node live.mjs BASE_URL OUTDIR
// Why: under a sub-folder, and on GitHub Pages, files are served differently than at home.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [base, dir] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const watch = (p, name) => {
  p.on("pageerror", (e) => console.log(name, "[pageerror]", e.message));
  p.on("console", (m) => m.type() === "error" && console.log(name, "[error]", m.text().slice(0, 200)));
  p.on("response", (r) => r.status() >= 400 && console.log(name, r.status(), r.url()));
};
await Promise.all([
  (async () => {
    const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
    watch(p, "desk");
    await p.goto(base);
    await p.waitForSelector("[data-flight]:not([hidden])", { timeout: 45000, state: "attached" });
    await p.waitForTimeout(800); await p.screenshot({ path: `${dir}/v0.png` });
    console.log("desk: 3D world loaded");
    await p.click('header a[href$="/docs/"]'); await p.waitForTimeout(250); await p.screenshot({ path: `${dir}/v1.png` });
    await p.waitForTimeout(900);
    await p.keyboard.press("Control+k"); await p.waitForTimeout(400); await p.keyboard.type("view distance"); await p.waitForTimeout(1500);
    console.log("desk: search finds", await p.evaluate(() => document.querySelectorAll("#search li a").length), "pages");
    await p.keyboard.press("Enter"); await p.waitForTimeout(900); console.log("desk: opened", p.url());
    await p.goto(base + "updates/ee8da18/", { waitUntil: "commit" }).catch(() => {}); await p.waitForTimeout(2500); console.log("desk: old change link goes to", p.url());
    await p.goto(base + "blog/page/1/", { waitUntil: "commit" }).catch(() => {}); await p.waitForTimeout(1200); console.log("desk: old blog list goes to", p.url());
  })(),
  (async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await c.newPage(); watch(p, "phone");
    await p.goto(base);
    await p.waitForSelector("[data-flight]:not([hidden])", { timeout: 45000, state: "attached" });
    await p.waitForTimeout(800); await p.screenshot({ path: `${dir}/v2.png` });
    await p.evaluate(() => document.querySelector("[data-flight]").click());
    await p.waitForTimeout(6000); await p.screenshot({ path: `${dir}/v3.png` });
    console.log("phone: sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  })(),
]);
await b.close();
