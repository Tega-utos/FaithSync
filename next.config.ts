import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    qualities: [75, 100],
  },
  allowedDevOrigins: [
    "*.run.app",
    "*.europe-west2.run.app",
    "localhost",
    "127.0.0.1",
  ],
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
