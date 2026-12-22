/** The blog as an Atom feed. */
import { getCollection } from "astro:content";
import type { APIContext } from "astro";
import { at } from "../../lib/site";

const safe = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET({ site }: APIContext) {
  const posts = (await getCollection("blog")).sort((a, b) => +b.data.date - +a.data.date);
  const url = (path: string) => new URL(at(path), site).href;
  const entries = posts.map((p) => `  <entry>
    <title>${safe(p.data.title)}</title>
    <link href="${url(`blog/${p.id}/`)}"/>
    <id>${url(`blog/${p.id}/`)}</id>
    <updated>${p.data.date.toISOString()}</updated>
    <summary>${safe(p.data.description)}</summary>
  </entry>`);
  return new Response(`<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>RustMC blog</title>
  <link href="${url("blog/")}"/>
  <link rel="self" href="${url("blog/atom.xml")}"/>
  <id>${url("blog/")}</id>
  <author><name>RustMC</name></author>
  <updated>${posts[0].data.date.toISOString()}</updated>
${entries.join("\n")}
</feed>
`, { headers: { "Content-Type": "application/atom+xml; charset=utf-8" } });
}
