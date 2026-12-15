import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Loaded from node_modules at runtime, not bundled: PGlite resolves its WASM and data
  // files relative to its own package, which bundling breaks on restart.
  // jsdom (with DOMPurify, for SVG uploads) reads its own data files at runtime too.
  // Publishing runs esbuild and Tailwind's compiler, which load native binaries and their own CSS.
  // For hosts that run a Node server: a self-contained folder (`NEXT_OUTPUT=standalone pnpm build`).
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  serverExternalPackages: ["@electric-sql/pglite", "solc", "jsdom", "dompurify", "esbuild", "tailwindcss", "@tailwindcss/oxide", "playwright-core"],
  // Read from disk when publishing, so file tracing can't see them on its own.
  outputFileTracingIncludes: {
    "/api/projects/**/*": ["./public/templates/assets/*.webp", "./src/server/agent/design-templates/files/*.txt"],
    "/api/projects/[id]/publish": ["./publish-runtime.pack.gz"],
    // The share link's preview image (D243) draws with these.
    "/s/**/*": ["./src/fonts/og/*.woff", "./public/brand/logo-192.png"],
  },
  // Crawlers that read only the first HTML get the page's metadata in the <head> instead of streamed (D243).
  // Next's own list, plus Telegram's link-preview bot, which it leaves out.
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|TelegramBot`, "i"),
  partialPrefetching: true,
  // The FUTMinna and Kadpoly hackathons were merged into the main one (D170). Their old links open the
  // matching main page; a shared project link (`?vote=ID`, D169) opens that project on the showcase.
  // Temporary (307), and the query string is passed through.
  async redirects() {
    const campus = ":campus(futminna|kadpoly)";
    return [
      { source: `/hackathon/${campus}`, has: [{ type: "query", key: "vote" }], destination: "/hackathon/projects", permanent: false },
      { source: `/hackathon/${campus}`, destination: "/hackathon", permanent: false },
      { source: `/home/hackathon/${campus}`, destination: "/home/hackathon", permanent: false },
      { source: `/home/hackathon/${campus}/:path*`, destination: "/home/hackathon/:path*", permanent: false },
    ];
  },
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
