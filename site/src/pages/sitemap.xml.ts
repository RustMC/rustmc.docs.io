/** Every page a search engine should know, with the day it last changed where that is known. */
import { getCollection } from "astro:content";
import type { APIContext } from "astro";
import release from "../data/release.json";
import { at } from "../lib/site";

export async function GET({ site }: APIContext) {
  // The pages with a file of their own; texts with a [slug] follow below.
  const own = Object.keys(import.meta.glob("./**/index.astro")).map((file) => file.slice(2).replace("index.astro", ""));
  const days = new Map<string, string | undefined>(own.sort().map((path) => [path, undefined]));
  days.set("download/", release.date);
  for (const doc of await getCollection("docs")) days.set(`docs/${doc.id}/`, doc.data.changed);
  for (const post of await getCollection("blog")) days.set(`blog/${post.id}/`, post.data.date.toISOString().slice(0, 10));
  const pages = [...days].map(([path, day]) => `  <url><loc>${new URL(at(path), site).href}</loc>${day ? `<lastmod>${day}</lastmod>` : ""}</url>`);
  return new Response(`<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.join("\n")}
</urlset>
`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
