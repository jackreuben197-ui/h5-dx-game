import type { TableAppearance } from '../../../../../data/TexasGamePersonalSettings.js';
import { decodedImage, resources } from '../../resources.js';
import appearance from '../../appearance/config.json';
import { CardView } from '../CardView/CardView.js';

type CardBack = TableAppearance['cardBack'];
export const SQUEEZE_MESH_DRAG_SPAN = 68.5;
const MAX_MESH_CARDS = 6;

export function cardBackPath(back: CardBack): string {
  return back === 'original' ? CardView.config.paths.back : appearance.paths[back];
}

export const cardBackColors = {
  'nex-red': '#751934', 'nex-green': '#125D51', 'nex-blue': '#234C73',
  'nex-indigo': '#44376B', 'nex-black': '#242C37', 'nex-gold': '#976A36',
  red: '#A91C37', green: '#236243', blue: '#2774A9',
  indigo: '#263365', black: '#25242C', gold: '#B88C28',
} satisfies Record<Exclude<CardBack, 'original'>, string>;

const VERTEX_SHADER = `
attribute vec2 a_uv;
uniform vec2 u_viewport;
uniform vec3 u_originScale;
uniform vec4 u_target;
uniform float u_progress;
uniform mediump float u_card;
uniform mediump float u_cardCount;
uniform mediump float u_travel;
uniform bool u_shadow;
varying vec2 v_uv;
varying vec2 v_paperUV;
varying float v_angle;
varying float v_exposed;
varying float v_curlStrength;

void main() {
  const float turnAngle = 2.36;
  const float closedRimY = 194.0;
  const float openPitch = 1.20;
  const vec2 widthAxis = vec2(141.0, -50.0);
  const vec2 lengthAxis = vec2(124.0, 137.0);
  float progress = clamp(u_progress, 0.0, 1.0);
  float maxIndex = max(1.0, u_cardCount - 1.0);
  float cardNorm = u_card / maxIndex;
  float centered = cardNorm - 0.5;
  float multi = step(2.5, u_cardCount);
  float rimY = closedRimY - ${SQUEEZE_MESH_DRAG_SPAN} * progress;
  float finishBend = smoothstep(0.49, 1.0, progress);
  float radius = max(0.01, 13.0 * smoothstep(0.0, 0.22, progress));
  float projection = mix(0.37, 1.16, finishBend);
  float rimAngle = atan(1.0 / projection);
  float rimLift = radius * (1.0 - cos(rimAngle));
  // Invert the projection at the rim to land on the pointer's screen-space Y.
  float creaseY = rimY - radius * sin(rimAngle) + rimLift * projection;
  float rimSourceY = creaseY + radius * rimAngle;
  // Preserve the resting perspective and put a row of vertices on the shared
  // horizontal rim. Both halves can then meet there without a rasterized step.
  vec2 columnTop = vec2(16.0 - 4.0 * smoothstep(2.0, 6.0, u_cardCount), 55.0) + a_uv.x * widthAxis;
  float restingStagger = (2.0 - 2.0 * cardNorm) * (1.0 - smoothstep(0.10, 0.27, progress));
  float spreadX = mix(13.0, min(72.0, 14.5 * maxIndex), multi);
  columnTop += vec2(centered * spreadX, restingStagger);
  // Limit the visible tip with a straight material edge all the way to the
  // far end of the fold. The whole sheet comes into view on the way to the seat.
  float tipTrim = max(0.0, 142.0 + restingStagger - rimSourceY) * (1.0 - smoothstep(0.0, 0.72, u_travel));
  float edgeV = 1.0 - a_uv.x * tipTrim / 137.0;
  float foldV = clamp((rimSourceY - columnTop.y) / 137.0, 0.0, edgeV);
  float cardV = a_uv.y <= 0.5 ? mix(0.0, foldV, a_uv.y * 2.0)
    : mix(foldV, edgeV, a_uv.y * 2.0 - 1.0);
  vec2 uv = vec2(a_uv.x, cardV);
  vec2 paper = columnTop + cardV * lengthAxis;
  float distanceFromCrease = max(0.0, paper.y - creaseY);

  // Bend the covered side into the rim. Above it the revealed part is planar,
  // and the spacing between the tips grows linearly with the exposed paper.
  float angle = min(distanceFromCrease / radius, turnAngle);
  float tip = distanceFromCrease - angle * radius;
  float advance = radius * sin(angle) + tip * cos(angle);
  float lift = radius * (1.0 - cos(angle)) + tip * sin(angle);
  float signedExposed = paper.y - rimSourceY;
  float exposed = max(0.0, signedExposed);
  float visibleY = paper.y + advance - distanceFromCrease - lift * projection;
  float facePitch = mix(0.82, openPitch, finishBend);
  float fanSpan = mix(0.32, min(0.88, 0.22 * maxIndex), multi);
  float fan = centered * fanSpan;
  paper.x += fan * exposed;
  paper.y = exposed > 0.0 ? rimY - exposed * facePitch : visibleY;

  vec2 startPoint = u_originScale.xy + paper * u_originScale.z;
  vec2 endPoint = u_target.xy + vec2(uv.x, 1.0 - uv.y) * u_target.zw;
  vec2 point = mix(startPoint, endPoint, u_travel);
  point.y -= 17.0 * u_originScale.z * sin(u_travel * 3.14159);
  float depth = -mix(lift * 0.007 + uv.y * 0.02, 0.0, u_travel) - cardNorm * 0.035;
  if (u_shadow) {
    vec2 shadowUV = a_uv - 0.5;
    vec2 shadowPoint = vec2(151.0, 134.0) + shadowUV.x * vec2(252.0, -44.0) + shadowUV.y * vec2(80.0, 117.0);
    point = u_originScale.xy + shadowPoint * u_originScale.z;
    depth = 0.75;
  }
  gl_Position = vec4(point / u_viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), depth, 1.0);
  v_uv = u_shadow ? a_uv : uv;
  v_paperUV = vec2(uv.x, cardV / edgeV);
  v_angle = angle * (1.0 - u_travel);
  v_exposed = signedExposed;
  v_curlStrength = smoothstep(0.02, 0.20, progress) * (1.0 - u_travel);
}
`;

