#!/usr/bin/env node
/*
 * Reads the newest RustMC release from GitHub, for the Download page.
 *
 * Why: the page shows sizes and checksums, which must be those of the files
 * people really get. If GitHub does not answer, the last known release stays.
 *
 *   node pipeline/release.mjs        GH_TOKEN is optional
 */
import { writeFileSync } from "node:fs";

const headers = { accept: "application/vnd.github+json", "user-agent": "rustmc-website" };
if (process.env.GH_TOKEN) headers.authorization = `Bearer ${process.env.GH_TOKEN}`;
const answer = await fetch("https://api.github.com/repos/RustMC/RustMC/releases/latest", { headers, signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.message }));
if (!answer.ok) {
  console.warn(`release: GitHub said ${answer.status}; keeping the last known release`);
  process.exit(0);
}
const release = await answer.json();
const files = release.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url, sha256: a.digest?.replace("sha256:", "") }));
if (!files.length || files.some((f) => !f.sha256)) throw new Error("a release file has no checksum");
writeFileSync(new URL("../site/src/data/release.json", import.meta.url), JSON.stringify({ tag: release.tag_name, date: release.published_at.slice(0, 10), url: release.html_url, files }, null, 1) + "\n");
console.log(`release: ${release.tag_name}, ${files.length} files`);
