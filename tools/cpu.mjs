// Splits the time of one picture into the page's own work and the drawing calls.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
await p.goto(process.argv[2] + "#debug");
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
await p.waitForTimeout(2500);
console.log(await p.evaluate(async () => {
  const e = window.engine; e.stop(); await new Promise((r) => setTimeout(r, 300));
  const med = (f) => { const t = []; for (let i = 0; i < 15; i++) { const s = performance.now(); f(); t.push(performance.now() - s); } return t.sort((a, b) => a - b)[7].toFixed(2); };
  let calls = 0; e.renderer.info.autoReset = false; e.renderer.info.reset(); e.render(); calls = e.renderer.info.render.calls;
  return { trim: med(() => e.trim(e.camera.position)), hooks: e.onFrame.map((f) => med(() => f(0.016, e.time))), submit: med(() => e.render()), calls };
}));
await b.close();
