import type { Metadata } from "next";

// Keep the install identity stable across languages, users and workspaces.
export const homeScreenMetadata: Metadata = {
  applicationName: "TieGui",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "TieGui", statusBarStyle: "default" },
  icons: { apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }] },
};
