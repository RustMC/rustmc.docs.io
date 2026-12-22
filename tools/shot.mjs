// Screenshot helper: node shot.mjs URL OUT.png [WxH] [waitMs] [scrollFraction|js:...]
import { chromium, chrome } from "./chrome.mjs";
const [url, out, size = "1440x900", wait = "1500", act = ""] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const b = await chromium.launch({ executablePath: chrome, headless: true,
  args: ["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage({ viewport: { width, height } });
p.on("console", (m) => console.log("[" + m.type() + "]", m.text().slice(0, 600)));
p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 600)));
await p.goto(url, { waitUntil: "load" });
await p.waitForTimeout(+wait);
if (act) console.log("act:", await p.evaluate(act)); await p.waitForTimeout(300);
await p.screenshot({ path: out });
await b.close();
