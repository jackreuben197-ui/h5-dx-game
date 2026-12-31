import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

export function filesBelow(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

// Warn about duplicate source bytes, without silently changing names or public URLs.
export function duplicateImages(shell) {
  const groups = new Map();
  for (const dir of ['src', 'public']) {
    for (const file of filesBelow(join(shell, dir))) {
      if (!/\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(file)) continue;
      const hash = createHash('sha256').update(readFileSync(join(shell, dir, file))).digest('hex');
      if (!groups.has(hash)) groups.set(hash, []);
      groups.get(hash).push(dir + '/' + file);
    }
  }
  return [...groups.values()].filter(group => group.length > 1);
}

// Compare exact relative paths even on case-insensitive Windows filesystems.
export function verifyReleaseAssets(output, clientDir) {
  const files = new Set(filesBelow(output));
  const errors = new Set();
  const references = new Set();
  const legacy = new Set();
  const chunks = new Set();
  const read = file => readFileSync(join(output, file), 'utf8');

  function check(file, owner) {
    references.add(file);
    if (!files.has(file)) errors.add(owner + ' -> ' + file);
  }

  for (const base of ['', clientDir]) {
    const manifestPath = posix.join(base, '.vite/manifest.json');
    const manifest = JSON.parse(read(manifestPath));
    if (!Object.keys(manifest).length) throw new Error('Empty manifest: ' + manifestPath);
    for (const [key, entry] of Object.entries(manifest)) {
      const file = posix.join(base, entry.file);
      check(file, manifestPath + ' [' + key + ']');
      for (const asset of [...(entry.assets ?? []), ...(entry.css ?? [])]) {
        check(posix.join(base, asset), file);
      }
      for (const dep of [...(entry.imports ?? []), ...(entry.dynamicImports ?? [])]) {
        if (!Object.hasOwn(manifest, dep)) errors.add(file + ' -> missing manifest key ' + dep);
      }
      if (/\.m?js$/i.test(file)) chunks.add(file);
      if (/-legacy(?:-[^/]+)?\.js$/.test(file)) legacy.add(file);
    }
  }

  // A legacy plugin can discard assets while leaving their URLs in generated code.
  // Inspect the final chunks too, including references not listed in the manifest.
  function localUrl(owner, url) {
    if (/^(?:[a-z][\w+.-]*:|\/\/|#|%23)/i.test(url) || url.includes('${')) return;
    const path = url.split(/[?#]/, 1)[0];
    if (!path) return;
    const base = path.startsWith('/') ? '' : posix.dirname(owner);
    check(posix.join(base, decodeURIComponent(path.replace(/^\//, ''))), owner);
  }

  check('index.html', 'H5');
  check(clientDir + '/mx-game.js', 'DX');
  for (const file of files) {
    if (file === 'index.html') {
      for (const [, url] of read(file).matchAll(/<(?:script|link|img)\b[^>]*?\s(?:data-src|src|href)=["']([^"']+)["']/gi)) {
        localUrl(file, url);
      }
    } else if (file.endsWith('.css')) {
      for (const [, url] of read(file).matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/gi)) localUrl(file, url);
    } else if (chunks.has(file) || /-legacy[^/]*\.js$/.test(file)) {
      const code = read(file);
      for (const [, url] of code.matchAll(/new URL\(\s*["'\x60]([^"'\x60]+)["'\x60]\s*,\s*[\w$]+\.meta\.url/g)) {
        localUrl(file, url);
      }
      // Direct asset strings and System.register dependencies, excluding glob lookup keys.
      for (const [, url] of code.matchAll(/["'\x60]((?:\.\.?\/|\/?assets\/|mx-client\/|\/icons\/)[^"'\\\x60\s?#]+?\.\w{1,10})(?:[?#][^"'\x60]*)?["'\x60](?!\s*:)/g)) {
        if (url.startsWith('mx-client/')) check(url, file);
        else if (url.startsWith('assets/')) check(file.startsWith(clientDir + '/') ? clientDir + '/' + url : url, file);
        else localUrl(file, url);
      }
    }
  }
  if (errors.size) throw new Error('Missing release assets (' + errors.size + '):\n' + [...errors].join('\n'));
  return { references: references.size, chunks: chunks.size, legacy: legacy.size };
}
