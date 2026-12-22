/** Search engines may read everything; this says where the list of pages is. */
import type { APIContext } from "astro";
import { at } from "../lib/site";

export const GET = ({ site }: APIContext) => new Response(`User-agent: *
Allow: /

Sitemap: ${new URL(at("sitemap.xml"), site).href}
`);
