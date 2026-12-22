// What a visitor on a slow connection sees: node slow.mjs URL OUTDIR
// Point it at a slow server: python3 tools/serve.py site/dist 4404 / 90
// (Chrome can pretend a slow line itself, but does not slow down workers alike.)
// Why: some servers of the host answer that slowly, and the world is the largest file.
import { chromium, chrome } from "./chrome.mjs";
const [url, dir] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: chrome, headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
p.on("pageerror", (e) => console.log("[pageerror]", e.message));
const start = Date.now(), at = () => ((Date.now() - start) / 1000).toFixed(1) + " s";
await p.goto(url, { waitUntil: "commit" });
await p.waitForFunction(() => document.querySelector("h1"), null, { timeout: 30000 }); console.log("text after", at());
for (const s of [4, 12, 25]) {
  await p.waitForTimeout(Math.max(0, s * 1000 - (Date.now() - start)));
  await p.screenshot({ path: `${dir}/slow${s}.png` });
  console.log(at(), await p.evaluate(() => document.getElementById("loading")?.innerText.replace(/\s+/g, " ")));
}
await p.waitForSelector("#loading.over", { state: "attached", timeout: 60000 }).then(() => console.log("world after", at()), () => console.log("no world after", at()));
await b.close();
