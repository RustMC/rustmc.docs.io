// Takes the still picture that stands in until the 3D world is ready.
// node poster.mjs URL OUT.png
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
const b = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, colorScheme: "light" });
await p.goto(process.argv[2]);
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
await p.waitForTimeout(1500);
await p.addStyleTag({ content: "main, .bar, .depth, .loading { visibility: hidden !important }" });
// The pace keeper lowers the resolution on slow machines; not for this one.
await p.evaluate(() => { const e = window.engine; e.pace = () => {}; e.scale = 1; e.resize(); });
// Long enough for the gather pass to fill in every pixel.
await p.waitForTimeout(2500);
await p.screenshot({ path: process.argv[3] });
await b.close();
