// Looks at the page for people who asked for less motion, and at a few spots by hand: node calm.mjs URL OUTDIR
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [url, dir] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const open = async (options) => {
  const p = await (await b.newContext(options)).newPage();
  p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[" + m.type() + "]", m.text().slice(0, 300)));
  p.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await p.goto(url + "#debug");
  await p.waitForSelector("[data-flight]:not([hidden])", { timeout: 40000, state: "attached" });
  return p;
};
await Promise.all([
  (async () => {
    const p = await open({ viewport: { width: 1100, height: 700 }, reducedMotion: "reduce" });
    await p.waitForTimeout(800); await p.screenshot({ path: `${dir}/c0.png` });
    await p.evaluate(() => document.querySelector("#race")?.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(2500); await p.screenshot({ path: `${dir}/c1.png` });
    console.log("reduced motion class:", await p.evaluate(() => document.documentElement.className));
  })(),
  (async () => {
    const p = await open({ viewport: { width: 1100, height: 700 } });
    await p.evaluate(() => { document.documentElement.classList.add("exploring"); window.director.enabled = false; const c = window.engine.camera; c.clearViewOffset(); c.position.set(-149, 66.5, 107); c.lookAt(-60, 72, 96); });
    await p.waitForTimeout(2500); await p.screenshot({ path: `${dir}/c2.png` });
    await p.keyboard.type("crab");
    await p.evaluate(() => { const c = window.engine.camera; c.position.set(50, 168, 134); c.lookAt(42, 163, 104); });
    await p.waitForTimeout(900); await p.screenshot({ path: `${dir}/c3.png` });
  })(),
]);
await b.close();
