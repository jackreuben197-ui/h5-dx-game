import i18n from '@silenthill/h5-cc-i18n';
import { normalizeResourceLocale } from './resourceLocale.js';
import { supplement } from './supplement.js';
import { formatClubCoinText } from './clubCoinText.js';
type Refreshable = { refreshLanguage(): void };
/** CC i18nMgr: same locale aliases and shared package; DOM listeners replace cc.Label. */
export class i18nMgr {
  static language = 'cn';
  private static resourceLocale?: string;
  private static requestedLanguage?: string;
  static getResourceLocale(): string { return this.resourceLocale ?? normalizeResourceLocale(this.getCurrentLocale()) ?? 'zh_CN'; }
  private static fallback?: typeof import('@silenthill/h5-cc-i18n/runtime').default;
  private static pending?: Promise<void>;
  private static labels = new Set<WeakRef<Refreshable>>();
  private static registrations = 0;
  private static sweep?: Iterator<WeakRef<Refreshable>>;
  private static clubLinkMode?: boolean;
  static setClubLinkMode(enabled: boolean): void {
    if (this.clubLinkMode === enabled) return;
    this.clubLinkMode = enabled;
    this.refreshAllLabel();
  }
  static register(label: Refreshable): void {
    this.labels.add(new WeakRef(label));
    // Card views churn even when the locale never changes. Sweep at twice the
    // insertion rate with bounded work and no timer or live label refresh.
    if (++this.registrations < 32) return;
    this.registrations = 0;
    this.sweep ??= this.labels.values();
    for (let i = 0; i < 64; i++) {
      const entry = this.sweep.next();
      if (entry.done) {
        this.sweep = undefined;
        break;
      }
      if (!entry.value.deref()) this.labels.delete(entry.value);
    }
  }
  static refreshAllLabel(): void {
    this.sweep = undefined;
    this.registrations = 0;
    for (const ref of [...this.labels]) {
      const label = ref.deref();
      if (label) label.refreshLanguage(); else this.labels.delete(ref);
    }
  }
  static async initLanguage(): Promise<void> {
    if (!this.pending) this.pending = (async () => {
      // Prefer H5 translations, but keep the packaged shared vocabulary for older hosts.
      this.fallback = (await import('@silenthill/h5-cc-i18n/runtime')).default;
      this.setLanguage(this.requestedLanguage || i18n.currentLocale || this.language);
    })();
    return this.pending;
  }
  static getCurrentLocale(): string { return (i18n._instance ? i18n : this.fallback)?.currentLocale ?? 'zh-CN'; }
  static isCN(): boolean { return this.language === 'cn'; }
  static setLanguage(language: string): boolean {
    const resourceLocale = normalizeResourceLocale(language);
    if (!resourceLocale) return false;
    this.resourceLocale = resourceLocale;
    this.requestedLanguage = language;
    const normalized = String(language || '').trim().toLowerCase().replace(/_/g, '-');
    let code: string, locale: string;
    if (['cn','zh-cn','zh-hans'].includes(normalized)) { code='cn'; locale=i18n.LANG_ZH_CN; }
    else if (['zh','tw','hk','zh-tw','zh-hk','zh-hant'].includes(normalized)) { code='zh'; locale=i18n.LANG_ZH_TW; }
    else if (normalized === 'en' || normalized.startsWith('en-')) { code='en'; locale=i18n.LANG_EN; }
    else if (['pt','br'].includes(normalized) || normalized.startsWith('pt-')) { code='pt'; locale=i18n.LANG_PT; }
    // The shared text package currently has four languages; CMS resources support all 14.
    else { this.refreshAllLabel(); return true; }
    this.language = code;
    if (i18n._instance) i18n.setLocale(locale);
    this.fallback?.setLocale(locale);
    this.refreshAllLabel();
    return true;
  }
  static Get(key: string, params: readonly (string | number)[] = [], fallback = key): string {
    const local = supplement[key]?.[this.language];
    const hosted = local === undefined && i18n._instance ? i18n.get(key, '') : '';
    let value = local ?? (hosted && hosted !== key ? hosted : this.fallback?.get(key, fallback)) ?? fallback;
    if (key !== 'UICommon_Coin' && value !== key) value = formatClubCoinText(value, this.Get('UICommon_Coin'));
    value = value.replace(/\\n/g, '\n');
    params.forEach((param, index) => { value = value.split(`{${index}}`).join(String(param)).replace('##', String(param)); });
    return value;
  }
  static _getLabel(key: string): string { return this.Get(key); }
}
