/// <reference lib="webworker" />
/// <reference types="@serwist/next/typings" />

import { Serwist } from "serwist";

declare global {
  interface ServiceWorkerGlobalScope {
    __SW_MANIFEST: Array<string | { url: string; revision?: string | null }>;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Only versioned build assets are shared across accounts on this device.
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST.filter((entry) => {
    const url = new URL(typeof entry === "string" ? entry : entry.url, self.location.origin);
    return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
  }),
  skipWaiting: true,
  clientsClaim: true,
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([
    self.caches.delete("app-shell-v1"),
    self.caches.delete("calendar-data-v1"),
  ]));
});

serwist.addEventListeners();
