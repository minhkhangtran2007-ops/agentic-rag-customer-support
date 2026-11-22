import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* Tùy chọn cấu hình tại đây */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
