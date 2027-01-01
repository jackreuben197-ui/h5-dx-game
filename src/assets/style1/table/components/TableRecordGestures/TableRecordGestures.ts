import { RecordDialogView } from '../RecordDialogView/RecordDialogView.js';
import config from './config.json';
import { gestureBlocked } from '../../../../../core/InputDiagnostics.js';

interface Entry { dialog: RecordDialogView; open: () => void }
interface Drag {
    id: number; x: number; y: number; width: number;
    entry?: Entry; opening: boolean; direction: number; active: boolean;
    distance: number; samples: { x: number; time: number }[];
}
const rules = config.layout;
const controls = 'button,input,select,textarea,a,label,[role="button"],[role="tab"],[role="slider"],[contenteditable],.mx-record-tabs,.mx-record-pages,.mx-mtt-tabs,.mx-mtt-modes,.mx-report-observer-rail,[data-no-record-swipe]';
const tableControls = `${controls},.mx-seat,.mx-actions,.mx-auto-actions,.mx-table-menu,.mx-navigation`;

/** One touch sequence owns exactly one open/close operation, including its rebound. */
export class TableRecordGestures {
    private drag?: Drag;
    private settling = false;
    private guardUntil = 0;
    private edge?: { id: number; x: number; y: number; target: Element; moved: boolean };
    private disposed = false;
    private readonly doc: Document;
    constructor(private readonly root: HTMLElement, private readonly history: Entry, private readonly report: () => Entry) {
        this.doc = root.ownerDocument;
        root.addEventListener('touchstart', this.start, { capture: true, passive: false });
        this.doc.addEventListener('touchmove', this.move, { capture: true, passive: false });
        this.doc.addEventListener('touchend', this.end, true);
        this.doc.addEventListener('touchcancel', this.cancel, true);
        this.doc.addEventListener('click', this.click, true);
        this.doc.addEventListener('visibilitychange', this.cancel);
        this.doc.defaultView?.addEventListener('blur', this.cancel);
        this.doc.defaultView?.addEventListener('resize', this.cancel);
    }
    private visible(entry: Entry): boolean { return !entry.dialog.root.hidden; }
    private blocked(entry?: Entry): boolean {
        return Array.from(this.root.querySelectorAll<HTMLElement>('.mx-dialog-overlay')).some(node =>
            node !== entry?.dialog.root && !node.hidden && node.getClientRects().length > 0 &&
            getComputedStyle(node).pointerEvents !== 'none' && getComputedStyle(node).visibility !== 'hidden');
    }
    private consume(event: Event): void {
        if(event.type==='click'||event.type==='touchstart')gestureBlocked();
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
    }
    private start = (event: TouchEvent): void => {
        if (this.settling) { this.consume(event); return; }
        if (event.touches.length !== 1) { this.abort(); return; }
        this.edge = undefined;
        this.guardUntil = 0;
        const target = event.target;
        if (!(target instanceof Element)) return;
        const report = this.report();
        const entry = [this.history, report].find(value => this.visible(value));
        if (this.blocked(entry) || target.closest(entry ? controls : tableControls)) return;
        // Only empty table space or the currently open record surface can start a drag.
        if (entry && !entry.dialog.root.contains(target)) return;
        const touch = event.touches[0]!;
        const view = this.doc.defaultView;
        const screenWidth = view?.visualViewport?.width ?? view?.innerWidth ?? this.root.clientWidth;
        if (touch.clientX < rules.browserEdge || touch.clientX > screenWidth - rules.browserEdge) {
            // Safari decides history navigation at touchstart. Cancel eligible edge touches
            // immediately, without starting a drawer or hijacking controls/scroll rails.
            if (event.cancelable) event.preventDefault();
            this.edge = { id: touch.identifier, x: touch.clientX, y: touch.clientY, target, moved: false };
            return;
        }
        this.drag = { id: touch.identifier, x: touch.clientX, y: touch.clientY,
            width: this.root.getBoundingClientRect().width, entry, opening: !entry,
            direction: entry === this.history ? 1 : -1, active: false, distance: 0,
            samples: [{ x: touch.clientX, time: event.timeStamp }] };
    };
    private move = (event: TouchEvent): void => {
        if (this.edge) {
            const touch = Array.from(event.touches).find(value => value.identifier === this.edge!.id);
            if (touch && Math.hypot(touch.clientX - this.edge.x, touch.clientY - this.edge.y) >= rules.directionSlop) this.edge.moved = true;
            this.consume(event);
            return;
        }
        const drag = this.drag;
        if (!drag) return;
        if (event.touches.length !== 1) { this.abort(); return; }
        const touch = Array.from(event.touches).find(value => value.identifier === drag.id);
        if (!touch) return;
        const dx = touch.clientX - drag.x, dy = touch.clientY - drag.y;
        if (!drag.active) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < rules.directionSlop) return;
            if (Math.abs(dx) < Math.abs(dy) * rules.horizontalRatio ||
                (!drag.opening && dx * drag.direction <= 0)) { this.drag = undefined; return; }
            if (drag.opening) {
                drag.entry = dx < 0 ? this.history : this.report();
                drag.direction = dx < 0 ? -1 : 1;
            }
            if (this.blocked(drag.opening ? undefined : drag.entry)) { this.drag = undefined; return; }
            drag.active = true;
            drag.entry!.dialog.beginSwipe();
            if (drag.opening) drag.entry!.open();
        }
        this.consume(event);
        this.guardUntil = performance.now() + rules.clickGuardMs;
        const dialog = drag.entry!.dialog;
        if (dialog.root.hidden || this.blocked(drag.entry)) { this.abort(); return; }
        const width = dialog.panel.getBoundingClientRect().width;
        drag.distance = Math.max(0, dx * drag.direction);
        const distance = Math.min(width, drag.distance);
        dialog.moveSwipe(drag.opening ? drag.direction * (distance - width) : drag.direction * distance);
        drag.samples.push({ x: touch.clientX, time: event.timeStamp });
        while (drag.samples.length > 2 && event.timeStamp - drag.samples[0]!.time > rules.velocityWindowMs) drag.samples.shift();
    };
    private end = (event: TouchEvent): void => {
        if (this.edge && Array.from(event.changedTouches).some(touch => touch.identifier === this.edge!.id)) {
            const edge = this.edge;
            this.edge = undefined;
            this.consume(event);
            // Cancelling Safari's edge touch also cancels its compatibility click.
            // Restore a stationary tap so the existing mask dismissal keeps working.
            if (!edge.moved && edge.target instanceof HTMLElement) edge.target.click();
            return;
        }
        const drag = this.drag;
        if (!drag || !Array.from(event.changedTouches).some(touch => touch.identifier === drag.id)) return;
        if (!drag.active) { this.drag = undefined; return; }
        this.consume(event);
        const touch = Array.from(event.changedTouches).find(value => value.identifier === drag.id)!;
        const sample = drag.samples[0]!;
        const elapsed = event.timeStamp - sample.time;
        const velocity = elapsed > 0 ? (touch.clientX - sample.x) * drag.direction / elapsed : 0;
        const commit = drag.distance >= drag.width * rules.distanceRatio ||
            (drag.distance >= rules.flickMinDistance && velocity >= rules.flickVelocity);
        this.finish(commit);
    };
    private finish(commit: boolean): void {
        const drag = this.drag;
        this.drag = undefined;
        if (!drag?.active) return;
        const dialog = drag.entry!.dialog;
        this.settling = true;
        this.guardUntil = performance.now() + rules.clickGuardMs;
        const open = drag.opening === commit;
        const width = dialog.panel.getBoundingClientRect().width;
        const offset = open ? 0 : (drag.entry === this.history ? width : -width);
        dialog.settleSwipe(offset, () => {
            if (this.disposed) return;
            if (!open) dialog.dismiss();
            this.settling = false;
        });
        // show(false), destruction or another owner can cancel the animation.
        const animations = dialog.panel.getAnimations();
        void Promise.allSettled(animations.map(animation => animation.finished)).then(() => { this.settling = false; });
    }
    private abort(): void { this.edge = undefined; if (this.drag?.active) this.finish(false); else this.drag = undefined; }
    private cancel = (): void => { this.abort(); };
    private click = (event: MouseEvent): void => {
        if (event.target instanceof Node && this.root.contains(event.target) && event.detail !== 0 &&
            (this.drag?.active || this.settling || performance.now() < this.guardUntil)) this.consume(event);
    };
    destroy(): void {
        this.disposed = true;
        this.edge = undefined;
        this.drag = undefined;
        this.root.removeEventListener('touchstart', this.start, true);
        this.doc.removeEventListener('touchmove', this.move, true);
        this.doc.removeEventListener('touchend', this.end, true);
        this.doc.removeEventListener('touchcancel', this.cancel, true);
        this.doc.removeEventListener('click', this.click, true);
        this.doc.removeEventListener('visibilitychange', this.cancel);
        this.doc.defaultView?.removeEventListener('blur', this.cancel);
        this.doc.defaultView?.removeEventListener('resize', this.cancel);
    }
}
