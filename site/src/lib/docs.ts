/** The docs in reading order, grouped the way the menu shows them. */
import { type CollectionEntry, getCollection } from "astro:content";

export type Doc = CollectionEntry<"docs">;
export async function docGroups(): Promise<{ name: string; docs: Doc[] }[]> {
  const all = (await getCollection("docs")).sort((a, b) => a.data.order - b.data.order);
  const names = [...new Set(all.map((d) => d.data.group))];
  return names.map((name) => ({ name, docs: all.filter((d) => d.data.group === name) }));
}
