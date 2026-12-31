import './layout.css';
import config from './config.json';
import type { TableSnapshot } from '../../../../../core/types.js';
import defaultSettings, { type TableAppearance, TexasGamePersonalSettings } from '../../../../../data/TexasGamePersonalSettings.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import {
  CardSqueezeState,
  decodeCardValue,
  type DecodedCard,
  type SqueezeEndReason,
} from '../../../../../logic/CardSqueezeState.js';
import { renderedTableAppearance } from '../../appearance/TableAppearanceContext.js';
import { componentBox } from '../../ComponentBox.js';
import { element } from '../../dom.js';
import { CardSqueezeMesh, cardArtwork, cardBackPath, cardBackColors, SQUEEZE_MESH_DRAG_SPAN } from './CardSqueezeMesh.js';

const REF_WIDTH = config.layout.refWidth;
const CANVAS_W = config.layout.canvasWidth;
const CANVAS_H = config.layout.canvasHeight;
const EXIT_MS = config.layout.exitMs;
const HAND_REVEAL_MS = config.layout.handRevealMs;
const MESH_FINISH_CURL_MS = config.layout.meshFinishCurlMs;
const MESH_TRAVEL_MS = config.layout.meshTravelMs;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** True perspective card corners (296x192 reference) matching the Figma tilted stack. */
const CARD_QUAD: readonly [Point, Point, Point, Point] = [
  { x: 46, y: 50 },  // TL
  { x: 180, y: 16 }, // TR
  { x: 256, y: 132 }, // BR
  { x: 106, y: 174 }, // BL (closest to player's thumb)
];

export interface CardSqueezeCallbacks {
  onStateChange?: (state: 'idle' | 'active' | 'closing', fliesToSeat?: boolean) => void;
  onHandRevealed?: () => void;
  handCardBounds?: () => readonly DOMRect[];
}

/**
 * Hole-card squeeze overlay with direct drag, countdown and an Open shortcut.
 */
export class CardSqueezeView {
  readonly root = componentBox(element('div', 'mx-card-squeeze-host'), config);
  private readonly panel = element('div', 'mx-card-squeeze');
  private readonly timeBox = element('div', 'mx-squeeze-time');
  private readonly timeLabel = element('span', 'mx-squeeze-time-label');
  private readonly timeBadge = element('span', 'mx-squeeze-time-badge');
  private readonly hint = element('div', 'mx-squeeze-hint');
  private readonly openButton = element('button', 'mx-squeeze-open');
  private readonly canvas = element('canvas', 'mx-squeeze-canvas');
  private readonly meshCanvas = element('canvas', 'mx-squeeze-mesh');
  private readonly machine = new CardSqueezeState();

  private scale = 1;
  private rafId = 0;
  private lastTickAt = 0;
  private springBack = false;
  private handRevealTimer = 0;
  private exitTimer = 0;
  private swallowTimer = 0;
  private backKey?: TableAppearance['cardBack'];
  private backImage?: HTMLImageElement | HTMLCanvasElement;
  private mesh?: CardSqueezeMesh;
  private triedMesh = false;
  private meshExit?: { startedAt: number; progress: number; targets: readonly DOMRect[] };
  private settingsOff?: () => void;
  private destroyed = false;

  private readonly onWindowPointerUp = (event: PointerEvent) => {
    if (this.machine.swallowPointerId === event.pointerId) {
      this.machine.pointerUp(event.pointerId);
      this.clearSwallowTimer();
      this.syncDomState();
    }
  };

