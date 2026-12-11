import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdf-parse e o canvas dele rodam como pacotes externos no servidor (Vercel)
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas"],
};

export default nextConfig;
