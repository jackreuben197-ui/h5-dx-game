import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { element } from '../../dom.js';

export interface PartnerLoadingArt {
  starfield: string;
  pilot: string;
  wordmark: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const PERIOD_MS = 4800;
const TAU = Math.PI * 2;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** NEX POKER live-progress loading screen used exclusively by Version D (API partner mode). */
export class PartnerLoadingView {
  readonly root = element('div', 'mx-np-stage');
  private readonly flyer = element('div', 'mx-np-flyer');
  private readonly ambience = element('div', 'mx-np-ambience');
  private readonly spark = element('div', 'mx-np-spark');
  private readonly head: HTMLImageElement;
  private readonly wordmarkBase: HTMLImageElement;
  private readonly wordmarkMask: HTMLImageElement;
  private readonly glint = element('div', 'mx-np-glint');
  private readonly sweep = element('b', '');
  private readonly loading = element('div', 'mx-np-loading');
  private readonly title = element('span', 'mx-np-title');
  private readonly pct = element('span', 'mx-np-pct');
  private readonly bar = element('div', 'mx-np-bar');
  private readonly fill = element('div', 'mx-np-fill');
  private readonly flare = element('div', 'mx-np-flare');
  private readonly end = element('span', 'mx-np-end');
  private readonly hint = element('div', 'mx-np-hint');
  private readonly cometFront: SVGGElement;
  private readonly cometBack: SVGGElement;
  private readonly tailFront: SVGPathElement;
  private readonly tailBack: SVGPathElement;
  private readonly reduced =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private visible = false;
  private failed = false;
  private ready = false;
  private displayed = -1;
  private raf = 0;
  private started = 0;
  private artApplied = false;
  private disposed = false;

