// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { fileURLToPath } from 'node:url';
import { diffdevilSyntax } from './src/lib/shiki-theme.ts';
import searchIndex from './search-index.mjs';
import { origins } from './public-origins.mjs';
import { engineAliases } from './engine-aliases.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const nodeEngine = { resolve: { external: ['@wolfsblvt/diffdevil'] } };
const browserBuiltins = {
  'node:crypto': fileURLToPath(new URL('./src/shims/node-crypto.mjs', import.meta.url)),
  'node:util': fileURLToPath(new URL('./src/shims/node-util.mjs', import.meta.url)),
};
const browserBuiltinsPlugin = {
  name: 'diffdevil-browser-builtins',
  resolveId: id => Object.hasOwn(browserBuiltins, id) ? browserBuiltins[id] : null,
};

export default defineConfig({
  site: process.env.DIFFDEVIL_SITE_ORIGIN ?? origins.site,
  output: 'static',
  trailingSlash: 'always',
  server: { host: '127.0.0.1' },
  outDir: fileURLToPath(new URL('../../artifacts/website/dist', import.meta.url)),
  integrations: [
    react(),
    searchIndex(),
  ],
  markdown: { shikiConfig: { theme: diffdevilSyntax } },
  vite: {
    resolve: { alias: engineAliases },
    environments: {
      client: {
        // The dev prebundle converts the engine's CommonJS validators for the browser.
        optimizeDeps: {
          include: ['@wolfsblvt/diffdevil/core', '@wolfsblvt/diffdevil/policy', '@wolfsblvt/diffdevil/format'],
          rolldownOptions: { plugins: [browserBuiltinsPlugin] },
        },
      },
      // The public Node entry loads its compiled CommonJS validators natively.
      ssr: nodeEngine,
      astro: nodeEngine,
    },
    plugins: [{
      ...browserBuiltinsPlugin,
      enforce: 'pre',
      applyToEnvironment: environment => environment.config.consumer === 'client',
    }],
    server: { fs: { allow: [repositoryRoot] } },
    build: { commonjsOptions: { include: [/node_modules/, /dist[\\/]lib[\\/]validation/] }, chunkSizeWarningLimit: 900 },
  },
});
