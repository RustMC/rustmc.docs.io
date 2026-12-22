// The two sets of texts: docs come from the RustMC repository (written by
// pipeline/content.mjs, so edit them there), blog posts live here.
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

/** File names are the addresses, dots included. */
const generateId = ({ entry }: { entry: string }) => entry.replace(/\.md$/, "");
const docs = defineCollection({
  loader: glob({ pattern: "*.md", generateId, base: "./src/content/docs" }),
  schema: z.object({ title: z.string(), description: z.string(), order: z.number(), source: z.string(), group: z.string(), changed: z.string() }),
});
const blog = defineCollection({
  loader: glob({ pattern: "*.md", generateId, base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(), description: z.string(), date: z.coerce.date(), tags: z.array(z.string()),
    cover: z.string().optional(), cover_alt: z.string().optional(), cover_caption: z.string().optional(),
  }),
});
export const collections = { docs, blog };
