import type { MetadataRoute } from "next";

/** Web app manifest that makes ChoreBunny installable as a standalone home-screen app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ChoreBunny",
    short_name: "ChoreBunny",
    description: "Morning and evening chore routines for kids.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#FFF8F0",
    theme_color: "#F97316",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
