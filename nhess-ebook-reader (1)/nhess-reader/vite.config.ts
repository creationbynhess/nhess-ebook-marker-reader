import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * GitHub Pages serves a project site from https://<user>.github.io/<repo>/
 * so every asset path must start with "/<repo>/".
 *
 * To change the repository name, edit REPO_NAME below
 * OR set the environment variable VITE_BASE (the GitHub Actions workflow does this automatically).
 */
const REPO_NAME = 'nhess-ebook-marker-reader';

/** After the build, list every output file so the service worker can precache the whole app. */
function swManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'nhess-sw-manifest',
    apply: 'build',
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push(relative(outDir, full).split('\\').join('/'));
        }
      };
      walk(outDir);
      const skip = new Set(['sw.js', 'sw-manifest.json', '404.html']);
      // the OCR engine (about 20 MB) goes in its own cache, so app updates never make people download it again
      const list = files.filter((f) => !skip.has(f) && !f.startsWith('ocr/')).sort();
      const ocr = files.filter((f) => f.startsWith('ocr/')).sort();
      const hash = createHash('sha1');
      for (const f of list) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const oh = createHash('sha1');
      for (const f of ocr) oh.update(f).update(String(statSync(join(outDir, f)).size));
      const ocrVersion = oh.digest('hex').slice(0, 12);
      // stamp the service worker with this release, so browsers notice that a new version exists
      const swPath = join(outDir, 'sw.js');
      writeFileSync(swPath, readFileSync(swPath, 'utf8').replace("'__BUILD__'", `'${version}-${ocrVersion}'`));
      writeFileSync(join(outDir, 'sw-manifest.json'), JSON.stringify({ version, files: list, ocr, ocrVersion }, null, 1));
    },
  };
}

export default defineConfig(({ command }) => {
  const base = process.env.VITE_BASE ?? (command === 'build' ? `/${REPO_NAME}/` : '/');
  return {
    base,
    plugins: [react(), swManifest()],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1500,
    },
  };
});
