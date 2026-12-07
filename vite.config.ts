import { defineConfig } from 'vite';

const d = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;

// Relative base so the build works on GitHub Pages under /warhost/.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 }, // three.js alone is ~600 kB
  define: { __BUILD__: JSON.stringify(stamp) },
});
