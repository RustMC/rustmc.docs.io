// Checks jumping and flying in walk-around mode by the camera's real height.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 900, height: 600 } });
await p.goto(process.argv[2]);
await p.waitForSelector("[data-explore]:not([hidden])", { timeout: 25000 });
await p.click("[data-explore]"); await p.waitForTimeout(1500);
const watch = (ms) => p.evaluate((ms) => new Promise((done) => {
  const y0 = window.engine.camera.position.y; let top = y0; const end = performance.now() + ms;
  const step = () => { top = Math.max(top, window.engine.camera.position.y); performance.now() < end ? requestAnimationFrame(step) : done([+(top - y0).toFixed(2), +(window.engine.camera.position.y - y0).toFixed(2)]); };
  step();
}), ms);
let w = watch(900); await p.keyboard.press("Space", { delay: 60 });
console.log("jump: highest, afterwards", await w);
await p.keyboard.press("Space", { delay: 40 }); await p.waitForTimeout(90);
w = watch(1200); await p.keyboard.down("Space"); await p.waitForTimeout(900); await p.keyboard.up("Space");
console.log("fly: highest, afterwards", await w);
await b.close();
