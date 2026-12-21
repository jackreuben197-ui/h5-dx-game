import { componentBox } from '../../ComponentBox.js';
import config from './config.json';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import type { SeatCountdown } from '../../../../../core/types.js';
import { element } from '../../dom.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { tableDiagnostics } from '../../../../../logic/TableDiagnostics.js';

const balancedRingOutset = Number.parseFloat(config.layout.css['balanced-ring-outset']);
const balancedHalfStroke = Number.parseFloat(config.layout.css['balanced-ring-stroke']) / 2;
const cornerRatio = Number(config.layout.css['ring-corner-ratio']);
/** CC ShiningPathTimer Circle branch: 24 points, 199px track, 8px path thickness.
 * Only cc.Sprite.fillRange/handle positioning become DOM mask/transform.
 */
export class SeatCountdownView {
  readonly root = componentBox(element('div', 'mx-seat-timer'),config);
  private ring = element('div', 'mx-seat-timer-ring');
  private handle = element('div', 'mx-seat-timer-dot');
  private texture = element('div', 'mx-seat-timer-texture');
  private keepLabel = element('span', 'mx-seat-keep-label');
  private keepSeconds = element('span', 'mx-seat-keep-seconds');
  private points: { x: number; y: number }[] = [];
  private lengths: number[] = [];
  private totalLength = 0;
  private timer?: SeatCountdown;
  private keep = false;
  private frame = 0;
  private visualStep = -1;
  constructor(private readonly rounded=false) {
    this.root.classList.toggle('mx-seat-timer-rounded',rounded);
    this.root.hidden = true; i18nLabel.bind(this.root, () => i18nMgr.Get("MX_ActionCountdown", [], "操作倒计时"), 'aria-label');
    SpriteAtlas.mask(this.texture, config.paths.timerRing, config.layout.actionColor); SpriteAtlas.mask(this.handle, config.paths.timerDot, config.layout.actionColor);
    this.ring.append(this.texture);
    this.root.append(this.ring, this.handle, this.keepLabel, this.keepSeconds);
    for (let i = 0; i < config.layout.points; i++) {
      const radian = (90 - i / config.layout.points * 360) * Math.PI / 180;
      let x = Math.round(Math.cos(radian) * 50 * 100) / 100 * config.layout.diameter / 100;
      let y = Math.round(Math.sin(radian) * 50 * 100) / 100 * config.layout.diameter / 100;
      const length = Math.hypot(x, y); x -= x / length * config.layout.pathInset; y -= y / length * config.layout.pathInset;
      this.points.push({ x, y });
    }
    this.points.push({ ...this.points[0]! });
    for (let i = 0; i < this.points.length - 1; i++) {
      const a = this.points[i]!, b = this.points[i + 1]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      this.lengths.push(length); this.totalLength += length;
    }
  }
  render(timer?: SeatCountdown, keep = false, delayLeave = false): void {
    i18nLabel.bind(this.keepLabel, () => i18nMgr.Get(delayLeave ? 'UIDelayLeave' : 'UITesas_Leave', [], delayLeave ? '暂离' : '留座'));
    if (timer && this.timer?.deadline === timer.deadline && this.timer.totalTime === timer.totalTime && this.keep === keep) return;
    this.stop();
    this.keep = keep;
    this.root.dataset.kind = keep ? 'keep' : 'action';
    if (!timer || timer.totalTime <= 0 || timer.deadline <= Date.now() / 1000) {
      this.ring.hidden = true; this.handle.hidden = true;
      this.keepSeconds.textContent = '';
      this.root.hidden = !keep;
      return;
    }
    this.ring.hidden = false; this.handle.hidden = false;
    const color=keep?config.layout.keepColor:`var(--mx-action-countdown-color, ${config.layout.actionColor})`;
    this.root.style.setProperty('--mx-countdown-color',color);
    this.texture.style.backgroundColor = color;
    this.handle.style.backgroundColor = color;
    this.timer = timer; this.root.hidden = false; this.update();
  }
  private update = (): void => {
    if (!this.timer) return;
    const remaining = Math.max(0, this.timer.deadline - Date.now() / 1000);
    if (remaining <= 0) { this.stop(); return; }
    const timeProgress = Math.min(1, remaining / this.timer.totalTime);
    const ballProgress = 1 - timeProgress;
    const table = this.root.closest<HTMLElement>('.mx-table');
    // Share one visual step for the mask and its endpoint, independent of the deadline.
    const step = Math.floor(ballProgress * config.layout.progressSteps);
    if (step !== this.visualStep) {
      this.visualStep = step;
      const angle = step * 360 / config.layout.progressSteps;
      this.ring.style.maskImage = `conic-gradient(from 0deg, transparent 0deg ${angle}deg, #000 ${angle}deg 360deg)`;
      this.positionDot(step / config.layout.progressSteps, table);
    }
    const seconds = String(Math.ceil(remaining));
    if (this.root.dataset.remaining !== seconds) this.root.dataset.remaining = seconds;
    if (this.keep && this.keepSeconds.textContent !== `${seconds}s`) this.keepSeconds.textContent = `${seconds}s`;
    tableDiagnostics(table)?.countdown(this.root, remaining, this.timer.deadline, this.timer.seat, this.keep);
    this.frame = requestAnimationFrame(this.update);
  };
  private positionDot(ballProgress: number, table: HTMLElement | null): void {
    const balanced=table?.dataset.tableLayout==='balanced';
    const portraitBet=this.rounded&&table?.dataset.orientation!=='landscape'?table?.dataset.bettingLayout:undefined;
    const roundBet=portraitBet==='round',mixedBet=portraitBet==='mixed';
    if(roundBet){
      const angle=ballProgress*Math.PI*2,radius=(config.layout.diameter-config.layout.roundedStroke)/2;
      this.handle.style.transform=`translate(${Math.sin(angle)*radius}px, ${-Math.cos(angle)*radius}px)`;
    }else if(this.rounded||balanced){
      // Align the endpoint center with the middle of the rounded progress stroke.
      const angle=ballProgress*Math.PI*2,dx=Math.sin(angle),dy=-Math.cos(angle);
      const balancedPortrait=balanced&&!this.rounded&&table.dataset.orientation==='portrait';
      const halfStroke=balanced&&!this.rounded?balancedHalfStroke:mixedBet?config.layout.roundedStroke/2:config.layout.roundedStroke;
      const outset=balancedPortrait?balancedRingOutset:0;
      const half=config.layout.diameter/2+outset-halfStroke;
      const halfY=mixedBet?config.layout.diameter/2*config.layout.bettingMixedAspect-halfStroke:half;
      const radius=mixedBet?config.layout.bettingMixedRadius*config.layout.diameter-halfStroke:config.layout.diameter*cornerRatio+outset-halfStroke;
      const corner=half-radius,cornerY=halfY-radius;
      let distance=Math.min(half/Math.max(1e-8,Math.abs(dx)),halfY/Math.max(1e-8,Math.abs(dy)));
      if(Math.abs(dx*distance)>corner&&Math.abs(dy*distance)>cornerY){
        const projection=Math.abs(dx)*corner+Math.abs(dy)*cornerY;
        distance=projection+Math.sqrt(Math.max(0,projection*projection-corner*corner-cornerY*cornerY+radius*radius));
      }
      this.handle.style.transform=`translate(${dx*distance}px, ${dy*distance}px)`;
      return;
    }
    let target = ballProgress * this.totalLength;
    for (let i = 0; i < this.lengths.length; i++) {
      const length = this.lengths[i]!;
      if (target <= length) {
        const a = this.points[i]!, b = this.points[i + 1]!, progress = target / length;
        const x = a.x + (b.x - a.x) * progress, y = a.y + (b.y - a.y) * progress;
        const angle = -Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
        this.handle.style.transform = `translate(${x}px, ${-y}px) rotate(${angle}deg)`;
        break;
      }
      target -= length;
    }
  }
  stop(): void { cancelAnimationFrame(this.frame); this.frame = 0; this.visualStep = -1; this.timer = undefined; this.root.hidden = true; }
  destroy(): void { this.stop(); this.root.remove(); }
}
