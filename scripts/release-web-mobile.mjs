import { cp, mkdir, mkdtemp, realpath, readFile, rm, symlink, writeFile, access } from 'node:fs/promises';
import { resolve, dirname, relative, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { releaseSource } from './release-source.mjs';
import { runtimeHttpSetup } from './h5-http-options.mjs';
import { prepareReleaseI18n } from './release-i18n.mjs';
import { duplicateImages, verifyReleaseAssets } from './release-assets.mjs';
import { verifyReleasePrivacy } from './release-privacy.mjs';
import { resolveH5Workspace, sceneStartupImport, tableWarmup } from './h5-workspace.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (file, args, cwd = root) => execFileSync(file, args, { cwd, stdio: 'inherit', env: process.env });
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const exists = async path => { try { await access(path); return true; } catch { return false; } };
const shell = resolveH5Workspace(root);
const mode = process.env.MX_RELEASE_MODE || 'production';
if (['development', 'h5'].includes(mode)) throw new Error('release:web-mobile 不允许依赖开发代理的 development/h5 模式。');
const workspace = await realpath(await mkdtemp(join(tmpdir(), 'mx-web-mobile-')));
const stage = join(workspace, 'h5');
const output = join(root, 'dist/web-mobile');
const stagedOutput = join(workspace, 'web-mobile');
const previousCwd = process.cwd();
try {
  await cp(shell, stage, { recursive: true, filter: source => {
    const first = relative(shell, source).split('/')[0];
    return !['node_modules', '.git', 'dist', '.idea'].includes(first);
  } });
  // Windows 普通目录符号链接通常需要管理员权限；Junction 不需要，且不会复制整套依赖。
  // 如果当前文件系统仍拒绝 Junction，再回退为复制，保证发布流程可完成。
  try {
    await symlink(join(shell, 'node_modules'), join(stage, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error?.code)) throw error;
    console.warn('Windows 无法创建 node_modules Junction，回退为复制依赖；本次发布会较慢。');
    await cp(join(shell, 'node_modules'), join(stage, 'node_modules'), { recursive: true });
  }
  const vite = await import(pathToFileURL(join(shell, 'node_modules/vite/dist/node/index.js')).href);
  process.chdir(stage);
  const env = vite.loadEnv(mode, stage, 'VITE_');
  // MX 与 H5 使用同一服务环境，WS 仍完全由 H5 管理。
  const api = process.env.VITE_API_BASE_URL || env.VITE_API_BASE_URL;
  const httpSetup = runtimeHttpSetup(stage);
  if (!httpSetup) {
    if (!api) throw new Error('H5 未配置 VITE_API_BASE_URL。');
    process.env.VITE_MX_API_BASE_URL = process.env.VITE_MX_API_BASE_URL || api;
  }
  run(process.execPath, ['scripts/check-protocol.mjs'], stage);
  await prepareReleaseI18n(shell, stage);
  const duplicates = duplicateImages(stage);
  console.log('[assets] H5 duplicate image groups:', duplicates.length);
  for (const paths of duplicates) console.warn('[assets] Duplicate image:', paths.join(' = '));
  const h5Package = JSON.parse(await readFile(join(stage, 'package.json'), 'utf8'));
  if (h5Package.scripts?.check) {
    run('npm', ['run', 'check'], stage);
  } else if (await exists(join(stage, 'node_modules/vue-tsc/bin/vue-tsc.js'))) {
    // 当前 H5 没有 check 脚本，使用其 build 同等的类型检查，避免误跑完整 H5 构建。
    run(process.execPath, ['node_modules/vue-tsc/bin/vue-tsc.js', '-b'], stage);
  } else {
    throw new Error('H5 未提供 check 脚本，也未找到 vue-tsc。');
  }
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.host.config.ts', '--mode', mode]);
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const h5Source = releaseSource(shell, root);
  const version = { version: pkg.version, mxCommit: git(root, 'rev-parse', 'HEAD'),
    h5Commit: h5Source.kind === 'repository' ? h5Source.commit : null, h5Source,
    mxDirty: !!git(root, 'status', '--porcelain'), h5Dirty: h5Source.dirty, mode, builtAt: new Date().toISOString() };
  version.buildId = createHash('sha256').update(JSON.stringify(version)).digest('hex').slice(0, 16);
  const clientDir = `mx-client/${version.buildId}`;
  const manifest = JSON.parse(await readFile(join(root, 'dist/client/.vite/manifest.json'), 'utf8'));
  const entry = manifest['src/host-entry.ts'];
  const scripts = Object.values(manifest).map(item => item.file).filter(file => file.endsWith('.js'));
  const cssFiles = [...new Set([...(entry?.css || []), ...Object.values(manifest).filter(item => item.file.endsWith('.css')).map(item => item.file)])];
  if (!entry?.file || !cssFiles.length) throw new Error('MX manifest 缺少入口或 CSS。');
  const htmlPath = join(stage, 'index.html');
  let html = await readFile(htmlPath, 'utf8');
  if (!html.includes('<div id="app">') || !html.includes('/src/entry/cocos-h5-entry.ts')) throw new Error('H5 入口结构已改变，请更新发布适配。');
  html = html.replace('./h5-cc-i18n.min.js', `./h5-cc-i18n.min.js?v=${version.buildId}`)
    .replace(/<body[^>]*>[\s\S]*<\/body>/, '<body><div id="mx-table-host"></div><div id="app"></div><input id="OpenImageFile" type="file" accept=".png,.jpg,.jpeg" hidden><script type="module" src="/mx-release-entry.js"></script></body>');
  await writeFile(htmlPath, html);
  const virtual = '\0mx-release-entry';
  const loaded = await vite.loadConfigFromFile({ command: 'build', mode }, join(stage, 'vite.config.ts'));
  if (!loaded) throw new Error('无法加载 H5 Vite 配置。');
  await vite.build({ ...loaded.config, configFile: false, root: stage, base: './',
    build: { ...loaded.config.build, outDir: stagedOutput, emptyOutDir: true, manifest: true },
    plugins: [...loaded.config.plugins, {
      name: 'mx-static-release',
      resolveId(id) { if (id === '/mx-release-entry.js') return virtual; },
      load(id) {
        if (id !== virtual) return;
        return `import '/src/entry/cocos-h5-entry.ts';
          import router from '/src/router/index.ts';
          import { pinia } from '/src/stores/pinia.ts';
          import { useLoginModalStore } from '/src/stores/loginModal.ts';
          import { isChannelPackageHost } from '/src/utils/channelPackage.ts';
          import * as firstPaint from '/src/utils/firstPaint.ts';
          ${sceneStartupImport(stage)}
          let entryUrl = '';
          (async () => {
            const cssFiles = ${JSON.stringify(cssFiles.map(file => clientDir + '/' + file))};
            sceneStartup.begin(${JSON.stringify(version.buildId)}, cssFiles.length, ${JSON.stringify(scripts)});
            await Promise.all(cssFiles.map((file, index) => new Promise((resolve, reject) => {
              const link = document.createElement('link'); link.rel = 'stylesheet';
              link.href = new URL(file, document.baseURI).href;
              link.onload = resolve;
              link.onerror = error => { sceneStartup.fail(error, link.href, index); reject(error); };
              document.head.appendChild(link);
            })));
            sceneStartup.step(2);
            entryUrl = new URL(${JSON.stringify(clientDir + '/' + entry.file)}, document.baseURI).href;
            const { mountMxGame } = await import(/* @vite-ignore */ entryUrl);
            entryUrl = '';
            sceneStartup.step(3);
            const preloadTableResources = (${tableWarmup})(router, isChannelPackageHost, firstPaint);
            const options = { layout: 'auto', preloadTableResources };
            ${httpSetup}
            sceneStartup.step(4);
            const game = mountMxGame(document.getElementById('mx-table-host'), options);
            sceneStartup.step(5);
            window.addEventListener('pagehide', event => { if (!event.persisted) game.destroy(); });
            await router.isReady();
            if (new URLSearchParams(location.search).get('login') === '1') useLoginModalStore(pinia).open();
          })().catch(error => { sceneStartup.fail(error, entryUrl); console.error('MX startup failed', error); });`;
      }
    }] });
  await cp(join(root, 'dist/client'), join(stagedOutput, clientDir), { recursive: true });
  const { version: number, builtAt, buildId } = version;
  await writeFile(join(stagedOutput, 'version.json'), JSON.stringify({ version: number, builtAt, buildId }, null, 2) + '\n');
  const checked = verifyReleaseAssets(stagedOutput, clientDir);
  console.log('[assets] Verified release', checked);
  // Vite manifests are needed for validation only. Never publish source paths.
  for (const dir of [stagedOutput, join(stagedOutput, clientDir)]) {
    await rm(join(dir, '.vite/manifest.json'));
  }
  console.log('[privacy] Verified files:', verifyReleasePrivacy(stagedOutput));
  // 构建成功才替换输出；失败不破坏上一次可部署目录。
  await mkdir(dirname(output), { recursive: true });
  await writeFile(join(dirname(output), 'release-info.json'), JSON.stringify(version, null, 2) + '\n');
  await rm(output, { recursive: true, force: true });
  await cp(stagedOutput, output, { recursive: true });
  console.log(`\n静态发布目录: ${output}\n版本: ${version.buildId}\nH5 来源: ${shell}\n牌桌 API: ${httpSetup ? '运行时跟随 H5 配置' : process.env.VITE_MX_API_BASE_URL}`);
} finally {
  process.chdir(previousCwd);
  await rm(workspace, { recursive: true, force: true });
}
