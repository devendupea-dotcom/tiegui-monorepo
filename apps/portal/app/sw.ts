/// <reference lib="webworker" />
/// <reference types="@serwist/next/typings" />

import { Serwist } from "serwist";
import { markWebPushRead, openWebPush, showWebPush } from "../lib/web-push-display";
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

self.addEventListener("push", (event) => {
  event.waitUntil(showWebPush(self.registration, event.data));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openWebPush(self.clients, self.location.origin, event.notification.data));
  event.waitUntil(markWebPushRead(event.notification.data, (url, init) => fetch(url, init)));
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