  constructor(
    private readonly settings: TexasGamePersonalSettings = defaultSettings,
    private readonly callbacks: CardSqueezeCallbacks = {},
  ) {
    this.root.hidden = true;
    // Prevent TableRecordGestures from hijacking diagonal squeeze drags.
    this.root.dataset.noRecordSwipe = 'true';
    this.openButton.type = 'button';
    this.meshCanvas.hidden = true;
    this.meshCanvas.setAttribute('aria-hidden', 'true');
    this.meshCanvas.addEventListener('webglcontextlost', () => {
      if (this.meshExit) {
        this.endPresentation();
      } else if (this.machine.phase === 'squeezing') {
        this.syncDomState();
        this.draw();
      }
    });

    i18nLabel.bind(this.timeLabel, () => i18nMgr.Get('MX_SqueezeTime', [], '时间'));
    i18nLabel.bind(this.openButton, () => i18nMgr.Get('MX_SqueezeOpen', [], '打开'));
    this.updateHintText();

    this.timeBox.append(this.timeLabel, this.timeBadge);
    this.panel.append(this.timeBox, this.hint, this.openButton, this.canvas);
    this.root.append(this.meshCanvas, this.panel);

    this.openButton.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.openButton.addEventListener('click', (e) => {
      e.stopPropagation();
      this.complete('open');
    });

    this.canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.handlePointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.handlePointerCancel(e));
    this.canvas.addEventListener('lostpointercapture', (e) => this.handlePointerCancel(e));
    this.root.addEventListener('pointerdown', (e) => {
      if (this.machine.phase !== 'idle' || this.machine.swallowPointerId !== null) {
        e.stopPropagation();
      }
    });
    window.addEventListener('pointerup', this.onWindowPointerUp, true);
    window.addEventListener('pointercancel', this.onWindowPointerUp, true);
    this.settingsOff = this.settings.on(TexasGamePersonalSettings.CARD_SQUEEZE_CHANGE, () => {
      if (!this.settings.cardSqueeze && this.machine.phase !== 'idle') {
        this.complete('abort');
      }
    });

  }

  get active(): boolean {
    return this.machine.phase === 'squeezing';
  }

  get phase(): 'idle' | 'squeezing' | 'closing' {
    return this.machine.phase;
  }

  resize(frameWidth: number, frameHeight: number, landscape: boolean): void {
    if (frameWidth <= 0 || frameHeight <= 0) return;
    const effectiveWidth = landscape ? Math.min(frameWidth, frameHeight * 0.62) : frameWidth;
    this.scale = Math.max(0.65, Math.min(1.5, effectiveWidth / REF_WIDTH));
    this.root.style.setProperty('--mx-squeeze-scale', String(this.scale));
    if (this.usesMesh) {
      this.layoutMesh();
      if (this.meshExit) {
        // Seat positions are applied immediately after the table resizes its overlays.
        queueMicrotask(() => {
          if (!this.meshExit) return;
          const targets = this.meshTargets();
          if (targets.length === this.machine.cards.length) this.meshExit.targets = targets;
        });
      }
    }
    if (this.machine.phase === 'squeezing') this.draw();
  }

  sync(state: TableSnapshot): void {
    if (this.destroyed) return;
    const actionRemainingMs = this.actionRemainingMsFor(state);
    const result = this.machine.sync(state, {
      enabled: this.settings.cardSqueeze,
      actionRemainingMs,
    });
    if (result.started) {
      this.startPresentation();
    } else if (result.aborted) {
      this.stopTimers();
      this.springBack = false;
      this.mesh?.suspend();
      this.syncDomState();
      this.callbacks.onStateChange?.('idle');
    } else if (this.machine.phase === 'squeezing') {
      this.syncDomState();
      this.draw();
      if (this.machine.hasTimer || this.springBack) this.startLoop();
    }
  }

  reopen(state: TableSnapshot | null): boolean {
    if (this.destroyed) return false;
    if (
      !state ||
      !this.machine.reopen(state, {
        enabled: this.settings.cardSqueeze,
        actionRemainingMs: this.actionRemainingMsFor(state),
      })
    ) {
      return false;
    }
    this.startPresentation();
    return true;
  }

  refreshAppearance(): void {
    if (this.machine.phase === 'squeezing') this.draw();
  }

  private actionRemainingMsFor(state: TableSnapshot): number | null {
    if (!state.mySeat || state.actingSeat !== state.mySeat) return null;
    const deadline = state.countdowns?.find(countdown => countdown.seat === state.mySeat)?.deadline;
    if (!deadline || deadline <= 0) return null;
    return Math.max(0, deadline * 1000 - Date.now());
  }

  private get usesMesh(): boolean {
    const count = this.machine.cards.length;
    return this.machine.phase !== 'idle' && count >= 2 && count <= 6 && !!this.mesh?.available;
  }

  private layoutMesh(): void {
    this.mesh?.layout(this.canvas.getBoundingClientRect(), CANVAS_W);
  }

  private meshTargets(): DOMRect[] {
    const { left, top } = this.meshCanvas.getBoundingClientRect();
    const boxes = this.callbacks.handCardBounds?.() ?? [];
    const expected = this.machine.cards.length;
    if (expected < 2 || boxes.length !== expected || boxes.some(rect => !rect.width || !rect.height)) return [];
    return boxes.map(rect => new DOMRect(rect.left - left, rect.top - top, rect.width, rect.height));
  }

  private startPresentation(): void {
    this.stopTimers();
    this.springBack = false;
    if (this.machine.cards.length >= 2 && this.machine.cards.length <= 6 && !this.triedMesh) {
      this.triedMesh = true;
      this.mesh = CardSqueezeMesh.create(this.meshCanvas, () => {
        if (this.machine.phase === 'squeezing') this.draw();
      });
    }
    this.root.hidden = false;
    this.panel.dataset.phase = 'squeezing';
    this.syncDomState();
    if (this.usesMesh) this.layoutMesh();
    this.callbacks.onStateChange?.('active');
    this.draw();
    this.lastTickAt = performance.now();
    if (this.machine.hasTimer || this.springBack) this.startLoop();
  }

  private handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const rect = this.canvas.getBoundingClientRect();
    const dragSpan = this.usesMesh
      ? SQUEEZE_MESH_DRAG_SPAN * (rect.width / CANVAS_W || this.scale)
      : Math.max(64, (rect.height || CANVAS_H * this.scale) * 0.72);
    const horizontalAssist = this.usesMesh ? 0 : 0.28;
    if (!this.machine.pointerDown(event.pointerId, event.clientX, event.clientY, dragSpan, horizontalAssist)) return;
    event.preventDefault();
    event.stopPropagation();
    this.springBack = false;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not support capture.
    }
    this.syncDomState();
    this.draw();
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.machine.pointerMove(event.pointerId, event.clientX, event.clientY)) return;
    event.preventDefault();
    event.stopPropagation();
    this.syncDomState();
    this.draw();
  }

  private handlePointerUp(event: PointerEvent): void {
    if (this.usesMesh) this.machine.pointerMove(event.pointerId, event.clientX, event.clientY);
    const outcome = this.machine.pointerUp(event.pointerId);
    if (outcome === 'ignore') return;
    event.preventDefault();
    event.stopPropagation();
    try {
      if (this.canvas.hasPointerCapture?.(event.pointerId)) {
        this.canvas.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors when pointer capture was not active.
    }
    if (outcome === 'complete') {
      this.beginExitTransition();
    } else if (outcome === 'fallback') {
      this.springBack = true;
      this.syncDomState();
      this.startLoop();
    } else if (outcome === 'swallowed') {
      this.clearSwallowTimer();
      this.syncDomState();
    }
  }

  private handlePointerCancel(event: PointerEvent): void {
    if (!this.machine.pointerCancel(event.pointerId)) return;
    this.springBack = this.machine.phase === 'squeezing' && this.machine.progress > 0;
    this.syncDomState();
    if (this.springBack) this.startLoop();
  }

  private complete(reason: SqueezeEndReason): void {
    if (!this.machine.finish(reason)) return;
    if (reason === 'abort') {
      this.stopTimers();
      this.syncDomState();
      this.callbacks.onStateChange?.('idle');
      return;
    }
    if (this.machine.swallowPointerId !== null) {
      this.clearSwallowTimer();
      this.swallowTimer = window.setTimeout(() => {
        this.swallowTimer = 0;
        this.machine.swallowPointerId = null;
        this.syncDomState();
      }, 1200);
    }
    this.beginExitTransition();
  }

  private beginExitTransition(): void {
    this.stopLoop();
    this.springBack = false;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targets = this.usesMesh && !reduced ? this.meshTargets() : [];
    if (targets.length === this.machine.cards.length && targets.length >= 2) {
      this.meshExit = {
        startedAt: performance.now(), progress: this.machine.progress, targets,
      };
      this.syncDomState();
      this.callbacks.onStateChange?.('closing', true);
      this.rafId = requestAnimationFrame(this.animateMeshExit);
      return;
    }
    this.syncDomState();
    this.callbacks.onStateChange?.('closing');
    if (reduced) {
      this.callbacks.onHandRevealed?.();
      this.endPresentation();
      return;
    }
    this.handRevealTimer = window.setTimeout(() => {
      this.handRevealTimer = 0;
      this.callbacks.onHandRevealed?.();
    }, HAND_REVEAL_MS);
    this.exitTimer = window.setTimeout(() => {
      this.exitTimer = 0;
      this.endPresentation();
    }, EXIT_MS);
  }

  private readonly animateMeshExit = (now: number): void => {
    this.rafId = 0;
    const exit = this.meshExit;
    if (!exit || this.machine.phase !== 'closing' || !this.mesh) return;
    const elapsed = now - exit.startedAt;
    if (elapsed >= MESH_FINISH_CURL_MS + MESH_TRAVEL_MS) {
      this.callbacks.onHandRevealed?.();
      this.endPresentation();
      return;
    }
    const curl = 1 - Math.pow(1 - Math.min(1, elapsed / MESH_FINISH_CURL_MS), 2);
    const travel = Math.max(0, (elapsed - MESH_FINISH_CURL_MS) / MESH_TRAVEL_MS);
    this.mesh.draw(exit.progress + (1 - exit.progress) * curl,
      travel * travel * (3 - 2 * travel), exit.targets);
    this.rafId = requestAnimationFrame(this.animateMeshExit);
  };

  private endPresentation(): void {
    this.stopLoop();
    this.meshExit = undefined;
    this.machine.markClosed();
    this.mesh?.suspend();
    this.syncDomState();
    this.callbacks.onStateChange?.('idle');
  }

  private startLoop(): void {
    if (this.rafId || this.destroyed) return;
    this.lastTickAt = performance.now();
    const step = (now: number) => {
      this.rafId = 0;
      if (this.destroyed || this.machine.phase !== 'squeezing') return;
      const dt = Math.max(0, now - this.lastTickAt);
      this.lastTickAt = now;

      const timedOut = this.machine.tick(dt);
      if (timedOut) {
        this.completeTimeoutAfterTick();
        return;
      }

      if (this.springBack) {
        const decay = Math.exp(-dt / 65);
        this.machine.progress *= decay;
        this.machine.tilt *= decay;
        if (this.machine.progress < 0.004) {
          this.machine.progress = 0;
          this.machine.tilt = 0;
          this.springBack = false;
        }
        this.draw();
      }

      this.syncDomState();
      if (this.machine.hasTimer || this.springBack) {
        this.rafId = requestAnimationFrame(step);
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  private completeTimeoutAfterTick(): void {
    if (this.machine.swallowPointerId !== null) {
      this.clearSwallowTimer();
      this.swallowTimer = window.setTimeout(() => {
        this.swallowTimer = 0;
        this.machine.swallowPointerId = null;
        this.syncDomState();
      }, 1200);
    }
    this.beginExitTransition();
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private clearSwallowTimer(): void {
    if (this.swallowTimer) {
      clearTimeout(this.swallowTimer);
      this.swallowTimer = 0;
    }
  }

  private stopTimers(): void {
    this.stopLoop();
    this.meshExit = undefined;
    if (this.handRevealTimer) {
      clearTimeout(this.handRevealTimer);
      this.handRevealTimer = 0;
    }
    if (this.exitTimer) {
      clearTimeout(this.exitTimer);
      this.exitTimer = 0;
    }
    this.clearSwallowTimer();
  }

  private syncDomState(): void {
    const phase = this.machine.phase;
    const shieldActive = phase !== 'idle' || this.machine.swallowPointerId !== null;
    this.root.hidden = !shieldActive;
    this.root.dataset.shield = String(shieldActive);
    this.root.dataset.mesh = String(this.usesMesh);
    this.root.dataset.handoff = String(!!this.meshExit);
    this.meshCanvas.hidden = !this.usesMesh;
    this.panel.hidden = phase === 'idle';
    this.panel.dataset.phase = phase;
    this.panel.dataset.dragging = String(this.machine.dragging);
    if (phase !== 'squeezing') return;
    const locked = String(this.machine.locked);
    const ready = String(this.machine.canReleaseToOpen);
    this.openButton.disabled = this.machine.locked;
    this.timeBox.hidden = !this.machine.hasTimer;
    if (this.panel.dataset.locked !== locked || this.panel.dataset.ready !== ready) {
      this.panel.dataset.locked = locked;
      this.panel.dataset.ready = ready;
      this.updateHintText();
    }
    if (this.machine.hasTimer) {
      const seconds = this.machine.remainingSeconds;
      const time = `${seconds}s`;
      if (this.timeBadge.textContent !== time) {
        this.timeBadge.textContent = time;
        this.timeBadge.toggleAttribute('data-urgent', seconds <= 3);
      }
    }
  }

  private updateHintText(): void {
    if (this.machine.locked) {
      i18nLabel.bind(this.hint, () =>
        i18nMgr.Get('MX_SqueezeWaitTurnHint', [], '轮到您操作时才可打开'),
      );
    } else if (this.machine.canReleaseToOpen) {
      i18nLabel.bind(this.hint, () => i18nMgr.Get('MX_SqueezeReleaseHint', [], '松手看牌'));
    } else {
      i18nLabel.bind(this.hint, () => i18nMgr.Get('MX_SqueezeUpHint', [], '向上搓牌'));
    }
  }

  private loadBack(back: TableAppearance['cardBack']): void {
    if (this.backKey === back) return;
    this.backKey = back;
    this.backImage = undefined;
    void cardArtwork(cardBackPath(back)).then(art => {
      if (this.destroyed || this.backKey !== back) return;
      this.backImage = art;
      if (this.machine.phase === 'squeezing' && !this.usesMesh) this.draw();
    }).catch(() => {});
  }

  private draw(): void {
    const appearance = renderedTableAppearance(this.root, this.settings);
    if (this.usesMesh && this.mesh) {
      this.mesh.setArtwork(this.machine.cards, this.settings.tableCardType, appearance.cardBack);
      this.mesh.draw(this.machine.progress);
      return;
    }

    this.loadBack(appearance.cardBack);
    const ctx = this.canvas.getContext?.('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.round(CANVAS_W * dpr);
    const pxH = Math.round(CANVAS_H * dpr);
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    const cards = this.machine.cards
      .map(decodeCardValue)
      .filter((c): c is DecodedCard => c !== null);
    const count = this.machine.cards.length;
    if (count < 2) {
      ctx.restore();
      return;
    }

    const useFourColor = this.settings.tableCardType === 2;
    const p = this.machine.locked ? 0 : this.machine.progress;
    const tilt = this.machine.tilt;
    const [tl, tr, br, bl] = CARD_QUAD;

    // 1. Soft grounded shadow on felt underneath the stacked cards
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 9;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    traceRoundedQuad(ctx, offsetQuad(CARD_QUAD, -4, 3), 13);
    ctx.fill();
    ctx.restore();

    // 2. Lower cards in the stack (visible white rim & offset thickness on left/bottom)
    const stackStepX = count <= 2 ? 10 : Math.max(4, 18 / count);
    const stackStepY = count <= 2 ? 2 : Math.max(1, 4 / count);
    for (let i = count - 1; i >= 1; i--) {
      const quad = offsetQuad(CARD_QUAD, -i * stackStepX, i * stackStepY);
      this.drawPerspectiveCardBack(ctx, quad, appearance.cardBack);
    }

    // 3. Top card lying flat on the table
    this.drawPerspectiveCardBack(ctx, CARD_QUAD, appearance.cardBack);

    // 4. Curved 3D corner peel: bottom-left corner lifts and rolls upward toward the player
    if (p > 0.008 && cards.length > 0) {
      const ease = Math.pow(p, 0.88);
      // Left anchor climbs the left edge (BL -> TL); right anchor sweeps across the bottom edge (BL -> BR)
      const leftAnchor = lerpPoint(bl, tl, Math.min(0.46, 0.1 + ease * 0.36));
      const rightAnchor = lerpPoint(bl, br, Math.min(0.92, 0.26 + ease * 0.66));

      // Arched crest of the curled corner rising upward toward the top-right
      const chordMid = lerpPoint(leftAnchor, rightAnchor, 0.36);
      const liftHeight = 12 + ease * 50;
      const tiltShift = tilt * 10 * ease;
      const crest: Point = {
        x: chordMid.x - 10 + tiltShift,
        y: chordMid.y - liftHeight,
      };

      // Rounded bottom lip of the curled corner (slightly lifted off the table as the corner bends up)
      const lipLeft: Point = {
        x: bl.x - 2 + ease * 4,
        y: bl.y - ease * 3,
      };
      const lipRight: Point = lerpPoint(bl, br, Math.min(0.92, 0.26 + ease * 0.66));

      // 4A. Cast shadow thrown by the curled-up corner onto the flat card back right behind the crest
      ctx.save();
      traceRoundedQuad(ctx, CARD_QUAD, 12);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(leftAnchor.x - 4, leftAnchor.y);
      ctx.quadraticCurveTo(crest.x, crest.y - 10 - ease * 6, rightAnchor.x + 6, rightAnchor.y);
      ctx.lineTo(rightAnchor.x + 6, rightAnchor.y + 18);
      ctx.lineTo(leftAnchor.x - 4, leftAnchor.y + 18);
      ctx.closePath();
      const backShadow = ctx.createLinearGradient(
        crest.x,
        crest.y - 14 - ease * 6,
        crest.x + 6,
        crest.y + 10,
      );
      backShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
      backShadow.addColorStop(0.55, `rgba(0, 0, 0, ${(0.24 + ease * 0.16).toFixed(3)})`);
      backShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = backShadow;
      ctx.fill();
      ctx.restore();

      // 4B. Curled-up white inner face (the underside bent up toward the player's eyes)
      ctx.save();
      traceCurledCornerPath(ctx, leftAnchor, crest, rightAnchor, lipLeft, lipRight);
      ctx.save();
      ctx.clip();

      // Realistic curved paper shading: deep shadow in inner crease, bright white on face, soft lip edge
      const paperGrad = ctx.createLinearGradient(
        crest.x,
        crest.y,
        lipLeft.x + 18,
        lipLeft.y + 4,
      );
      paperGrad.addColorStop(0, '#E3E6EE');
      paperGrad.addColorStop(0.14, '#FFFFFF');
      paperGrad.addColorStop(0.76, '#F7F8FC');
      paperGrad.addColorStop(0.94, '#D9DDE8');
      paperGrad.addColorStop(1, '#BCC2D0');
      ctx.fillStyle = paperGrad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle inner crease shadow tucked along the bottom curled lip
      const lipShadow = ctx.createLinearGradient(
        lipLeft.x,
        lipLeft.y + 2,
        crest.x + 12,
        crest.y + liftHeight * 0.65,
      );
      lipShadow.addColorStop(0, 'rgba(20, 26, 44, 0.20)');
      lipShadow.addColorStop(0.4, 'rgba(20, 26, 44, 0.04)');
      lipShadow.addColorStop(1, 'rgba(20, 26, 44, 0)');
      ctx.fillStyle = lipShadow;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // 4C. Crisp, un-squished ranks & suits rendered directly on the white curled face
      this.drawCurledIndices(ctx, cards, useFourColor, leftAnchor, rightAnchor, crest, lipLeft, ease);

      ctx.restore();

      // Crisp card edge outline around the curled corner so it reads as solid physical cardstock
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Subtle darker outer hairline along the bottom rim
      ctx.beginPath();
      ctx.moveTo(leftAnchor.x, leftAnchor.y);
      ctx.quadraticCurveTo(lipLeft.x, lipLeft.y, lipRight.x, lipRight.y);
      ctx.strokeStyle = 'rgba(15, 20, 34, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.restore();
    }

    ctx.restore();
  }

  private drawCurledIndices(
    ctx: CanvasRenderingContext2D,
    cards: readonly DecodedCard[],
    useFourColor: boolean,
    leftAnchor: Point,
    rightAnchor: Point,
    crest: Point,
    lipLeft: Point,
    ease: number,
  ): void {
    const count = cards.length;
    const baseAngle = Math.atan2(rightAnchor.y - lipLeft.y, rightAnchor.x - lipLeft.x) * 0.55;
    const span = Math.hypot(rightAnchor.x - lipLeft.x, rightAnchor.y - lipLeft.y);
    const usableSpan = Math.max(46, Math.min(span * 0.72, count <= 2 ? 78 : 122));
    const fontSize = count <= 2 ? 27 : count <= 4 ? 21 : 17;
    const suitSize = count <= 2 ? 20 : count <= 4 ? 16 : 13;

    // Anchor near the bottom-left inner curve; as curl rises, indices smoothly emerge
    const centerBaseX = (lipLeft.x + crest.x) * 0.5 + 14;
    const centerBaseY = (lipLeft.y + crest.y) * 0.5 + 8;

    ctx.save();
    ctx.translate(centerBaseX, centerBaseY);
    ctx.rotate(baseAngle);
    ctx.globalAlpha = Math.max(0, Math.min(1, (ease - 0.08) / 0.22));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const step = count === 1 ? 0 : usableSpan / count;
    const startX = -((count - 1) * step) * 0.35;

    for (let i = 0; i < count; i++) {
      const card = cards[i]!;
      const x = startX + i * step;
      const y = (1 - ease) * 14 - i * 1.5;
      const color = useFourColor ? card.colorFour : card.colorClassic;

      // Delicate card-edge overlap shadow between fanned cards
      if (i > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(20, 28, 48, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - step * 0.5, y - 22);
        ctx.lineTo(x - step * 0.5, y + 24);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = color;
      ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
      ctx.fillText(card.rank, x, y - 6);

      ctx.font = `700 ${suitSize}px -apple-system, BlinkMacSystemFont, "Apple Symbols", Arial, sans-serif`;
      ctx.fillText(card.suitSymbol, x, y + fontSize * 0.58);
    }

    void leftAnchor;
    ctx.restore();
  }

  private drawPerspectiveCardBack(
    ctx: CanvasRenderingContext2D,
    quad: readonly [Point, Point, Point, Point],
    cardBack: TableAppearance['cardBack'],
  ): void {
    // 1. Crisp white card rim
    ctx.save();
    traceRoundedQuad(ctx, quad, 12);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = 'rgba(12, 16, 28, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 2. Inner colored/image back inset matching CardView appearance
    const inner = insetQuad(quad, 0.068, 0.056);

    if (this.backImage && this.backKey === cardBack) {
      ctx.save();
      traceRoundedQuad(ctx, insetQuad(quad, 0.018, 0.015), 10);
      ctx.clip();
      const [tl, tr, br, bl] = quad;
      const cx = (tl.x + tr.x + br.x + bl.x) / 4;
      const cy = (tl.y + tr.y + br.y + bl.y) / 4;
      const topAngle = Math.atan2(tr.y - tl.y, tr.x - tl.x);
      ctx.translate(cx, cy);
      ctx.rotate(topAngle);
      ctx.scale(1, 0.86);
      ctx.drawImage(this.backImage, -82, -104, 164, 208);
      ctx.restore();
      ctx.restore();
      return;
    }

    const fill = cardBack === 'original' ? cardBackColors.red : cardBackColors[cardBack];
    traceRoundedQuad(ctx, inner, 8);
    ctx.fillStyle = fill;
    ctx.fill();

    // Subtle directional lighting across the tilted card surface for 3D depth
    const [tl, , br] = inner;
    const sheen = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
    ctx.fillStyle = sheen;
    ctx.fill();

    // Delicate inner border hairline matching clean card-back styling
    const hairline = insetQuad(inner, 0.05, 0.045);
    traceRoundedQuad(ctx, hairline, 5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  destroy(): void {
    this.destroyed = true;
    this.stopTimers();
    this.settingsOff?.();
    this.settingsOff = undefined;
    this.mesh?.destroy();
    window.removeEventListener('pointerup', this.onWindowPointerUp, true);
    window.removeEventListener('pointercancel', this.onWindowPointerUp, true);
    this.machine.reset();
    this.root.remove();
  }
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function offsetQuad(
  quad: readonly [Point, Point, Point, Point],
  dx: number,
  dy: number,
): readonly [Point, Point, Point, Point] {
  return [
    { x: quad[0].x + dx, y: quad[0].y + dy },
    { x: quad[1].x + dx, y: quad[1].y + dy },
    { x: quad[2].x + dx, y: quad[2].y + dy },
    { x: quad[3].x + dx, y: quad[3].y + dy },
  ];
}

function insetQuad(
  quad: readonly [Point, Point, Point, Point],
  uInset: number,
  vInset: number,
): readonly [Point, Point, Point, Point] {
  const bilerp = (u: number, v: number): Point => {
    const top = lerpPoint(quad[0], quad[1], u);
    const bot = lerpPoint(quad[3], quad[2], u);
    return lerpPoint(top, bot, v);
  };
  return [
    bilerp(uInset, vInset),
    bilerp(1 - uInset, vInset),
    bilerp(1 - uInset, 1 - vInset),
    bilerp(uInset, 1 - vInset),
  ];
}

function traceRoundedQuad(
  ctx: CanvasRenderingContext2D,
  quad: readonly [Point, Point, Point, Point],
  radius: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const prev = quad[(i + 3) % 4]!;
    const curr = quad[i]!;
    const next = quad[(i + 1) % 4]!;
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const len1 = Math.hypot(v1x, v1y) || 1;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y) || 1;
    const r = Math.min(radius, len1 * 0.35, len2 * 0.35);
    const p1 = { x: curr.x + (v1x / len1) * r, y: curr.y + (v1y / len1) * r };
    const p2 = { x: curr.x + (v2x / len2) * r, y: curr.y + (v2y / len2) * r };
    if (i === 0) ctx.moveTo(p1.x, p1.y);
    else ctx.lineTo(p1.x, p1.y);
    ctx.quadraticCurveTo(curr.x, curr.y, p2.x, p2.y);
  }
  ctx.closePath();
}

function traceCurledCornerPath(
  ctx: CanvasRenderingContext2D,
  leftAnchor: Point,
  crest: Point,
  rightAnchor: Point,
  lipLeft: Point,
  lipRight: Point,
): void {
  // Smooth convex arched paper-curl silhouette:
  // rises from leftAnchor up over the arched crest to rightAnchor, then returns along the rounded bottom corner lip.
  const c1: Point = {
    x: leftAnchor.x + (crest.x - leftAnchor.x) * 0.48,
    y: crest.y - 4,
  };
  const c2: Point = {
    x: crest.x + (rightAnchor.x - crest.x) * 0.56,
    y: crest.y - 2,
  };
  ctx.beginPath();
  ctx.moveTo(leftAnchor.x, leftAnchor.y);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, rightAnchor.x, rightAnchor.y);
  ctx.quadraticCurveTo(
    lipRight.x * 0.15 + lipLeft.x * 0.85 + 6,
    lipRight.y * 0.15 + lipLeft.y * 0.85 + 4,
    lipLeft.x,
    lipLeft.y,
  );
  ctx.quadraticCurveTo(
    (lipLeft.x + leftAnchor.x) * 0.5 - 4,
    (lipLeft.y + leftAnchor.y) * 0.5 + 2,
    leftAnchor.x,
    leftAnchor.y,
  );
  ctx.closePath();
}
