import type { Metadata } from "next";
import { Manrope, Space_Grotesk } from "next/font/google";
import { siteCopy } from "../content/siteCopy";
import AnalyticsScripts from "./_components/AnalyticsScripts";
import "./globals.css";

const display = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const sans = Manrope({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://tieguisolutions.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteCopy.seo.defaultTitle,
    template: siteCopy.seo.titleTemplate,
  },
  description: siteCopy.seo.description,
  openGraph: {
    title: siteCopy.seo.defaultTitle,
    description: siteCopy.seo.openGraphDescription,
    url: "/",
    siteName: siteCopy.seo.siteName,
    type: "website",
    images: [
      {
        url: "/brand/tiegui-logo.png",
        width: 1536,
        height: 1024,
        alt: siteCopy.brand.name,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteCopy.seo.defaultTitle,
    description: siteCopy.seo.openGraphDescription,
    images: ["/brand/tiegui-logo.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${sans.variable}`}>
        <AnalyticsScripts />
        {children}
      </body>
    </html>
  );
}
