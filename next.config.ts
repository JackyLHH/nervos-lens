import type { NextConfig } from "next";
import { existsSync, readFileSync } from "node:fs";

// Re-rendered editions retain their download names. Version only the cached thumbnails.
function editionManifest(name: string) {
  const file = `public/editions/${name}.json`;
  return existsSync(file) ? readFileSync(file, "utf8") : name === "downloads" ? "[]" : "{}";
}

const config: NextConfig = {
  env: {
    EDITION_COVERS: editionManifest("covers"),
    EDITION_DOWNLOADS: editionManifest("downloads"),
    EDITION_DIGEST_LAYOUTS: editionManifest("digest-layouts"),
  },
  images: {
    localPatterns: [{ pathname: "**", search: "" }, { pathname: "/editions/*.jpg" }],
  },
  async redirects() {
    return [
      { source: "/zh", destination: "/", permanent: true },
      { source: "/en", destination: "/", permanent: true },
      // Old shares used a separate homepage edition. Keep posted links usable.
      ...["jpg", "pdf"].map(ext => ({
        source: "/editions/Nervos-Today-:date(\\d{4}-\\d{2}-\\d{2})-home." + ext,
        destination: "/editions/Nervos-Today-:date." + ext,
        permanent: false,
      })),
    ];
  },
};

export default config;
