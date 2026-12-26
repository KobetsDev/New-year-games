import { defineConfig } from "vite";
export default defineConfig({
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/bans.json",
        "**/price-compare.json",
        "**/data/**",
      ],
    },
    proxy: { "/socket.io": { target: "http://localhost:3000", ws: true } },
  },
});
