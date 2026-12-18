import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import { TableMedia } from '../../../../../media/TableMedia.js';
import { shortLangTag, type VoiceSubtitleEntry } from '../../../../../media/VoiceTranslationParser.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { element } from '../../dom.js';
import { componentBox } from '../../ComponentBox.js';
import config from './config.json';

const SPEAKER_COLORS = ['#00cfa5', '#f5b841', '#60a5fa', '#f472b6', '#a78bfa'];
const MAX_VISIBLE_SPEAKERS = config.layout.maxVisibleSpeakers;

/**
 * Top-center safe-zone multi-speaker voice translation HUD.
 * Uses neutral translucent frosted glass so it stays legible across all 14 light/dark table backgrounds
 * and never overlaps seats, community cards, pot, or bottom action controls.
 */
export class VoiceSubtitleView {
  readonly root = componentBox(element('div', 'mx-voice-subtitle-layer'), config);
  private stack = element('div', 'mx-voice-subtitle-stack');
  private controls = element('div', 'mx-voice-subtitle-controls');
  private toggleBtn = element('button', 'mx-voice-cc-toggle');
  private historyBtn = element('button', 'mx-voice-history-toggle');
  private historyBox = element('div', 'mx-voice-subtitle-history');
  private bindings = new BindingScope(this);
  private expanded = false;

  constructor(private media: TableMedia) {
    this.toggleBtn.type = 'button';
    this.toggleBtn.setAttribute('aria-label', 'Voice Translation Subtitles');
    this.toggleBtn.textContent = 'CC';
    this.toggleBtn.onclick = () => {
      this.media.toggleSubtitle();
    };

    this.historyBtn.type = 'button';
    this.historyBtn.setAttribute('aria-label', 'Voice Translation History');
    this.historyBtn.onclick = () => {
      this.expanded = !this.expanded;
      this.render();
    };

    const topRow = element('div', 'mx-voice-subtitle-toprow');
    this.controls.append(this.toggleBtn, this.historyBtn);
    topRow.append(this.stack, this.controls);
    this.root.append(topRow, this.historyBox);

    this.bindings.bind({ media });
    this.render();
  }

  private resolveSpeakerName(uid: number): string {
    const player = this.media.data.snapshot?.playersList.find(p => p.userRid === uid);
    return player?.name || `Player ${uid}`;
  }

  private speakerColor(uid: number): string {
    return SPEAKER_COLORS[Math.abs(uid) % SPEAKER_COLORS.length]!;
  }

  private formatLangRoute(entry: VoiceSubtitleEntry): string {
    const src = shortLangTag(entry.sourceLang);
    const dst = shortLangTag(entry.targetLang);
    return src && src !== dst ? `${src}→${dst}` : dst;
  }

  @bindEvent(TableMedia.SUBTITLE, 'media')
  onSubtitle(): void {
    this.render();
  }

  @bindEvent(TableMedia.CHANGE, 'media')
  onMediaChange(): void {
    // Speaker volume ticks must not rebuild subtitle rows or reset history scroll.
    if (this.root.hidden !== this.hasActivity) return;
    this.render();
  }

  private get hasActivity(): boolean {
    return this.media.joined && (this.media.voiceTranslationActive || this.media.subtitleHistory.length > 0);
  }

  render(): void {
    const media = this.media;
    this.root.hidden = !this.hasActivity;
    if (this.root.hidden || !media.subtitleEnabled) {
      this.expanded = false;
      this.historyBox.replaceChildren();
      this.stack.replaceChildren();
    }
    if (this.root.hidden) return;

    this.toggleBtn.dataset.active = media.subtitleEnabled ? '1' : '0';
    this.toggleBtn.setAttribute('aria-pressed', String(media.subtitleEnabled));
    this.toggleBtn.title = i18nMgr.Get(
      media.subtitleEnabled ? 'UITexas_Close' : 'UITexas_Open',
      [],
      media.subtitleEnabled ? '关闭转译' : '开启转译',
    );

    const activeList = media.subtitleEnabled ? media.activeSubtitles : [];
    const visible = activeList.slice(0, MAX_VISIBLE_SPEAKERS);
    const overflowCount = Math.max(0, activeList.length - MAX_VISIBLE_SPEAKERS);

    this.stack.hidden = visible.length === 0;
    this.stack.replaceChildren();
    for (const item of visible) {
      const pill = element('div', 'mx-voice-subtitle-pill');
      const head = element('div', 'mx-voice-subtitle-pill-head');
      const dot = element('span', 'mx-voice-subtitle-dot');
      dot.style.backgroundColor = this.speakerColor(item.speakerUid);

      const speaker = element('span', 'mx-voice-subtitle-speaker');
      speaker.textContent = this.resolveSpeakerName(item.speakerUid);

      const badge = element('span', 'mx-voice-subtitle-lang');
      badge.textContent = this.formatLangRoute(item);

      head.append(dot, speaker, badge);

      const text = element('div', 'mx-voice-subtitle-text');
      text.textContent = item.text || item.originalText;

      pill.append(head, text);
      this.stack.append(pill);
    }

    const canExpand = media.subtitleEnabled && media.subtitleHistory.length > 0;
    this.historyBtn.hidden = !canExpand;
    if (canExpand) {
      this.historyBtn.textContent = overflowCount > 0
        ? `+${overflowCount}`
        : (this.expanded ? '▲' : '▼');
    }

    const showHistory = canExpand && this.expanded;
    this.historyBox.hidden = !showHistory;
    if (showHistory) {
      this.historyBox.replaceChildren();
      const recent = media.subtitleHistory.slice(-8).reverse();
      for (const item of recent) {
        const row = element('div', 'mx-voice-subtitle-history-row');
        const head = element('div', 'mx-voice-subtitle-history-head');
        const dot = element('span', 'mx-voice-subtitle-dot');
        dot.style.backgroundColor = this.speakerColor(item.speakerUid);
        const who = element('span', 'mx-voice-subtitle-history-speaker');
        who.textContent = this.resolveSpeakerName(item.speakerUid);
        const badge = element('span', 'mx-voice-subtitle-lang');
        badge.textContent = this.formatLangRoute(item);
        head.append(dot, who, badge);

        const body = element('div', 'mx-voice-subtitle-history-body');
        body.textContent = item.text || item.originalText;
        row.append(head, body);

        if (item.originalText && item.originalText !== body.textContent) {
          const orig = element('div', 'mx-voice-subtitle-original');
          orig.textContent = item.originalText;
          row.append(orig);
        }
        this.historyBox.append(row);
      }
    }
  }

  destroy(): void {
    this.bindings.destroy();
    this.root.remove();
  }
}
