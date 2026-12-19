import process from "node:process";
import { buildSecurityHeaders } from "../../packages/security-headers/index.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async headers() {
    const isProduction = process.env.NODE_ENV === "production";
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({
          allowUnsafeEval: !isProduction,
          enableHsts: isProduction,
          scriptSrc: [
            "https://www.googletagmanager.com",
            "https://connect.facebook.net",
          ],
          frameSrc: [
            "https://www.instagram.com",
            "https://comiks-the-gathering.vercel.app",
            "https://endeavorhomesnw.com",
            "https://www.cherryontoptherapyandcoaching.com",
            "https://dl-robinson-exp-realty.vercel.app",
            "https://www.velocitylandscapes.com",
            "https://pachnw-athomeoasis.com",
            "https://vernstransmissionservice.com",
            "https://1stchoicejunkhauling.com",
            "https://www.mendexglassrepair.com",
            "https://daniel-koens-real-estate.vercel.app",
          ],
          upgradeInsecureRequests: isProduction,
        }),
      },
    ];
  },
};

export default nextConfig;
