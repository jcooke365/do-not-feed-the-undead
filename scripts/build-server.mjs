import { build } from 'esbuild';
await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: 'dist/server/index.js',
  packages: 'external',
  logLevel: 'info',
});
