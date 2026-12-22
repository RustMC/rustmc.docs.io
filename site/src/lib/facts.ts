/*
 * What the pages say about themselves to search engines, in the words of schema.org.
 *
 * Why: other things are called RustMC too, among them a research tool and game
 * servers. These facts tell a search engine which one lives here. Only facts a
 * visitor can also read on the pages belong in them.
 */
import type { CollectionEntry } from "astro:content";
import release from "../data/release.json";
import { LINKS, VERSION, at } from "./site";

export const ABOUT = "RustMC is a free, open source Minecraft server written from scratch in the Rust language, for Java Edition 26.3. Download it, or walk around in a world it made.";

const full = (path: string, site: URL) => new URL(at(path), site).href;
const maker = (site: URL) => ({ "@type": "Organization", "@id": full("#rustmc", site), name: "RustMC", url: full("", site), logo: full("icon.png", site), sameAs: [LINKS.group, LINKS.repo, LINKS.discord] });

/** The site, the project and the program, for the start page. */
export const homeFacts = (site: URL) => [
  { "@type": "WebSite", "@id": full("#site", site), name: "RustMC", alternateName: ["RustMC server", site.host], url: full("", site), description: ABOUT, inLanguage: "en", publisher: { "@id": full("#rustmc", site) } },
  maker(site),
  {
    "@type": "SoftwareApplication", name: "RustMC", description: ABOUT, url: full("", site), image: full("views/share.webp", site),
    applicationCategory: "GameApplication", operatingSystem: "Linux, Windows", softwareVersion: VERSION, dateModified: release.date,
    downloadUrl: full("download/", site), license: "https://www.apache.org/licenses/LICENSE-2.0", offers: { "@type": "Offer", price: 0, priceCurrency: "USD" }, publisher: { "@id": full("#rustmc", site) },
  },
];

export const postFacts = (post: CollectionEntry<"blog">, site: URL) => [{
  "@type": "BlogPosting", headline: post.data.title, description: post.data.description, datePublished: post.data.date.toISOString(),
  image: full(post.data.cover ?? "views/share.webp", site), mainEntityOfPage: full(`blog/${post.id}/`, site), author: maker(site), publisher: maker(site),
}];

/** Where a page is: names and addresses from the start page down. */
export const trail = (steps: [name: string, path: string][], site: URL) => [{
  "@type": "BreadcrumbList",
  itemListElement: [["RustMC", ""], ...steps].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: full(path, site) })),
}];
