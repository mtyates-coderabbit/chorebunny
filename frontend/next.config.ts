import type { NextConfig } from "next";

const serviceWorkerHeaders = [
  { key: "Content-Type", value: "application/javascript; charset=utf-8" },
  { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  async headers() {
    return [
      { source: "/sw.js", headers: serviceWorkerHeaders },
      { source: "/sw-routing.js", headers: serviceWorkerHeaders },
    ];
  },
};

export default nextConfig;
