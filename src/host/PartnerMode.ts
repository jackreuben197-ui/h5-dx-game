export interface PartnerFeature {
  key: string;
  action: 'show' | 'hide' | 'redirect';
  url?: string;
  open_mode?: string;
}

/** UI policy supplied by H5. Server authorization and channel fee rules remain authoritative. */
export class PartnerMode {
  private partnerId = 0;
  private token = '';
  initializing = false;
  private features: Record<string, PartnerFeature> = {};
  private navigate?: (key: string) => void;
  private listeners = new Set<() => void>();
  set(payload: Record<string, unknown>, navigate: (key: string) => void): void {
    this.partnerId = Number(payload.partnerId) || 0;
    this.token = typeof payload.token === 'string' ? payload.token : '';
    this.initializing = this.partnerId > 0 && payload.initializing === true;
    this.features = {};
    this.navigate = navigate;
    if (this.partnerId > 0) {
      for (const [key, value] of Object.entries(
        (payload.features ?? {}) as Record<string, PartnerFeature>,
      )) {
        if (value && ['show', 'hide', 'redirect'].includes(value.action))
          this.features[key] = { ...value, key };
      }
      this.features.recharge ??= {
        key: 'recharge',
        action: payload.hideRecharge === false ? 'show' : 'hide',
      };
      this.features.diamond ??= {
        key: 'diamond',
        action: payload.hideDiamond === false ? 'show' : 'hide',
      };
    }
    this.changed();
  }
  clear(): void {
    this.partnerId = 0;
    this.token = '';
    this.initializing = false;
    this.features = {};
    this.navigate = undefined;
    this.changed();
  }
  clearForToken(token: string): void {
    if (!token || (this.token && this.token !== token)) this.clear();
  }
  matchesToken(token: string): boolean {
    return this.partnerId > 0 && this.token === token;
  }
  isHidden(key: string): boolean {
    return this.partnerId > 0 && this.features[key]?.action === 'hide';
  }
  get isActive(): boolean {
    return this.partnerId > 0;
  }
  get blocksPurchase(): boolean {
    return (
      this.isHidden('diamond') || (this.partnerId > 0 && this.features.recharge?.action !== 'show')
    );
  }
  intercept(key: string): boolean {
    if (this.partnerId <= 0) return false;
    const rule = this.features[key];
    if (rule?.action === 'redirect') {
      this.navigate?.(key);
      return true;
    }
    return rule?.action === 'hide';
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private changed(): void {
    if (typeof window !== 'undefined')
      (window as unknown as Record<string, unknown>).__MX_PARTNER_HIDE_RECHARGE__ =
        this.blocksPurchase;
    for (const listener of this.listeners) listener();
  }
}
export const partnerMode = new PartnerMode();
