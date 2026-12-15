import type { NextConfig } from "next";

const config: NextConfig = {
  async redirects() {
    return [
      { source: "/zh", destination: "/", permanent: true },
      { source: "/en", destination: "/", permanent: true },
    ];
  },
};

export default config;
