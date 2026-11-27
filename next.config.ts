import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: [
    "ws",
    "bcryptjs",
    "pdf-parse",
    "pdfjs-dist",
    "@napi-rs/canvas",
  ],
};

export default nextConfig;
