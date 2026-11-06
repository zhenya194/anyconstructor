// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import type { ConfigEnv, UserConfig } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const lovableConfig = defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});

export default async (env: ConfigEnv): Promise<UserConfig> => {
  const config = await lovableConfig(env);
  // Vite 8 resolves tsconfig `paths` natively via resolve.tsconfigPaths. The Lovable preset still
  // injects vite-tsconfig-paths (its dynamic import needs the package installed), so drop that
  // plugin here to avoid Vite's deprecation warning and rely on the built-in resolver instead.
  config.plugins = (config.plugins ?? []).filter(
    (p) =>
      typeof p !== "object" || p === null || !("name" in p) || p.name !== "vite-tsconfig-paths",
  );
  config.resolve = { ...config.resolve, tsconfigPaths: true };
  return config;
};
