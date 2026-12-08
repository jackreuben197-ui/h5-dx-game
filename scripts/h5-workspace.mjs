import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Dev and release share the independent H5 checkout; never fall back to a copied source tree. */
export function resolveH5Workspace(mxRoot, requestedRoot = process.env.MX_H5_ROOT) {
  const shell = resolve(mxRoot, requestedRoot || '../h5-game');
  if (!existsSync(resolve(shell, 'node_modules/vite/dist/node/index.js'))) {
    throw new Error(`H5 依赖未安装：${shell}。请在同级独立 h5-game 仓库按锁文件安装依赖，或使用 MX_H5_ROOT 指定已有的 H5 工作区。`);
  }
  return shell;
}