const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_back;
uniform sampler2D u_face;
uniform mediump float u_card;
uniform mediump float u_cardCount;
uniform bool u_shadow;
uniform mediump float u_travel;
varying vec2 v_uv;
varying vec2 v_paperUV;
varying float v_angle;
varying float v_exposed;
varying float v_curlStrength;

float paperCoverage(vec2 uv) {
  const vec2 halfSize = vec2(60.0, 88.0);
  const float radius = 6.0;
  vec2 corner = abs((uv * 2.0 - 1.0) * halfSize) - halfSize + radius;
  float distance = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
#ifdef EDGE_DERIVATIVES
  float pixel = max(0.12, fwidth(distance));
#else
  float pixel = 0.8;
#endif
  return 1.0 - smoothstep(-0.5 * pixel, 0.5 * pixel, distance);
}

void main() {
  if (u_shadow) {
    float distanceToCenter = length((v_uv - 0.5) * 2.0);
    float opacity = 1.0 - smoothstep(0.30, 1.0, distanceToCenter);
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.31 * opacity * (1.0 - u_travel));
    return;
  }
  vec4 color;
  if (gl_FrontFacing) {
    vec2 faceUV = vec2(v_uv.x, 1.0 - v_uv.y);
    color = texture2D(u_face, faceUV);
    // Use the two small corner marks from the actual face artwork during the peek.
    // Expand to the regular print as the card turns face up and joins the seat.
    float fullFace = smoothstep(0.27, 0.85, u_travel);
    float cardNorm = u_card / max(1.0, u_cardCount - 1.0);
    float multi = step(2.5, u_cardCount);
    vec2 printOrigin = vec2(0.046, 0.047);
    vec2 peekOrigin = vec2(mix(mix(0.036, 0.089, cardNorm), mix(0.028, 0.056, cardNorm), multi), 0.031);
    float peekScale = mix(0.34, mix(0.29, 0.24, smoothstep(4.0, 6.0, u_cardCount)), multi);
    vec2 printOffset = faceUV - mix(peekOrigin, printOrigin, fullFace);
    vec2 printUV = printOrigin + printOffset / mix(peekScale, 1.0, fullFace);
    vec4 ink = texture2D(u_face, clamp(printUV, 0.0, 1.0));
    vec2 insideCorner = 1.0 - smoothstep(vec2(0.46, 0.515), vec2(0.48, 0.535), printUV);
    float printMask = max(insideCorner.x * insideCorner.y, fullFace);
    vec3 printedPaper = vec3(0.992) * (1.0 - ink.a * printMask) + ink.rgb * printMask;
    color.a = mix(paperCoverage(v_paperUV), color.a, fullFace);
    color.rgb = printedPaper * color.a;
  } else {
    color = texture2D(u_back, v_uv);
  }
  if (color.a <= 0.0) discard;
  float shade = 1.0 - 0.14 * sin(v_angle * 1.18);
  vec3 shadowTint = vec3(1.0);
  if (gl_FrontFacing) {
    float d = max(0.0, v_exposed);
    float creaseBand = 1.0 - smoothstep(0.0, 26.0, d);
    float creaseRim = 1.0 - smoothstep(0.0, 7.0, d);
    float foldShadow = (0.24 * creaseBand + 0.22 * creaseRim) * v_curlStrength;
    shade -= foldShadow;
    shadowTint = mix(vec3(1.0), vec3(0.90, 0.93, 1.0), clamp(foldShadow * 1.6, 0.0, 1.0));
  } else {
    float backDist = max(0.0, -v_exposed);
    float backCrease = 1.0 - smoothstep(0.0, 22.0, backDist);
    shade -= 0.34 * backCrease * v_curlStrength;
  }
  gl_FragColor = vec4(color.rgb * shadowTint * max(0.35, shade), color.a);
}
`;

function makeProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  const extensions = gl.getExtension('OES_standard_derivatives')
    ? '#extension GL_OES_standard_derivatives : enable\n#define EDGE_DERIVATIVES\n' : '';
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, extensions + FRAGMENT_SHADER]] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

function cardGrid(): Float32Array {
  const positions: number[] = [];
  const columns = 28;
  const rows = 40;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const left = column / columns;
      const right = (column + 1) / columns;
      const top = row / rows;
      const bottom = (row + 1) / rows;
      positions.push(left, top, right, top, left, bottom, right, top, right, bottom, left, bottom);
    }
  }
  return new Float32Array(positions);
}

export async function cardArtwork(path: string): Promise<HTMLImageElement | HTMLCanvasElement> {
  const direct = resources.rawImages[path] ?? resources.files[path];
  if (direct) {
    const image = await decodedImage(direct);
    if (!path.endsWith('.svg')) return image;
    // Rasterize the selected vector at peek size instead of stretching its 51x72 preview.
    const art = document.createElement('canvas');
    art.width = 306;
    art.height = 432;
    const ctx = art.getContext('2d');
    if (!ctx) return image;
    ctx.drawImage(image, 0, 0, art.width, art.height);
    return art;
  }
  const frame = resources.frames[path];
  const page = frame && resources.pages[frame.page];
  if (!page) throw new Error(`Missing card artwork: ${path}`);
  const image = await decodedImage(page.url);
  const crop = document.createElement('canvas');
  crop.width = frame.width;
  crop.height = frame.height;
  crop.getContext('2d')!.drawImage(image, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height);
  return crop;
}

function paper(color?: string): HTMLCanvasElement {
  const art = document.createElement('canvas');
  art.width = CardView.config.w;
  art.height = CardView.config.h;
  const ctx = art.getContext('2d')!;
  ctx.beginPath();
  ctx.roundRect(0, 0, art.width, art.height, color ? 8 : 13);
  ctx.fillStyle = color ? '#f5f0eb' : '#fff';
  ctx.fill();
  if (color) {
    ctx.beginPath();
    ctx.roundRect(5, 6, art.width - 10, art.height - 12, 5);
    ctx.fillStyle = color;
    ctx.fill();
  }
  return art;
}

export class CardSqueezeMesh {
  static create(canvas: HTMLCanvasElement, redraw: () => void): CardSqueezeMesh | undefined {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) return undefined;
    const program = makeProgram(gl);
    if (!program) return undefined;
    return new CardSqueezeMesh(canvas, gl, program, redraw);
  }

  private readonly buffer: WebGLBuffer;
  private readonly textures: readonly WebGLTexture[];
  private readonly uniforms;
  private readonly vertexCount: number;
  private readonly textureKeys: string[] = Array.from({ length: MAX_MESH_CARDS + 1 }, () => '');
  private readonly whitePaper = paper();
  private cardCount = 2;
  private width = 1;
  private height = 1;
  private originX = 0;
  private originY = 0;
  private scale = 1;
  private disposed = false;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGLRenderingContext,
    private readonly program: WebGLProgram,
    private readonly redraw: () => void,
  ) {
    this.buffer = gl.createBuffer()!;
    const grid = cardGrid();
    this.vertexCount = grid.length / 2;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
    const uv = gl.getAttribLocation(program, 'a_uv');
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);

    this.uniforms = {
      viewport: gl.getUniformLocation(program, 'u_viewport'),
      originScale: gl.getUniformLocation(program, 'u_originScale'),
      target: gl.getUniformLocation(program, 'u_target'),
      progress: gl.getUniformLocation(program, 'u_progress'),
      card: gl.getUniformLocation(program, 'u_card'),
      cardCount: gl.getUniformLocation(program, 'u_cardCount'),
      travel: gl.getUniformLocation(program, 'u_travel'),
      shadow: gl.getUniformLocation(program, 'u_shadow'),
    };
    gl.uniform1i(gl.getUniformLocation(program, 'u_back'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'u_face'), 1);

    this.textures = Array.from({ length: MAX_MESH_CARDS + 1 }, () => gl.createTexture()!);
    for (const texture of this.textures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    // Filter premultiplied texels and retain the soft alpha where cards overlap.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
  }

  get available(): boolean {
    return !this.gl.isContextLost();
  }

  layout(cardArea: DOMRect, canvasWidth: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.originX = cardArea.left - rect.left;
    this.originY = cardArea.top - rect.top;
    this.scale = cardArea.width / canvasWidth;
    const dpr = Math.min(3, Math.max(1.5, window.devicePixelRatio || 1),
      2250 / Math.max(this.width, this.height), Math.sqrt(2_000_000 / (this.width * this.height)));
    const width = Math.max(1, Math.round(this.width * dpr));
    const height = Math.max(1, Math.round(this.height * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.gl.viewport(0, 0, width, height);
  }

  setArtwork(cards: readonly number[], type: number, back: CardBack): void {
    this.cardCount = Math.max(2, Math.min(MAX_MESH_CARDS, cards.length));
    if (this.textureKeys[0] !== back) {
      const fallback = paper(cardBackColors[back === 'original' ? 'red' : back]);
      this.setTexture(0, back, cardBackPath(back), fallback);
    }
    cards.slice(0, MAX_MESH_CARDS).forEach((card, index) => {
      const path = CardView.facePath(card, type);
      this.setTexture(index + 1, path ?? 'paper', path, this.whitePaper);
    });
  }

  private setTexture(index: number, key: string, path: string | undefined, fallback: HTMLCanvasElement): void {
    if (this.textureKeys[index] === key) return;
    this.textureKeys[index] = key;
    this.upload(index, fallback);
    if (!path) return;
    void cardArtwork(path).then(art => {
      if (this.disposed || !this.available || this.textureKeys[index] !== key) return;
      this.upload(index, art);
      this.redraw();
    }).catch(() => {
      // Keep the paper visible if a card asset is unavailable.
    });
  }

  private upload(index: number, source: HTMLCanvasElement | HTMLImageElement): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + (index === 0 ? 0 : 1));
    gl.bindTexture(gl.TEXTURE_2D, this.textures[index]!);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  draw(progress: number, travel = 0, targets: readonly DOMRect[] = []): void {
    const { gl, uniforms } = this;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(uniforms.viewport, this.width, this.height);
    gl.uniform3f(uniforms.originScale, this.originX, this.originY, this.scale);
    gl.uniform1f(uniforms.progress, progress);
    gl.uniform1f(uniforms.cardCount, this.cardCount);
    gl.uniform1f(uniforms.travel, travel);
    gl.uniform1i(uniforms.shadow, 1);
    gl.uniform1f(uniforms.card, this.cardCount - 1);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
    gl.uniform1i(uniforms.shadow, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]!);
    gl.activeTexture(gl.TEXTURE1);

    // The backs lie under all lifted corners. Render each white corner in
    // stack order, so depth within one bend cannot make the cards interleave.
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    for (let i = 0; i < this.cardCount; i++) this.drawCard(i, targets[i]);
    gl.cullFace(gl.BACK);
    for (let i = 0; i < this.cardCount; i++) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.drawCard(i, targets[i]);
    }
    gl.disable(gl.CULL_FACE);
  }

  private drawCard(index: number, target: DOMRect | undefined): void {
    const { gl, uniforms } = this;
    gl.uniform4f(uniforms.target, target?.x ?? 0, target?.y ?? 0, target?.width ?? 0, target?.height ?? 0);
    gl.uniform1f(uniforms.card, index);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[index + 1]!);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
  }

  suspend(): void {
    this.canvas.width = this.canvas.height = 1;
  }

  destroy(): void {
    this.disposed = true;
    for (const texture of this.textures) this.gl.deleteTexture(texture);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
    this.suspend();
  }
}
