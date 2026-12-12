import { defineConfig } from 'vite';
import { comparisonPlugin } from './scripts/comparison-plugin.mjs';

export default defineConfig({
  plugins: [comparisonPlugin()],
  esbuild: { jsx: 'automatic' },
});
