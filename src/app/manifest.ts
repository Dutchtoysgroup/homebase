import type { MetadataRoute } from "next";

/** Zodat Homebase op het beginscherm van een telefoon kan (R23). Op een iPhone kan pushen alleen zo. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Homebase",
    short_name: "Homebase",
    description: "Werkplek voor plannen, notuleren en ideeën uitwerken bij EXIT Toys",
    lang: "nl",
    start_url: "/mijn-werk",
    scope: "/",
    display: "standalone",
    background_color: "#f6f8f2",
    theme_color: "#f6f8f2",
    // Lang drukken op het icoon (MOB-5): meteen vastleggen of naar de Inbox.
    shortcuts: [
      { name: "Vastleggen", url: "/vastleggen", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Inbox", url: "/inbox", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
    // Delen vanuit een ander programma (Android): de tekst staat klaar in Snel vastleggen; bewaren doe je zelf.
    share_target: { action: "/vastleggen", method: "GET", enctype: "application/x-www-form-urlencoded", params: { title: "title", text: "text", url: "url" } },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
