import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

// keepNames reproduces Wrangler's helper injection. Optionally verify the exact
// artifact emitted by `wrangler deploy --dry-run` instead of the local bundle.
const source = process.env.ACCOUNT_WORKER_BUNDLE
  ? await readFile(process.env.ACCOUNT_WORKER_BUNDLE, 'utf8')
  : (await build({
    absWorkingDir: fileURLToPath(new URL('../..', import.meta.url)),
    entryPoints: ['./src/worker.mjs'], tsconfigRaw: {}, bundle: true,
    keepNames: true, platform: 'neutral', format: 'esm', write: false,
  })).outputFiles[0].text;

export const { createWorker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
