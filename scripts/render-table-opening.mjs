// Offline asset build. Uses the same Spine runtime, coordinate system and blending as EmojiSpineRenderer.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
// node scripts/render-table-opening.mjs squid|critical
const clips = {
  // Keep the Spine framing and 20 fps playback, reduce decoded pixels on the lightweight path.
  squid: { path: 'squid/SquidGame', width: 384, height: 132, designWidth: 2048, scale: 0.1, duration: 1100, supersample: 3 },
  critical: { path: 'critical/quanji', width: 240, height: 480, designWidth: 480, scale: 1, duration: 1300, fit: 900 },
};
const clip = clips[process.argv[2]];
if (!clip) throw new Error('Expected squid or critical');
const base = 'src/assets/fishbase/effects/' + clip.path;
const source = await readFile('src/effects/spine/vendor/spine38.js', 'utf8');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: source.replace('export default spine;', 'window.spine = spine;') });
  const { width, height, supersample = 1 } = clip, step = 50;
  const frames = await page.evaluate(async ({ atlas, skel, png, width, height, step, designWidth, scale, fit }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext('webgl', { antialias: false, depth: false, stencil: false });
    const context = new spine.webgl.ManagedWebGLRenderingContext(gl);
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const texture = new spine.webgl.GLTexture(context, image);
    const reader = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas, () => texture)));
    reader.scale = scale;
    const data = reader.readSkeletonData(Uint8Array.from(atob(skel), c => c.charCodeAt(0)));
    const skeleton = new spine.Skeleton(data);
    const animation = data.findAnimation('animation');
    // Mirror EmojiSpineRenderer.measure for clips fitted to a fixed maximum size.
    if (fit) {
      const sample = new spine.Skeleton(data), offset = new spine.Vector2(), size = new spine.Vector2();
      let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
      for (let i = 0; i <= 12; i++) {
        sample.setToSetupPose();
        animation.apply(sample, 0, animation.duration * i / 12, false, [], 1, spine.MixBlend.replace, spine.MixDirection.mixIn);
        sample.updateWorldTransform();
        sample.getBounds(offset, size, []);
        left = Math.min(left, offset.x);
        right = Math.max(right, offset.x + size.x);
        bottom = Math.min(bottom, offset.y);
        top = Math.max(top, offset.y + size.y);
      }
      const factor = fit / Math.max(right - left, top - bottom, 1);
      skeleton.scaleX = skeleton.scaleY = factor;
      skeleton.x = -(left + right) * factor / 2;
      skeleton.y = -(bottom + top) * factor / 2;
    }
    const state = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, 'animation', false);
    const shader = spine.webgl.Shader.newColoredTextured(context);
    const batch = new spine.webgl.PolygonBatcher(context, false);
    const renderer = new spine.webgl.SkeletonRenderer(context, false);
    renderer.premultipliedAlpha = false;
    const projection = new spine.webgl.Matrix4();
    const halfX = designWidth / 2, halfY = halfX * height / width;
    projection.ortho(-halfX, halfX, -halfY, halfY, -1, 1);
    shader.bind();
    shader.setUniformi(spine.webgl.Shader.SAMPLER, 0);
    shader.setUniform4x4f(spine.webgl.Shader.MVP_MATRIX, projection.values);
    const frames = [];
    const duration = Math.round(animation.duration * 1000);
    for (let t = 0; t < duration; t += step) {
      state.update(t ? step / 1000 : 0);
      state.apply(skeleton);
      skeleton.updateWorldTransform();
      gl.clear(gl.COLOR_BUFFER_BIT);
      batch.begin(shader);
      renderer.draw(batch, skeleton);
      batch.end();
      frames.push(canvas.toDataURL().split(',')[1]);
    }
    return frames;
  }, { ...clip, width: width * supersample, height: height * supersample, step, atlas: await readFile(base + '.atlas', 'utf8'),
    skel: await readFile(base + '.skel', 'base64'), png: await readFile(base + '.png', 'base64') });
  // Antialias the transparent edges offline, keeping only the final resolution on the device.
  const pixels = await Promise.all(frames.map(frame => sharp(Buffer.from(frame, 'base64'))
    .resize(width, height).ensureAlpha().raw().toBuffer()));
  if (pixels.length * step !== clip.duration || !pixels[10].some((v, i) => i % 4 === 3 && v > 200)) throw new Error('Unexpected opening animation');
  const result = await sharp(Buffer.concat(pixels), { raw: { width, height: height * frames.length, channels: 4, pageHeight: height } })
    .webp({ quality: 86, effort: 5, loop: 1, delay: frames.map(() => step), mixed: true })
    .toFile(base + '.webp');
  const { delay, loop, hasAlpha } = await sharp(base + '.webp', { animated: true }).metadata();
  const duration = delay.reduce((sum, ms) => sum + ms, 0);
  if (!hasAlpha || loop !== 1 || duration !== clip.duration) throw new Error('Unexpected WebP playback settings');
  console.log({ frames: delay.length, duration, bytes: result.size });
} finally {
  await browser.close();
}
