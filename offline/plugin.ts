import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

/** Writes sw.js with the list of every file this build needs offline. */
export function offline(): Plugin {
  let publicDir = '';
  return {
    name: 'calibrachess-offline',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256');
        const files = ['/index.html'];
        for (const [name, output] of Object.entries(bundle)) {
          if (name.endsWith('.map')) continue;
          hash.update(name).update(output.type === 'chunk' ? output.code : output.source);
          if (name !== 'index.html') files.push(`/${name}`);
        }
        for (const path of filesUnder(publicDir)) {
          hash.update(readFileSync(path));
          files.push(`/${relative(publicDir, path).replaceAll('\\', '/')}`);
        }
        const template = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8');
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template
            .replace('__VERSION__', hash.digest('hex').slice(0, 12))
            .replace('__FILES__', JSON.stringify(files.sort())),
        });
      },
    },
  };
}
