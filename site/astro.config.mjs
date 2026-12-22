// The site is built to plain files. SITE_ORIGIN and SITE_BASE say where it is served; the
// workflow takes both from the repository's Pages settings.
import { defineConfig } from "astro/config";

export default defineConfig({
  // Until a new domain has its certificate GitHub gives its address as http; the site is always https.
  site: (process.env.SITE_ORIGIN ?? "https://rustmc.github.io").replace(/^http:/, "https:"),
  // Local runs are served from "/".
  base: process.env.SITE_BASE ?? "/",
  trailingSlash: "always",
  devToolbar: { enabled: false },
  markdown: { shikiConfig: { theme: "github-light" } },
  vite: { worker: { format: "es" }, build: { chunkSizeWarningLimit: 900 } },
});
