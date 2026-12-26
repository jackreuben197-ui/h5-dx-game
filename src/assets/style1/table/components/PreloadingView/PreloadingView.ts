import { componentBox } from '../../ComponentBox.js';
import config from './config.json';
import { LoadingAssets } from '../../../LoadingAssets.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { partnerMode } from '../../../../../host/PartnerMode.js';
import type { ClientState } from '../../../../../core/types.js';
import type { TableUiConfig } from '../../../../../ui/TableUiConfig.js';
import { element } from '../../dom.js';
import { PartnerLoadingView } from './PartnerLoadingView.js';
/** CC UIPreloading.prefab: background, 900×60 bar and labels at y=-72/-160. */
export class PreloadingView {
  readonly root = componentBox(element('section', 'mx-preloading'),config);
  private group = element('div', 'mx-preloading-group');
  private bar = element('div', 'mx-preloading-bar');
  private fill = element('div', 'mx-preloading-fill');
  private inner = element('div', 'mx-preloading-inner');
  private label = element('p', 'mx-preloading-label');
  private description = element('p', 'mx-preloading-description');
  private error = element('div', 'mx-preloading-error');
  private message = element('p', '');
  private nexStage?: HTMLElement;
  private partnerView?: PartnerLoadingView;
  private partnerActive = false;
  private lastState?: ClientState;
  private lastPercent = 0;
  private offPartner?: () => void;
  private resize: ResizeObserver;
  private frame = 0;
  private targetProgress = 0;
  private shownProgress = 0;
  private lastFrame = 0;
  private loadingTarget?: ClientState['target'];
  private artVisible = true;
  private motionLayers = new Map<HTMLImageElement, string>();
  private get isPartnerActive(): boolean {
    return Boolean(this.art?.partner && partnerMode.isActive);
  }
  private ensurePartnerView(): PartnerLoadingView | undefined {
    if (!this.art?.partner) return undefined;
    if (!this.partnerView) {
      this.partnerView = new PartnerLoadingView(this.art.partner);
      this.root.insertBefore(this.partnerView.root, this.error);
      const { clientWidth, clientHeight } = this.root;
      if (clientWidth && clientHeight) this.partnerView.updateLayout(clientWidth, clientHeight);
      this.partnerView.setProgress(this.lastPercent);
    }
    return this.partnerView;
  }
  private setDefaultArtVisible(visible: boolean): void {
    if (visible) this.preloadDefaultImages();
    else this.root.style.backgroundImage = 'none';
    this.bar.style.backgroundImage = visible ? `url("${this.art?.track ?? LoadingAssets.track}")` : 'none';
    if (this.art) this.fill.style.backgroundImage = visible ? `url("${this.art.fill}")` : 'none';
    for (const [image, url] of this.motionLayers) {
      if (visible) image.src = url;
      else image.removeAttribute('src');
    }
  }
  private setArtVisible(visible: boolean): void {
    const partner = this.isPartnerActive;
    const modeChanged = partner !== this.partnerActive;
    if (this.artVisible === visible && !modeChanged) return;
    this.artVisible = visible;
    this.partnerActive = partner;
    this.root.classList.toggle('mx-nex-poker-active', partner);
    if (this.art?.motion) this.root.classList.toggle('mx-nex-loading', !partner);
    if (this.nexStage) this.nexStage.hidden = partner;
    if (partner) {
      this.setDefaultArtVisible(false);
      this.group.hidden = true;
      const pv = this.ensurePartnerView();
      if (pv) {
        const { clientWidth, clientHeight } = this.root;
        if (clientWidth && clientHeight) pv.updateLayout(clientWidth, clientHeight);
        pv.setVisible(visible, this.lastState?.phase === 'error');
      }
    } else {
      this.partnerView?.setVisible(false, false);
      this.setDefaultArtVisible(visible);
      if (this.lastState) this.group.hidden = this.lastState.phase === 'error';
    }
  }
  private paintPercent(percent: number): void {
    this.lastPercent = percent;
    this.bar.setAttribute('aria-valuenow', String(percent));
    this.fill.style.width = `${percent}%`;
    this.label.textContent = this.art?.motion ? `${percent}%` : `loading...${percent}%`;
    this.partnerView?.setProgress(percent);
  }
  private advance = (now: number): void => {
    this.frame = 0;
    this.shownProgress = Math.min(this.targetProgress, this.shownProgress + (now - this.lastFrame) / 2000);
    this.lastFrame = now;
    this.paintPercent(Math.floor(this.shownProgress * 100));
    if (this.shownProgress < this.targetProgress) this.frame = requestAnimationFrame(this.advance);
  };
  private applyBackground(wide: boolean): string {
    const url = this.art ? (wide ? this.art.wide : this.art.portrait) : LoadingAssets.background;
    this.root.style.backgroundImage = `url("${url}")`;
    return url;
  }
  private preloadDefaultImages(): string[] {
    const { clientWidth, clientHeight } = this.root;
    const background = this.applyBackground(clientWidth > clientHeight * config.layout.wideRatio);
    return this.art ? [background, this.art.track, this.art.fill, ...Object.values(this.art.motion ?? {})] : [background, LoadingAssets.track];
  }
  preloadImages(): string[] {
    if (this.isPartnerActive && this.art?.partner) {
      return [this.art.partner.starfield, this.art.partner.pilot, this.art.partner.wordmark];
    }
    return this.preloadDefaultImages();
  }
  constructor(retry: () => void, private readonly art?: TableUiConfig['loadingArt']) {
    this.partnerActive = this.isPartnerActive;
    if (art?.motion && !this.partnerActive) {
      this.bar.style.backgroundImage = `url("${art.track}")`;
      this.fill.style.backgroundImage = `url("${art.fill}")`;
    } else if (!this.partnerActive) {
      if (!art) this.applyBackground(false);
      this.bar.style.backgroundImage = `url("${art?.track ?? LoadingAssets.track}")`;
      if (art) this.fill.style.backgroundImage = `url("${art.fill}")`;
    }
    this.bar.setAttribute('role', 'progressbar');
    i18nLabel.bind(this.bar, () => i18nMgr.Get("MX_ResourceLoadingProgress", [], "资源加载进度"), 'aria-label');
    this.bar.setAttribute('aria-valuemin', '0');
    this.bar.setAttribute('aria-valuemax', '100');
    if (art?.motion) {
      this.root.classList.toggle('mx-nex-loading', !this.partnerActive);
      const stage = element('div', 'mx-nex-stage');
      stage.setAttribute('aria-hidden', 'true');
      stage.hidden = this.partnerActive;
      this.nexStage = stage;
      const layer = (name: string, url: string) => {
        const image = element('img', name);
        image.alt = '';
        this.motionLayers.set(image, url);
        if (!this.partnerActive) image.src = url;
        return image;
      };
      const mark = element('div', 'mx-nex-mark');
      const orbit = element('div', 'mx-nex-orbit');
      orbit.append(layer('mx-nex-halo', art.motion.halo));
      mark.append(layer('mx-nex-planet', art.motion.planet), orbit);
      stage.append(mark, layer('mx-nex-wordmark', art.motion.wordmarkGlow));
      this.root.append(stage);
      this.fill.append(layer('mx-nex-flare', art.motion.flare));
      const status = element('p', 'mx-nex-status');
      i18nLabel.bind(status, () => i18nMgr.Get('UIPreloadingPrepare', [], '准备资源'));
      this.group.append(status);
      i18nLabel.bind(this.description, () => i18nMgr.Get('UIPreloadingTips', [], '正在加载游戏资源，请稍候'));
    } else {
      i18nLabel.bind(this.description, () => i18nMgr.Get("UIFirstLoadingTips", [], "第一次资源加载速度微慢，请耐心等待..."));
    }
    this.inner.append(this.fill);
    this.bar.append(this.inner);
    this.group.append(this.bar, this.label, this.description);
    const title = element('h2', '', () => i18nMgr.Get("MX_UnableToEnterRoom", [], "暂时无法进入房间"));
    this.message.setAttribute('role', 'alert');
    const retryButton = element('button', '', () => i18nMgr.Get("UIChannelC_Retry", [], "重试"));
    retryButton.onclick = retry;
    this.error.append(title, this.message, retryButton);
    this.root.append(this.group, this.error);
    if (this.partnerActive) {
      this.root.classList.add('mx-nex-poker-active');
      this.group.hidden = true;
      this.ensurePartnerView()?.setVisible(true, false);
    }
    if (art?.partner) {
      this.offPartner = partnerMode.subscribe(() => {
        if (this.lastState) this.render(this.lastState);
        else this.setArtVisible(this.artVisible);
      });
    }
    this.resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (!width || !height || !this.artVisible) return;
      if (this.partnerActive) {
        this.partnerView?.updateLayout(width, height);
        return;
      }
      if (this.art) {
        const wide = width > height * config.layout.wideRatio;
        this.applyBackground(wide);
        this.root.dataset.wide = String(wide);
        if (this.art.motion) {
          const texH = wide ? 1440 : 2688;
          const cover = Math.max(width / (wide ? 2560 : 1242), height / texH);
          this.root.style.setProperty('--nex-scale', String(texH * cover / 1846));
          this.root.style.setProperty('--nex-offset', `${wide ? 103.2 * cover : 0}px`);
          this.root.style.setProperty('--nex-anchor', `${((wide ? 960 : 1404) - texH / 2) * cover}px`);
        }
      }
      this.root.style.setProperty('--loading-unit', `${(width / height > config.layout.wideRatio ? height / config.layout.designHeight : width / config.layout.designWidth)}px`);
    });
    this.resize.observe(this.root);
  }
  render(state: ClientState): void {
    this.lastState = state;
    this.root.hidden = state.phase === 'table';
    const visible = !this.root.hidden && state.phase !== 'hidden' && state.phase !== 'destroyed';
    this.setArtVisible(visible);
    const failed = state.phase === 'error';
    if (this.partnerActive) {
      this.group.hidden = true;
      this.partnerView?.setVisible(visible, failed);
    } else {
      this.group.hidden = failed;
    }
    this.error.hidden = !failed;
    this.message.textContent = state.error ?? '';
    const smoothProgress = Boolean(this.art?.motion || this.partnerActive);
    if (!smoothProgress) { this.paintPercent(Math.floor(state.progress * 100)); return; }
    if (state.phase !== 'loading' && state.phase !== 'entering') {
      cancelAnimationFrame(this.frame); this.frame = 0; this.loadingTarget = undefined;
      return;
    }
    if (this.loadingTarget !== state.target) {
      cancelAnimationFrame(this.frame); this.frame = 0;
      this.loadingTarget = state.target;
      this.shownProgress = this.targetProgress = 0;
      this.paintPercent(0);
    }
    this.targetProgress = Math.max(this.targetProgress, state.progress);
    if (state.phase === 'entering') {
      cancelAnimationFrame(this.frame); this.frame = 0;
      this.paintPercent(100);
      return;
    }
    if (!this.frame && this.shownProgress < this.targetProgress) {
      this.lastFrame = performance.now();
      this.frame = requestAnimationFrame(this.advance);
    }
  }
  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.offPartner?.();
    this.partnerView?.destroy();
    this.resize.disconnect();
    this.root.remove();
  }
}
