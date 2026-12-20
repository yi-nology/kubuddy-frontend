import type { Options, ResultPromise } from 'execa';

import { execa, parseCommandString } from 'execa';

/**
 * 以参数数组方式执行命令字符串（不经过 shell，glob 原样传给目标程序展开）。
 * execa v10 移除了 execaCommand，这里用其官方 parseCommandString 保持原语义。
 */
function execaCommand(command: string, options?: Options): ResultPromise {
  const [file, ...args] = parseCommandString(command);
  if (!file) {
    throw new TypeError('The command must not be empty.');
  }
  return execa(file, args, options);
}

export { execaCommand };
