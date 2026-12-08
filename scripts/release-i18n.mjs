import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

async function officialKeys(directory, keys = new Set()) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await officialKeys(file, keys);
    else if (entry.isFile() && /\.(vue|[cm]?[jt]s)$/.test(entry.name)) {
      const source = await readFile(file, 'utf8');
      for (const match of source.matchAll(/(['"])(UIOfficialB_[A-Za-z0-9_]+)\1/g)) keys.add(match[2]);
    }
  }
  return keys;
}

/** Resolve against the original H5 checkout, before its sibling path is lost in staging. */
export async function prepareReleaseI18n(shell, stage) {
  const local = resolve(shell, '../h5-cc-i18n/dist/h5-cc-i18n.min.js');
  const installed = join(shell, 'node_modules/@silenthill/h5-cc-i18n/dist/h5-cc-i18n.min.js');
  const workspace = basename(dirname(shell)) === 'deps'
    ? resolve(shell, '../../../h5-cc-i18n/dist/h5-cc-i18n.min.js') : '';
  const source = [local, workspace, installed].find(file => file && existsSync(file)) || installed;
  if (!existsSync(source)) throw new Error(`缺少共享语言包，请构建同级 h5-cc-i18n 或安装 H5 依赖：${source}`);
  const content = await readFile(source, 'utf8');
  const context = {};
  runInNewContext(content, context, { filename: source, timeout: 2000 });
  const runtime = context.__H5_CC_I18N__;
  if (!runtime?.getAllLocales || !runtime?.setLocale || !runtime?.get) throw new Error(`共享语言包运行时无效：${source}`);
  const keys = await officialKeys(join(shell, 'src'));
  const chunks = new Map();
  for (const locale of runtime.getAllLocales()) {
    const path = runtime.getLocaleUrl?.(locale);
    if (!path) continue;
    if (!/^i18n\/[\w.-]+\.js$/.test(path)) throw new Error(`无效的语言分包路径：${path}`);
    const file = join(dirname(source), path);
    const code = await readFile(file, 'utf8');
    runInNewContext(code, context, { filename: file, timeout: 2000 });
    if (!runtime.hasLocale(locale)) throw new Error(`语言分包未注册：${locale} (${file})`);
    chunks.set(path, code);
  }
  const missing = [];
  for (const locale of ['zh-CN', 'zh-TW', 'en', 'pt']) {
    if (!runtime.getAllLocales().includes(locale)) {
      missing.push(locale);
      continue;
    }
    runtime.setLocale(locale);
    for (const key of keys) {
      const value = runtime.get(key, '');
      if (typeof value !== 'string' || !value.trim() || value === key) missing.push(`${locale}/${key}`);
    }
  }
  if (missing.length) throw new Error(`共享语言包缺少官方 B 文案：${missing.join(', ')}。请重新构建同级 h5-cc-i18n 或更新 H5 依赖。来源：${source}`);
  const target = join(stage, 'public/h5-cc-i18n.min.js');
  await mkdir(dirname(target), { recursive: true });
  if (chunks.size) {
    await mkdir(join(dirname(target), 'i18n'), { recursive: true });
    for (const [path, code] of chunks) await writeFile(join(dirname(target), path), code);
  }
  await writeFile(target, content);
  console.log(`[sync:i18n] copied h5-cc-i18n.min.js (${Buffer.byteLength(content)} bytes) from ${source} -> ${target}`);
  return source;
}
