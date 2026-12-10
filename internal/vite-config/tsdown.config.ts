import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

const rootDir = dirname(fileURLToPath(import.meta.url));
const loadingAssets = ['default-loading-antd.html', 'default-loading.html'];

export default defineConfig({
  clean: true,
  deps: {
    // 这三个包只以**类型**方式被引用，不进打包：否则 rolldown-plugin-dts 会把
    // postcss / typescript 的 CommonJS d.ts 一起打包并报错（tsdown 0.23 实测）。
    neverBundle: ['@kubuddy/node-utils', 'postcss', 'typescript', 'vite'],
    skipNodeModulesBundle: true,
  },
  dts: {
    resolver: 'tsc',
  },
  entry: ['src/index.ts'],
  format: ['esm'],
  hooks: {
    'build:done': async (context) => {
      const outDir = context.options.outDir;
      if (!outDir) {
        return;
      }

      await mkdir(outDir, { recursive: true });

      for (const file of loadingAssets) {
        await cp(
          join(rootDir, 'src/plugins/inject-app-loading', file),
          join(outDir, file),
        );
      }
    },
  },
  outExtensions: () => ({
    dts: '.d.ts',
  }),
});
