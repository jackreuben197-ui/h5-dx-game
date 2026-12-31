import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filesBelow } from './release-assets.mjs';

// Only public license references already reviewed in the third-party bundles.
const licenses = new Set(['babel/babel', 'electron/electron', 'systemjs/systemjs', 'uuidjs/uuid', 'zloirock/core-js']);
const rules = [
  ['development console', /\bdebugConsole(?:-[-\w]+)?\.js\b|\binitDebugConsole\b|__H5_DEBUG_CONSOLE__|h5-debug-console(?:__|-style)|\bh5_debug\b|\b__log\b/],
  ['internal project', /@silenthill|jackreuben197-ui|webskelet|h5-(?:game|dx-game|mx-game|cc-(?:bridge|game|i18n)|little-fish)|agreement-web|dev_(?:merge|refactor)_/i],
  ['dependency or git metadata', /devDependencies|["'](?:dependencies|mxCommit|h5Commit|h5Source|mxDirty|h5Dirty)["']\s*:|git\+(?:ssh|https?):|git@[\w.-]+:|(?:github|gitlab):[\w.-]+\//i],
  ['source information', /sourceMappingURL\s*=|node_modules[\\/]|(?:^|[^\w])(?:[A-Za-z]:[\\/]{1,2}[\w. -]{3,}[\\/]|\/(?:Users|home|builds)\/[\w.-]+\/)/],
  ['access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['credential', /(?:github_pat_|gh[pousr]_|glpat-)[\w-]{16,}|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|https?:\/\/[^/\s"']{1,90}:[^/\s"']{1,150}@|["'](?:client_secret|private_key|access_token|password)["']\s*:\s*["'][a-zA-Z0-9_+/=-]{16,}["']/i],
];

export function verifyReleasePrivacy(root) {
  const files = filesBelow(root);
  const failures = new Set();
  for (const file of files) {
    // Report categories and relative paths only. Never print matching content.
    const fail = category => failures.add(category + ' in ' + file);
    if (/(?:^|\/)(?:\.git|\.vite|\.env(?:\.[^/]*)?|package(?:-lock)?\.json|pnpm-lock\.yaml|stats\.json|bundle-report\.html)(?:\/|$)|\.(?:map|pem|key)$/i.test(file)) fail('private build file');
    // Read binary exports too. latin1 preserves ASCII paths without lossy decoding.
    const data = readFileSync(join(root, file), 'latin1');
    const content = file + '\n' + data;
    for (const [category, pattern] of rules) if (pattern.test(content)) fail(category);
    for (const match of content.matchAll(/\b(github|gitlab|bitbucket)\.(?:com|org)\/([\w.-]+\/[\w.-]+)/gi)) {
      if (match[1] !== 'github' || !licenses.has(match[2])) fail('repository link');
    }
    if (file === 'version.json') {
      const info = JSON.parse(data);
      if (Object.keys(info).sort().join(',') !== 'buildId,builtAt,version'
        || !/^[a-f0-9]{16}$/.test(info.buildId) || !Number.isFinite(Date.parse(info.builtAt))
        || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(info.version)) fail('unexpected version metadata');
    }
  }
  if (failures.size) throw new Error('Release privacy check failed:\n' + [...failures].join('\n'));
  return files.length;
}
