import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const headerTemplate = readFileSync(resolve(rootDir, 'src/userscript-header.txt'), 'utf8');
const banner = headerTemplate.replaceAll('{{VERSION}}', pkg.version).trimEnd();

const isWatch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: [resolve(rootDir, 'src/index.js')],
  outfile: resolve(rootDir, 'youtube-flow-chat.user.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  charset: 'utf8',
  minify: false,
  loader: {
    '.css': 'text',
  },
  banner: {
    js: `${banner}\n`,
  },
};

if (isWatch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('[build] Watching src/ -> youtube-flow-chat.user.js ...');
} else {
  await esbuild.build(buildOptions);
  console.log(`[build] Built youtube-flow-chat.user.js (v${pkg.version})`);
}
