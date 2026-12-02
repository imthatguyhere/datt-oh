import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Dev-server host set by the Tauri CLI when developing for a remote device (e.g. a phone); unset
 * on a normal desktop run, in which case HMR uses the default settings.
 */
const host = process.env.TAURI_DEV_HOST;

/**
 * Vite configuration (see https://vite.dev/config/): React and Tailwind v4 plugins, plus the
 * fixed dev-server port 1420 that `devUrl` in `src-tauri/tauri.conf.json` points at.
 */
export default defineConfig(async () => ({
  plugins: [react(), tailwindcss()],
  //=-- Vite options tailored for Tauri development.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
