import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

const rootDir = dirname(fileURLToPath(import.meta.url));
const loadingAssets = ['default-loading-antd.html', 'default-loading.html'];

export default defineConfig({
  clean: true,
  deps: {
    // tsdown 0.23 起 skipNodeModulesBundle 已废弃且不再生效：CJS 依赖
    // （sass-embedded / postcss …）会被内联进产物。sass-embedded 被内联后，
    // 包里的 NodePackageImporter 与运行时是两个类 ⇒ instanceof 认不出 ⇒
    // 被当 legacy importer 调 findFileUrl ⇒ TypeError（所有 .scss 的 @use 全炸）。
    // 用 0.23 的新口径 neverBundle:true 保持「依赖一律外置」。
    neverBundle: true,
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
