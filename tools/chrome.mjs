// Finds the Chrome that is installed. Why: the checks run on other machines too,
// and playwright-core brings no browser of its own.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
export const { chromium } = createRequire(new URL("../site/package.json", import.meta.url))("playwright-core");
export const chrome = process.env.CHROME ?? ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!chrome) throw new Error("No Chrome found. Name one: CHROME=/path/to/chrome");
