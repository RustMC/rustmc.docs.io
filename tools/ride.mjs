// Pictures along the cave flight, and a stick of TNT: node ride.mjs URL OUTDIR flight|tnt|animals
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [url, dir, what] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[" + m.type() + "]", m.text().slice(0, 300)));
p.on("pageerror", (e) => console.log("[pageerror]", e.stack.slice(0, 500)));
await p.goto(url + "#debug");
await p.waitForSelector("[data-flight]:not([hidden])", { timeout: 30000, state: "attached" });
await p.waitForTimeout(500);
if (what === "flight") {
  await p.evaluate(() => document.querySelector("[data-flight]").click());
  const at = process.argv[5] ? process.argv[5].split(",").map(Number) : [30, 90, 170, 300, 420, 520, 600, 690, 790, 860, 930, 970];
  for (const [i, far] of at.entries()) {
    await p.evaluate((f) => { const x = window.flight; x.far = Math.max(0, f - 25); }, far);
    await p.waitForTimeout(1900);
    await p.screenshot({ path: `${dir}/r${i}.png` });
  }
  await p.evaluate(() => { window.flight.far = 975; });
  await p.waitForTimeout(4000);
  console.log("left at the end:", await p.evaluate(() => !document.documentElement.classList.contains("exploring") && document.getElementById("ride").hidden));
} else if (what === "animals") {
  // Stand close to one of each kind.
  await p.evaluate(() => { document.documentElement.classList.add("exploring"); window.director.enabled = false; });
  for (const [i, n] of [0, 4, 8, 11].entries()) {
    await p.evaluate((n) => {
      const { scene, camera } = window.engine, animal = scene.children.filter((m) => m.geometry?.attributes?.joint)[n].position;
      camera.clearViewOffset();
      camera.position.set(animal.x + 2.5, animal.y + 2.2, animal.z + 4.5);
      camera.lookAt(animal.x, animal.y + 0.8, animal.z);
    }, n);
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${dir}/n${i}.png` });
  }
} else {
  await p.click("[data-explore]");
  await p.waitForTimeout(1500);
  const count = () => p.evaluate(() => window.engine.blocks.reduce((n, v) => n + (v ? 1 : 0), 0));
  const before = await count();
  await p.screenshot({ path: `${dir}/x0.png` });
  // Look down a little, so that the hole can be seen.
  await p.mouse.move(480, 270); await p.keyboard.press("t"); await p.waitForTimeout(900);
  await p.screenshot({ path: `${dir}/x1.png` });
  await p.waitForFunction(() => window.tnt.charges.length === 0, null, { timeout: 15000 });
  await p.waitForTimeout(120); await p.screenshot({ path: `${dir}/x2.png` });
  await p.waitForTimeout(3500); await p.screenshot({ path: `${dir}/x3.png` });
  console.log("blocks gone:", before - (await count()), "still walking:", await p.evaluate(() => document.documentElement.classList.contains("exploring")));
}
await b.close();
