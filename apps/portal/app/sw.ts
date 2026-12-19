/// <reference lib="webworker" />
/// <reference types="@serwist/next/typings" />

import { Serwist } from "serwist";
import { isPublicBuildAsset, purgeLegacyPortalCaches } from "../lib/service-worker-cache-policy";

declare global {
  interface ServiceWorkerGlobalScope {
    __SW_MANIFEST: Array<string | { url: string; revision?: string | null }>;
  }
}

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("activate", (event) => {
  event.waitUntil(purgeLegacyPortalCaches(self.caches));
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST.filter((entry) =>
    isPublicBuildAsset(typeof entry === "string" ? entry : entry.url, self.location.origin),
  ),
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
});

serwist.addEventListeners();
