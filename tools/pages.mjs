// Takes a picture of the top of several pages: node pages.mjs BASE OUTDIR WxH "docs/,blog/" [night] [full]
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const [base, dir, size, list, ...flags] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true });
const c = await b.newContext({ viewport: { width, height } });
if (flags.includes("night")) await c.addInitScript(() => localStorage.setItem("sky", "night"));
await Promise.all(list.split(",").map(async (path) => {
  const p = await c.newPage();
  p.on("console", (m) => m.type() === "error" && console.log(path, "[error]", m.text().slice(0, 300)));
  p.on("pageerror", (e) => console.log(path, "[pageerror]", e.message.slice(0, 300)));
  await p.goto(base + path, { waitUntil: "load" });
  await p.waitForTimeout(700);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) console.log(path, "is", over, "px too wide");
  await p.screenshot({ path: `${dir}/${path.replace(/\W+/g, "_") || "home"}${flags.includes("night") ? "night" : ""}.png`, fullPage: flags.includes("full") });
}));
await b.close();
