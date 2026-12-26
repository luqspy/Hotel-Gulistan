import type { NextConfig } from "next";

const pay = "https://*.razorpay.com";
const robots = "https://challenges.cloudflare.com"; // The check on the booking page
const maps = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ? " https://*.googleapis.com https://*.gstatic.com https://*.google.com" : "";

// Browsers refuse anything from other sites. Next.js needs its own inline scripts, hence 'unsafe-inline'.
const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${pay} ${robots}${maps}${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  `style-src 'self' 'unsafe-inline'${maps}`,
  `img-src 'self' data: blob: ${pay}${maps}`,
  `font-src 'self' data:${maps}`,
  `connect-src 'self' ${pay}${maps}`,
  `frame-src ${pay} ${robots}${maps}`,
  `form-action 'self' ${pay}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pdfkit", "sharp"],
  // Room photos are made smaller in the browser first, but may still be over the usual 1 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  poweredByHeader: false,
  images: { formats: ["image/avif", "image/webp"] },
  async redirects() {
    return [{ source: "/book", destination: "/rooms", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: policy },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default config;
