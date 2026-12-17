import type { NextConfig } from "next";
import { existsSync, readFileSync } from "node:fs";

// Re-rendered editions retain their download names. Version only the cached thumbnails.
const manifest = "public/editions/covers.json";
const covers = existsSync(manifest) ? readFileSync(manifest, "utf8") : "{}";

const config: NextConfig = {
  env: { EDITION_COVERS: covers },
  images: {
    localPatterns: [{ pathname: "**", search: "" }, { pathname: "/editions/*.jpg" }],
  },
  async redirects() {
    return [
      { source: "/zh", destination: "/", permanent: true },
      { source: "/en", destination: "/", permanent: true },
    ];
  },
};

export default config;
