/** Links, names and the released version, used on more than one page. */
import release from "../data/release.json";

/** "v0.3.0-mc26.3" is version 0.3.0. */
export const VERSION = release.tag.replace(/^v/, "").split("-")[0];
export const LINKS = {
  group: "https://github.com/RustMC",
  repo: "https://github.com/RustMC/RustMC",
  site: "https://github.com/RustMC/rustmc.docs.io",
  releases: "https://github.com/RustMC/RustMC/releases",
  issues: "https://github.com/RustMC/RustMC/issues",
  discord: "https://discord.gg/8h6gsAFHTP",
  sponsor: "https://github.com/sponsors/neonjava",
  eula: "https://aka.ms/MinecraftEULA",
};
/** An address on this site, also when it is served from a sub-folder. */
export const at = (path = "") => import.meta.env.BASE_URL.replace(/\/?$/, "/") + path;
export const day = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
