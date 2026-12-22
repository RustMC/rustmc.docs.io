// Takes the still picture that stands in until the 3D world is ready.
// node poster.mjs URL OUT.png [WIDTHxHEIGHT]     phones get an upright one: 430x932
import { chromium, chrome } from "./chrome.mjs";
const b = await chromium.launch({ executablePath: chrome, headless: true, args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const [width, height] = (process.argv[4] ?? "1920x1080").split("x").map(Number);
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: width < height ? 2 : 1, colorScheme: "light" });
await p.goto(process.argv[2].replace(/#.*/, "") + "#debug"); // makes window.engine available
await p.waitForSelector("#loading.over", { state: "attached", timeout: 25000 });
await p.waitForTimeout(1500);
await p.addStyleTag({ content: "main, .bar, .depth, .loading { visibility: hidden !important }" });
// The pace keeper lowers the resolution on slow machines; not for this one.
await p.evaluate(() => { const e = window.engine; e.pace = () => {}; e.level = 0; e.quality.maxScale = 2; e.resize(); });
// Long enough for the gather pass to fill in every pixel.
await p.waitForTimeout(2500);
await p.screenshot({ path: process.argv[3] });
await b.close();
