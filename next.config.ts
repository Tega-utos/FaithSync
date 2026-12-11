import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
