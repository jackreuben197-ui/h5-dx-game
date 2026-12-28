import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Serialized into both virtual entries. Keep this function self-contained.
export async function tableWarmup(router, isChannelPackageHost, firstPaint, device = globalThis.navigator) {
  await router.isReady();
  // iPadOS can report the desktop Safari platform. Foreground entry still loads on demand.
  if (/iPad|iPhone|iPod/.test(device?.userAgent ?? '') ||
      (device?.platform === 'MacIntel' && device.maxTouchPoints > 1)) return false;
  if (isChannelPackageHost()) {
    if (typeof firstPaint.waitForH5RoutePaint === 'function') {
      await firstPaint.waitForH5RoutePaint(router);
    } else {
      // Older DX hosts expose the mount's double-RAF signal with a hidden-tab timeout.
      await firstPaint.waitForH5FirstPaint();
    }
  }
  return true;
}

// Diagnostic hooks must be available before the first DX resource is requested.
// Older independent H5 branches can still build and run without these hooks.
export function sceneStartupImport(shell) {
  return existsSync(resolve(shell, 'src/utils/sceneStartup.ts'))
    ? "import { sceneStartup } from '/src/utils/sceneStartup.ts';"
    : 'const sceneStartup = { begin() {}, step() {}, fail() {} };';
}

/** Dev and release share the independent H5 checkout; never fall back to a copied source tree. */
export function resolveH5Workspace(mxRoot, requestedRoot = process.env.MX_H5_ROOT) {
  const shell = resolve(mxRoot, requestedRoot || '../h5-game');
  if (!existsSync(resolve(shell, 'node_modules/vite/dist/node/index.js'))) {
    throw new Error(`H5 依赖未安装：${shell}。请在同级独立 h5-game 仓库按锁文件安装依赖，或使用 MX_H5_ROOT 指定已有的 H5 工作区。`);
  }
  return shell;
}
