import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type PluginOption } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(async ({ command }) => {
  const plugins: PluginOption[] = [
    tailwindcss(),
    tanstackStart({
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      server: { entry: "server" },
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
    }),
  ];
  if (command === "build") {
    // Build-only: bundle the server with nitro. Default preset is node-server,
    // the only preset that can host the SQLite (node:sqlite) data layer.
    // Cloudflare Workers cannot provide node:sqlite, so NITRO_PRESET=cloudflare-module
    // is explicitly unsupported and yields a non-functional bundle.
    const { nitro } = await import("nitro/vite");
    plugins.push(nitro({ defaultPreset: process.env["NITRO_PRESET"] ?? "node-server" }));
  }
  plugins.push(viteReact());

  return {
    // Loopback by default, so the dev server is not exposed to the LAN.
    // Set VITE_DEV_HOST=:: (or 0.0.0.0) to expose it on the network deliberately.
    server: {
      host: process.env["VITE_DEV_HOST"] ?? "127.0.0.1",
      port: 8080,
      watch: {
        // Generated/report artifacts are not application sources. Ignoring
        // them prevents writes (coverage reports, SQLite DB, build output,
        // logs) from triggering page reloads for pages such as
        // coverage/lcov-report/src/routes/**/*.html.
        ignored: [
          "**/coverage/**",
          "**/data/**",
          "**/.output/**",
          "**/.wrangler/**",
          "**/.playwright-cli/**",
          "**/__pycache__/**",
          "**/*.log",
        ],
      },
    },
    resolve: {
      // Vite 8 resolves tsconfig `paths` natively via resolve.tsconfigPaths.
      tsconfigPaths: true,
      alias: { "@": path.join(rootDir, "src") },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
    },
    plugins,
  };
});
