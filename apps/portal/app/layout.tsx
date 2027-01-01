import type { Metadata } from "next";
import { Barlow_Condensed, DM_Sans } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "./workspace-design.css";
import "./workspace-polish.css";
import "./regular-workspace.css";
import "./original-button-polish.css";
import "./workspace-accent-coherence.css";
import "./workspace-glass.css";
import "./endeavor-portal.css";
import "./daily-workspace.css";
import "./daily-operations.css";
import "./daily-contacts.css";
import "./daily-finance.css";
import "./daily-glass.css";
import PortalBrowserStorage from "./providers";
import PreserveSamePathScroll from "./_components/preserve-same-path-scroll";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: {
    default: "TieGui Portal",
    template: "%s | TieGui Portal",
  },
  description:
    "TieGui operations workspace for leads, operational jobs, estimates, messaging, invoicing, and field workflows.",
};

const THEME_INIT_SCRIPT = `
(() => {
  try {
    const storageKey = "tiegui-theme";
    let stored = null;
    try { stored = window.localStorage.getItem(storageKey); } catch (_storageError) {}
    const preference =
      stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
    const resolved =
      preference === "system"
        ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
        : preference;
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    root.classList.toggle("dark", resolved === "dark");
  } catch (_error) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        className={`${dmSans.variable} ${barlowCondensed.variable} ${geistMono.variable}`}
      >
        <div role="note" style={{background:"#744b06",color:"white",textAlign:"center",fontWeight:700,padding:"8px",fontSize:13}}>STAGING • TEST DATA ONLY • MESSAGES SIMULATED / NO EXTERNAL DELIVERY</div>
        <PortalBrowserStorage />
        <PreserveSamePathScroll />
        {children}
      </body>
    </html>
  );
}
