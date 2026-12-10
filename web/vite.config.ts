import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { licenseNotices } from "./license-notices";

// https://vite.dev/config/
export default defineConfig({
  // The fallback base only matters for local dev/preview; CI sets VITE_BASE
  // to /<repo>/. scripts/init_module.py rewrites this "zmk-feature-iqs9151-settings"
  // token (like every other bare repo-name reference) to the real repo name.
  base: process.env.VITE_BASE ?? "/zmk-feature-iqs9151-settings/",
  plugins: [
    react(),
    // licenses.txt: the npm packages in the bundle, then this module's own licence.
    licenseNotices(() => [
      `zmk-feature-iqs9151-settings\n\n${readFileSync("../LICENSE", "utf8").trim()}`,
    ]),
  ],
});
