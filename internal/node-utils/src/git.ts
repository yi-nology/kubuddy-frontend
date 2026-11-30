import path from 'node:path';

import { execa } from 'execa';

/**
 * 把文件加入暂存区。
 *
 * 上游这里转发了 `@changesets/git` 的 `add`；KuBuddy 已退役 changesets
 * （版本号真相源改为 git tag），但 `git add` 本身仍被 vsh 的
 * `code-workspace` 命令用到 —— 这里用 8 行本地实现替掉整个依赖。
 */
async function add(files: string | string[], cwd: string): Promise<void> {
  const list = Array.isArray(files) ? files : [files];
  if (list.length === 0) {
    return;
  }
  await execa('git', ['add', '--', ...list], { cwd });
}

/**
 * 获取暂存区文件
 */
async function getStagedFiles(): Promise<string[]> {
  try {
    const { stdout } = await execa('git', [
      '-c',
      'submodule.recurse=false',
      'diff',
      '--staged',
      '--diff-filter=ACMR',
      '--name-only',
      '--ignore-submodules',
      '-z',
    ]);

    let changedList = stdout ? stdout.replace(/\0$/, '').split('\0') : [];
    changedList = changedList.map((item) => path.resolve(process.cwd(), item));
    const changedSet = new Set(changedList);
    changedSet.delete('');
    return [...changedSet];
  } catch (error) {
    console.error('Failed to get staged files:', error);
    return [];
  }
}

export { add, getStagedFiles };
