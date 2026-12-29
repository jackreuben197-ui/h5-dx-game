import { element } from '../../dom.js';

/** Keep each numeric line inside its column without changing the column width. */
export class ReportValueFitter {
    private values = new Map<HTMLElement, HTMLElement>();
    private observer = new ResizeObserver(() => this.refresh());
    private frame = 0;

    wrap(value: string | HTMLElement): HTMLElement {
        const viewport = element('span', 'mx-report-value');
        const text = element('span', 'mx-report-value-text');
        text.append(value);
        viewport.append(text);
        this.values.set(viewport, text);
        this.observer.observe(viewport);
        this.observer.observe(text);
        return viewport;
    }

    private refresh(): void {
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            // Read every width before changing any transform on the open report.
            const updates: [HTMLElement, string][] = [];
            for (const [viewport, text] of this.values) {
                const available = viewport.clientWidth;
                const natural = text.offsetWidth;
                if (!available || !natural) continue;
                const scale = Math.min(1, available / natural);
                const transform = `scale(${scale})`;
                if (text.style.transform !== transform) updates.push([text, transform]);
            }
            for (const [text, transform] of updates) text.style.transform = transform;
        });
    }

    prune(root: HTMLElement): void {
        for (const [viewport, text] of this.values) {
            if (root.contains(viewport)) continue;
            this.observer.unobserve(viewport);
            this.observer.unobserve(text);
            this.values.delete(viewport);
        }
    }

    clear(): void {
        this.observer.disconnect();
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.values.clear();
    }
}
