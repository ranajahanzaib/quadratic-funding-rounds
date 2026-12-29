import type { NextConfig } from "next";
const config: NextConfig = {
  distDir: process.env.QF_E2E_PORT ? ".next-e2e" : ".next",
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@qf/matching-engine", "@qf/ui"],
  webpack(config) {
    config.watchOptions = {
      ignored: [
        "**/node_modules/**",
        "**/contracts/**",
        "**/.git/**",
        "**/lib/forge-std/**",
      ],
    };
    return config;
  },
};
export default config;
