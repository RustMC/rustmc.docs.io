// Lists every other site a page talks to, and how much it loads: node others.mjs URL [path ...]
// Why: visitors' addresses should reach nobody but the host of this site.
import { chromium, chrome } from "./chrome.mjs";
const [url, ...paths] = process.argv.slice(2), own = new URL(url).origin;
const b = await chromium.launch({ executablePath: chrome, headless: true, args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
await Promise.all((paths.length ? paths : ["", "docs/", "blog/", "progress/", "download/", "sponsor/", "tester/"]).map(async (path) => {
  const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
  const foreign = new Set();
  let bytes = 0;
  p.on("request", (r) => { const u = new URL(r.url()); if (u.protocol.startsWith("http") && u.origin !== own) foreign.add(u.origin); });
  p.on("response", (r) => { bytes += +(r.headers()["content-length"] ?? 0); if (r.status() >= 400) console.log(path || "home", r.status(), r.url()); });
  await p.goto(url + path);
  await p.waitForTimeout(8000);
  console.log((path || "home").padEnd(10), "other sites:", [...foreign].join(" ") || "none", `, ${(bytes / 1e6).toFixed(1)} MB`);
}));
await b.close();
