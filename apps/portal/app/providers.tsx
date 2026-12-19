"use client";

import { useEffect } from "react";

export default function PortalBrowserStorage() {
  useEffect(() => {
    // Registration can be blocked by privacy settings or an embedded browser.
    // Live requests and sign-in must still work when storage is unavailable.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      try {
        void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
      } catch {
        // Reading navigator.serviceWorker can itself throw in a restricted context.
      }
    }

    // Prior versions persisted a single query cache for every browser user.
    // Do not touch the separate offline mutation store.
    try {
      window.indexedDB?.deleteDatabase("tiegui-react-query-v1");
    } catch {
      // Some private browser modes prohibit IndexedDB access.
    }
  }, []);
  return null;
}
