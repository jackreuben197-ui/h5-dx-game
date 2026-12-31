// Build-time entry of the configured UI package.
import type { Plugin } from 'vite';
import { imageResources as styleImages } from '../src/assets/style1/build/index';

// Spine 3.8.64 nonessential header: hash, version, bounds, flag, fps, images, audio.
// These exports contain a workstation path in the optional audio directory.
// Clear that string in the emitted copy only. Leave the string table and timelines intact.
export function imageResources() {
  const stripExportPaths: Plugin = {
    name: 'strip-spine-export-paths',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.skel')) continue;
        const bytes = Buffer.from(asset.source);
        if (bytes[0] !== 28 || bytes[28] !== 7 || bytes.toString('ascii', 29, 35) !== '3.8.64'
          || bytes[51] !== 1 || bytes[56] !== 1) continue;
        const length = bytes[57];
        if (length < 4 || length >= 128 || 57 + length > bytes.length) continue;
        if (!/^[a-z]:[\\/]/i.test(bytes.toString('utf8', 58, 57 + length))) continue;
        asset.source = Buffer.concat([bytes.subarray(0, 57), Buffer.from([1]), bytes.subarray(57 + length)]);
      }
    },
  };
  return [styleImages(), stripExportPaths];
}
