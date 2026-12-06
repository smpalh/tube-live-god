import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
const headerTemplate = readFileSync(resolve(__dirname, 'src/userscript-header.txt'), 'utf8');
const userscriptBanner = `${headerTemplate.replaceAll('{{VERSION}}', pkg.version).trimEnd()}\n`;

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'es2022',
    minify: false,
    cssCodeSplit: false,
    rolldownOptions: {
      input: resolve(__dirname, 'src/index.js'),
      output: {
        format: 'iife',
        entryFileNames: 'youtube-flow-chat.user.js',
        banner: userscriptBanner,
      },
    },
  },

  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
  },

  lint: {
    ignorePatterns: ['dist/**'],
    env: {
      browser: true,
      es2024: true,
    },
    globals: {
      unsafeWindow: 'readonly',
      GM_getValue: 'readonly',
      GM_setValue: 'readonly',
      GM_addValueChangeListener: 'readonly',
      GM_xmlhttpRequest: 'readonly',
    },
  },

  fmt: {
    singleQuote: true,
    semi: true,
    printWidth: 100,
    ignorePatterns: ['dist/**'],
  },
});
