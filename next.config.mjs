import { randomUUID } from "node:crypto";

// One value per build. It names the service worker's cache and version (see public/sw.js and the registrar), so a new
// deploy gets a new worker and an unchanged build keeps the same one. This file is evaluated more than once per build,
// so the value is set on the environment once and the later evaluations keep it. VYOM_SW_VERSION overrides it.
process.env.VYOM_SW_VERSION ||= randomUUID().slice(0, 8);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Dev only: lets hot reload work through a cloudflared quick tunnel, whose hostname changes every run.
  allowedDevOrigins: ["*.trycloudflare.com"],
  env: { VYOM_SW_VERSION: process.env.VYOM_SW_VERSION },
  async headers() {
    // The browser checks sw.js for updates; a long cache here would keep an old worker alive.
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }];
  },
};

export default nextConfig;
