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
    // Build-only: bundle the server with nitro. Default preset is Cloudflare
    // Workers, which cannot host the SQLite data layer — for a Node host with a
    // real filesystem set NITRO_PRESET=node-server (see README deploy section).
    const { nitro } = await import("nitro/vite");
    plugins.push(nitro({ defaultPreset: process.env.NITRO_PRESET ?? "cloudflare-module" }));
  }
  plugins.push(viteReact());

  return {
    server: { host: "::", port: 8080 },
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
