import type { MetadataRoute } from "next";

/** Zodat Homebase op het beginscherm van een telefoon kan (R23). Op een iPhone kan pushen alleen zo. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Homebase",
    short_name: "Homebase",
    description: "Werkplek voor plannen, notuleren en ideeën uitwerken bij EXIT Toys",
    lang: "nl",
    start_url: "/overzicht",
    scope: "/",
    display: "standalone",
    background_color: "#f6f8f2",
    theme_color: "#f6f8f2",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
