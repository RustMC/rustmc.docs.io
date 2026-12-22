// The site is built to plain files; SITE_BASE is the folder it is served under.
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://rustmc.github.io",
  // The base path is set only for a GitHub Pages build; local runs use "/".
  base: process.env.SITE_BASE ?? "/",
  trailingSlash: "always",
  devToolbar: { enabled: false },
  markdown: { shikiConfig: { theme: "github-light" } },
  vite: { worker: { format: "es" }, build: { chunkSizeWarningLimit: 900 } },
});
