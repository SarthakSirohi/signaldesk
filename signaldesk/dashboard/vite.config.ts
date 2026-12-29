import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = "http://localhost:8010";

export default defineConfig({
  // Relative, so that the recorded demo also works in a subfolder, such as on GitHub Pages.
  base: "./",
  plugins: [react()],
  server: {
    // While developing, the API runs separately.
    proxy: { "/incidents": API, "/tickets": API, "/stats": API, "/health": API },
  },
});
