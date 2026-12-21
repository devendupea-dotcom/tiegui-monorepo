import process from "node:process";
import withSerwistInit from "@serwist/next";
import createNextIntlPlugin from "next-intl/plugin";
import { buildSecurityHeaders } from "../../packages/security-headers/index.mjs";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  register: false,
  // The outbox replays on reconnect. A full reload can interrupt that
  // request and discard unsent Quick Add fields, notes and photos.
  reloadOnOnline: false,
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV !== "production",
});
const withNextIntlBase = createNextIntlPlugin("./i18n.ts");

function withNextIntl(nextConfig) {
  const config = withNextIntlBase(nextConfig);

  if (config && typeof config === "object" && "turbopack" in config) {
    delete config.turbopack;
  }

  return config;
}

function isKnownServerInstrumentationWarning(warning) {
  const message = String(warning?.message ?? "");
  const moduleResource = String(
    warning?.module?.resource ?? warning?.module?.userRequest ?? "",
  );
  const dynamicDependencyWarning =
    message.includes(
      "Critical dependency: require function is used in a way in which dependencies cannot be statically extracted",
    ) ||
    message.includes(
      "Critical dependency: the request of a dependency is an expression",
    );

  return (
    dynamicDependencyWarning &&
    (moduleResource.includes("require-in-the-middle") ||
      moduleResource.includes("@opentelemetry/instrumentation") ||
      moduleResource.includes("@prisma/instrumentation"))
  );
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  async rewrites() {
    // Safari can request these directly when saving a page to the Home Screen.
    // Serve our prebuilt, opaque logo at each URL without redirecting the device.
    return [
      "/apple-touch-icon.png",
      "/apple-touch-icon-precomposed.png",
      "/apple-touch-icon-180x180.png",
      "/apple-touch-icon-180x180-precomposed.png",
    ].map((source) => ({ source, destination: "/app-icons/180.png" }));
  },
  async headers() {
    const isProduction = process.env.NODE_ENV === "production";
    const privateHeaders = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({
          allowUnsafeEval: !isProduction,
          allowMicrophone: true,
          enableHsts: isProduction,
          upgradeInsecureRequests: isProduction,
        }),
      },
      ...[
        "app", "portal", "dashboard", "billing", "hq", "admin", "api",
        "track", "estimate", "buyer-project", "invoice-contract",
        "login", "forgot-password", "reset-password", "set-password",
      ].map(
        (segment) => ({ source: `/${segment}/:path*`, headers: privateHeaders }),
      ),
      // Only the dedicated, same-origin text reader needs WebAssembly.
      {
        source: "/scan/reader.js",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
          },
        ],
      },
    ];
  },
  webpack(config, { isServer }) {
    if (isServer) {
      config.ignoreWarnings = [
        ...(config.ignoreWarnings ?? []),
        isKnownServerInstrumentationWarning,
      ];
    }

    return config;
  },
};

export default withSerwist(withNextIntl(nextConfig));
