/** CMS image animation (GIF/WebP/APNG). Fall back only to another CMS URL. */
export class RemoteEmojiImage {
    private generation = 0;
    private timer?: ReturnType<typeof setTimeout>;
    constructor(readonly image: HTMLImageElement) { image.draggable = false; image.alt = ''; }
    load(urls: readonly string[], ready: () => void = () => {}, failed: () => void = () => {}): void {
        this.clear();
        const generation = this.generation;
        let attempt = 0;
        const next = () => {
            if (generation !== this.generation) return;
            clearTimeout(this.timer);
            const url = urls[attempt++];
            if (!url) { this.clear(); failed(); return; }
            const current = attempt;
            const valid = () => generation === this.generation && current === attempt;
            this.image.onload = () => {
                if (!valid()) return;
                clearTimeout(this.timer); this.image.onload = this.image.onerror = null;
                this.image.hidden = false; ready();
            };
            this.image.onerror = () => { if (valid()) next(); };
            this.timer = setTimeout(() => { if (valid()) next(); }, 15000);
            this.image.src = url;
        };
        next();
    }
    clear(): void {
        this.generation++; clearTimeout(this.timer); this.timer = undefined;
        this.image.onload = this.image.onerror = null;
        this.image.hidden = true; this.image.removeAttribute('src');
    }
    destroy(): void { this.clear(); this.image.remove(); }
}
