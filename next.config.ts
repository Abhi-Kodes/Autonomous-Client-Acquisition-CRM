import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["node:sqlite", "pg", "nodemailer", "imapflow", "exceljs", "node-cron"],
};

export default nextConfig;
