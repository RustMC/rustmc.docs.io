// Moves the pointer left and right over a page head and keeps both pictures: node depth.mjs BASE OUTDIR page/
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [base, dir, ...pages] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
await Promise.all(pages.map(async (page) => {
  const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
  p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(page, m.text().slice(0, 300)));
  p.on("pageerror", (e) => console.log(page, e.message));
  await p.goto(base + page);
  for (const [n, x, y] of [["l", 5, 690], ["r", 1195, 10]]) {
    for (let i = 0; i < 12; i++) { await p.mouse.move(x, y + (i % 2)); await p.waitForTimeout(110); }
    await p.screenshot({ path: `${dir}/z-${page.replace("/", "")}-${n}.png` });
  }
  console.log(page, "shown:", await p.evaluate(() => document.querySelector("canvas.back")?.classList.contains("on")));
}));
await b.close();