  constructor(private readonly art: PartnerLoadingArt) {
    this.root.hidden = true;
    const inner = element('div', 'mx-np-inner');
    const hero = element('div', 'mx-np-hero');
    hero.setAttribute('aria-hidden', 'true');

    // Back aurora arc + orbiting comet
    const backSvg = svgEl('svg', { class: 'mx-np-arc', viewBox: '0 0 426 255.6' });
    const defs = svgEl('defs');
    const aurora = svgEl('linearGradient', { id: 'mx-np-aurora', x1: '0', y1: '.8', x2: '1', y2: '.1' });
    for (const [offset, color] of [
      ['0', '#00cfff'],
      ['.35', '#47e8fc'],
      ['.75', '#48fdd1'],
      ['1', '#b1ff42'],
    ] as const) {
      aurora.append(svgEl('stop', { offset, 'stop-color': color }));
    }
    const shine = svgEl('radialGradient', { id: 'mx-np-shine' });
    for (const [offset, color, opacity] of [
      ['0', '#fff', '1'],
      ['.16', '#dbfff6', '1'],
      ['.32', '#55ffd0', '.64'],
      ['1', '#34ffd8', '0'],
    ] as const) {
      shine.append(svgEl('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }));
    }
    defs.append(aurora, shine);
    const backGroup = svgEl('g', { transform: 'translate(213 138) rotate(-14)' });
    backGroup.append(
      svgEl('path', {
        d: 'M -155 0 A155 63 0 0 1 155 0',
        fill: 'none',
        stroke: 'url(#mx-np-aurora)',
        opacity: '.32',
        'stroke-width': '.9',
      }),
    );
    this.cometBack = svgEl('g', { class: 'mx-np-comet mx-np-comet-back' });
    this.cometBack.append(
      svgEl('circle', { r: '13', fill: 'url(#mx-np-shine)' }),
      svgEl('circle', { r: '2.1', fill: '#f2fff9' }),
    );
    this.tailBack = svgEl('path', {
      class: 'mx-np-tail mx-np-tail-back',
      fill: 'none',
      stroke: '#60ffed',
      'stroke-linecap': 'round',
      'stroke-width': '1.5',
    });
    backGroup.append(this.cometBack, this.tailBack);
    backSvg.append(defs, backGroup);

    // Pilot head + visor glint
    this.head = element('img', 'mx-np-head');
    this.head.alt = '';
    this.head.draggable = false;
    this.glint.append(this.sweep);

    // Front aurora arc + orbiting comet
    const frontSvg = svgEl('svg', { class: 'mx-np-arc', viewBox: '0 0 426 255.6' });
    const frontGroup = svgEl('g', { transform: 'translate(213 138) rotate(-14)' });
    frontGroup.append(
      svgEl('path', {
        d: 'M -155 0 A155 63 0 0 0 155 0',
        fill: 'none',
        stroke: 'url(#mx-np-aurora)',
        opacity: '.18',
        'stroke-width': '3',
      }),
      svgEl('path', {
        d: 'M -155 0 A155 63 0 0 0 155 0',
        fill: 'none',
        stroke: 'url(#mx-np-aurora)',
        opacity: '.9',
        'stroke-width': '1.06',
      }),
    );
    this.tailFront = svgEl('path', {
      class: 'mx-np-tail mx-np-tail-front',
      fill: 'none',
      stroke: '#aefff4',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
    });
    this.cometFront = svgEl('g', { class: 'mx-np-comet mx-np-comet-front' });
    this.cometFront.append(
      svgEl('circle', { r: '14', fill: 'url(#mx-np-shine)' }),
      svgEl('circle', { r: '2.25', fill: '#fff' }),
    );
    frontGroup.append(this.tailFront, this.cometFront);
    frontSvg.append(frontGroup);

    this.flyer.append(backSvg, this.head, this.glint, frontSvg);
    hero.append(this.ambience, this.flyer);

    // Brand wordmark + green X pulse
    const brand = element('div', 'mx-np-brand');
    brand.setAttribute('aria-hidden', 'true');
    this.wordmarkBase = element('img', '');
    this.wordmarkBase.alt = '';
    this.wordmarkBase.draggable = false;
    this.wordmarkMask = element('img', 'mx-np-mask');
    this.wordmarkMask.alt = '';
    this.wordmarkMask.draggable = false;
    brand.append(this.spark, this.wordmarkBase, this.wordmarkMask);

    // Progress bar & localized text
    const info = element('div', 'mx-np-info');
    this.pct.setAttribute('aria-hidden', 'true');
    this.pct.textContent = '0%';
    info.append(this.title, this.pct);

    this.bar.setAttribute('role', 'progressbar');
    this.bar.setAttribute('aria-valuemin', '0');
    this.bar.setAttribute('aria-valuemax', '100');
    this.bar.setAttribute('aria-valuenow', '0');
    i18nLabel.bind(
      this.bar,
      () => i18nMgr.Get('MX_ResourceLoadingProgress', [], '资源加载进度'),
      'aria-label',
    );
    i18nLabel.bind(this.title, () =>
      this.ready
        ? i18nMgr.Get('MX_TableReady', [], '牌桌已就绪')
        : i18nMgr.Get('MX_EnteringTable', [], '正在进入牌桌'),
    );
    i18nLabel.bind(this.hint, () =>
      i18nMgr.Get('MX_FirstLoadingHint', [], '首次加载可能需要一点时间，请稍候'),
    );

    const flarebox = element('div', 'mx-np-flarebox');
    flarebox.append(this.flare);
    this.fill.append(flarebox, this.end);
    this.bar.append(this.fill);
    this.loading.append(info, this.bar, this.hint);

    inner.append(hero, brand, this.loading);
    this.root.append(inner);

    this.setProgress(0);
    this.draw(0);
    if (this.reduced) {
      if (this.reduced.addEventListener) this.reduced.addEventListener('change', this.syncLoop);
      else this.reduced.addListener(this.syncLoop);
    }
    document.addEventListener?.('visibilitychange', this.syncLoop);
    if (typeof window !== 'undefined') {
      window.addEventListener?.('pagehide', this.stop);
      window.addEventListener?.('pageshow', this.syncLoop);
    }
  }

  private setArtApplied(applied: boolean): void {
    if (this.artApplied === applied) return;
    this.artApplied = applied;
    if (applied) {
      this.root.style.backgroundImage = `url("${this.art.starfield}")`;
      this.head.src = this.art.pilot;
      this.wordmarkBase.src = this.art.wordmark;
      this.wordmarkMask.src = this.art.wordmark;
    } else {
      this.root.style.backgroundImage = 'none';
      this.head.removeAttribute('src');
      this.wordmarkBase.removeAttribute('src');
      this.wordmarkMask.removeAttribute('src');
    }
  }

  setVisible(visible: boolean, failed = false): void {
    if (this.disposed) return;
    this.visible = visible;
    this.failed = failed;
    this.root.hidden = !visible;
    this.loading.hidden = failed;
    this.setArtApplied(visible);
    this.syncLoop();
  }

  updateLayout(width: number, height: number): void {
    if (!width || !height) return;
    const landscape = width > height;
    const tall = !landscape && width / height >= 0.5;
    this.root.dataset.npLandscape = String(landscape);
    this.root.dataset.npTall = String(tall);
  }

  setProgress(raw: number): void {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    const p = Math.floor(Math.max(0, Math.min(100, v)));
    if (this.displayed === p) return;
    const ready = p === 100;
    this.displayed = p;
    this.ready = ready;
    this.pct.textContent = `${p}%`;
    this.bar.setAttribute('aria-valuenow', String(p));
    this.title.textContent = ready
      ? i18nMgr.Get('MX_TableReady', [], '牌桌已就绪')
      : i18nMgr.Get('MX_EnteringTable', [], '正在进入牌桌');
    this.fill.style.width = `${p}%`;
    this.end.style.opacity = p > 0 ? '1' : '0';
    this.hint.style.visibility = ready ? 'hidden' : 'visible';
  }

  private draw(ms: number): void {
    const t = (((ms % PERIOD_MS) + PERIOD_MS) % PERIOD_MS) / PERIOD_MS;
    const a = t * TAU;
    const bob = 1 - Math.cos(a);
    const turn = 0.85 * Math.sin(a);
    this.flyer.style.transform = `translateY(${-0.95 * bob}cqw) rotate(${turn}deg)`;
    this.ambience.style.opacity = String(0.72 + 0.19 * Math.sin(a - 0.6));
    this.spark.style.opacity = String(0.45 + 0.28 * Math.cos(a));

    const angle = 2 * a + 0.85;
    const x = 155 * Math.cos(angle);
    const y = 63 * Math.sin(angle);
    const coord = `translate(${x} ${y})`;
    this.cometFront.setAttribute('transform', coord);
    this.cometBack.setAttribute('transform', coord);
    this.cometFront.style.opacity = String(clamp01(0.5 + y / 5));
    this.cometBack.style.opacity = String(clamp01(0.5 - y / 5) * 0.85);

    for (const [sign, el] of [
      [1, this.tailFront],
      [-1, this.tailBack],
    ] as const) {
      let d = '';
      let pen = false;
      for (let j = 0; j <= 20; j++) {
        const theta = angle - 0.48 + (0.48 * j) / 20;
        if (sign * Math.sin(theta) < 0) {
          pen = false;
          continue;
        }
        d += `${pen ? ' L ' : 'M '}${155 * Math.cos(theta)} ${63 * Math.sin(theta)}`;
        pen = true;
      }
      el.setAttribute('d', d);
      el.setAttribute('opacity', d ? '.62' : '0');
    }

    const q = clamp01((t - 0.105) / 0.235);
    const w = clamp01((t - 0.34) / 0.34);
    this.glint.style.opacity = String(0.62 * Math.sin(q * Math.PI));
    this.sweep.style.transform = `translateX(${166 * q - 83}%)`;
    this.wordmarkMask.style.opacity = String(0.85 * Math.sin(w * Math.PI));
    this.flare.style.transform = `translateX(${460 * ((t * 3) % 1) - 100}%)`;
  }

  private stop = (): void => {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  };

  private tick = (now: number): void => {
    this.raf = 0;
    if (this.disposed || !this.visible || this.failed || document.hidden || this.reduced?.matches) {
      return;
    }
    this.draw(now - this.started);
    this.raf = requestAnimationFrame(this.tick);
  };

  private syncLoop = (): void => {
    this.stop();
    if (this.disposed || !this.visible || this.failed || document.hidden) return;
    if (this.reduced?.matches) {
      this.draw(0);
      return;
    }
    this.started = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.setArtApplied(false);
    if (this.reduced) {
      if (this.reduced.removeEventListener) this.reduced.removeEventListener('change', this.syncLoop);
      else this.reduced.removeListener(this.syncLoop);
    }
    document.removeEventListener?.('visibilitychange', this.syncLoop);
    if (typeof window !== 'undefined') {
      window.removeEventListener?.('pagehide', this.stop);
      window.removeEventListener?.('pageshow', this.syncLoop);
    }
    this.root.remove();
  }
}
