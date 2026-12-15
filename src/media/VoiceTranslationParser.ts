export type VoiceLangCode = 'zh-CN' | 'en-US' | 'pt-BR';

export interface VoiceSubtitleEntry {
  readonly id: string;
  readonly speakerUid: number;
  readonly sourceLang: string;
  readonly targetLang: VoiceLangCode;
  readonly text: string;
  readonly originalText: string;
  readonly isFinal: boolean;
  readonly timestamp: number;
}

export function normalizeViewerLang(i18nLang: string): VoiceLangCode {
  const v = String(i18nLang || '').trim().toLowerCase().replace(/_/g, '-');
  if (v === 'en' || v.startsWith('en-')) return 'en-US';
  if (v === 'pt' || v === 'br' || v.startsWith('pt-')) return 'pt-BR';
  return 'zh-CN';
}

export function normalizeSourceLang(raw?: string): string {
  const v = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!v) return '';
  if (v === 'cn' || v === 'zh' || v === 'tw' || v === 'hk' || stringsPrefix(v, 'zh-')) return 'zh-CN';
  if (v === 'en' || stringsPrefix(v, 'en-')) return 'en-US';
  if (v === 'pt' || v === 'br' || stringsPrefix(v, 'pt-')) return 'pt-BR';
  return raw || '';
}

function stringsPrefix(value: string, prefix: string): boolean {
  return value.startsWith(prefix);
}

export function shortLangTag(lang: string): string {
  const norm = normalizeSourceLang(lang);
  if (norm === 'zh-CN') return 'ZH';
  if (norm === 'en-US') return 'EN';
  if (norm === 'pt-BR') return 'PT';
  return lang ? lang.slice(0, 2).toUpperCase() : '?';
}

async function decodePayloadToText(payload: Uint8Array): Promise<string> {
  let bytes = payload;
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    bytes = new Uint8Array(buffer);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

interface RawSegment {
  text?: string;
  isFinal?: boolean;
  is_final?: boolean;
}

interface RawTranslationItem {
  lang?: string;
  language?: string;
  text?: string;
  texts?: string | string[];
  isFinal?: boolean;
  is_final?: boolean;
}

type RawTranslationsField = Record<string, string> | RawTranslationItem | RawTranslationItem[];

interface RawSttMessage {
  data_type?: string;
  uid?: number | string;
  language?: string;
  source_lang?: string;
  sourceLang?: string;
  text?: string;
  time?: number;
  textTs?: number;
  text_ts?: number;
  sentenceId?: number;
  sentence_id?: number;
  isFinal?: boolean;
  is_final?: boolean;
  trans?: RawTranslationsField;
  translations?: RawTranslationsField;
  translation?: {
    uid?: number | string;
    sourceLang?: string;
    source_lang?: string;
    language?: string;
    time?: number;
    textTs?: number;
    text_ts?: number;
    sentenceId?: number;
    sentence_id?: number;
    trans?: RawTranslationsField;
    translations?: RawTranslationsField;
    results?: RawTranslationsField;
  };
  transcript?: {
    uid?: number | string;
    language?: string;
    text?: string;
    time?: number;
    textTs?: number;
    text_ts?: number;
    sentenceId?: number;
    sentence_id?: number;
    isFinal?: boolean;
    is_final?: boolean;
    results?: RawSegment[];
    trans?: RawTranslationsField;
    translations?: RawTranslationsField;
  };
  translate?: {
    uid?: number | string;
    sourceLang?: string;
    source_lang?: string;
    language?: string;
    time?: number;
    textTs?: number;
    text_ts?: number;
    sentenceId?: number;
    sentence_id?: number;
    trans?: RawTranslationsField;
    translations?: RawTranslationsField;
    results?: RawTranslationsField;
  };
}

function joinTextField(text?: string, texts?: string | string[]): string {
  if (typeof text === 'string' && text.trim()) return text.trim();
  if (typeof texts === 'string' && texts.trim()) return texts.trim();
  if (Array.isArray(texts)) {
    return texts.map(t => String(t || '').trim()).filter(Boolean).join(' ').trim();
  }
  return '';
}

function pickTranslation(
  translations: RawTranslationsField | undefined,
  viewerLang: VoiceLangCode,
): { text: string; isFinal?: boolean } | undefined {
  if (!translations) return undefined;
  if (Array.isArray(translations)) {
    for (const item of translations) {
      if (!item || typeof item !== 'object') continue;
      const lang = normalizeSourceLang(item.lang || item.language);
      const txt = joinTextField(item.text, item.texts);
      if (lang === viewerLang && txt) {
        return { text: txt, isFinal: item.isFinal ?? item.is_final };
      }
    }
    return undefined;
  }
  if (typeof translations === 'object') {
    // Single Agora v1 trans object: { lang: "en-US", texts: "Hello", is_final: true }
    const single = translations as RawTranslationItem;
    if (single.lang || single.language || single.texts !== undefined) {
      const lang = normalizeSourceLang(single.lang || single.language);
      const txt = joinTextField(single.text, single.texts);
      if (lang === viewerLang && txt) {
        return { text: txt, isFinal: single.isFinal ?? single.is_final };
      }
      return undefined;
    }
    // Map format: { "en-US": "Hello", "zh-CN": "你好" }
    for (const [k, v] of Object.entries(translations as Record<string, string>)) {
      if (normalizeSourceLang(k) === viewerLang && typeof v === 'string' && v.trim()) {
        return { text: v.trim() };
      }
    }
  }
  return undefined;
}

/**
 * Parses an Agora STT JSON stream-message payload into a viewer-targeted subtitle entry.
 * Supports Agora STT v1 enableJsonProtocol formats (`trans`, `translate`, `translation`, `translations`, `transcript`).
 * Returns null if the message is not a valid STT payload, is spoken by self, or has no text for viewerLang.
 */
export async function parseAgoraVoiceSubtitle(
  payload: Uint8Array,
  myUid: number,
  viewerI18nLang: string,
  now = Date.now(),
): Promise<VoiceSubtitleEntry | null> {
  if (!payload || payload.length === 0) return null;
  let rawText: string;
  try {
    rawText = await decodePayloadToText(payload);
  } catch {
    return null;
  }
  let msg: RawSttMessage;
  try {
    msg = JSON.parse(rawText) as RawSttMessage;
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;

  const viewerLang = normalizeViewerLang(viewerI18nLang);

  // Format 1: nested `translate` or `translation` object
  const nestedTranslate = msg.translate ?? msg.translation;
  if (nestedTranslate) {
    const speakerUid = Number(nestedTranslate.uid ?? msg.uid ?? 0);
    if (!speakerUid || speakerUid === myUid) return null;
    const picked = pickTranslation(
      nestedTranslate.trans ?? nestedTranslate.translations ?? nestedTranslate.results,
      viewerLang,
    );
    if (!picked) return null;
    const sourceLang = normalizeSourceLang(
      nestedTranslate.sourceLang || nestedTranslate.source_lang || nestedTranslate.language || msg.language,
    );
    const sentenceId =
      nestedTranslate.sentenceId ??
      nestedTranslate.sentence_id ??
      nestedTranslate.time ??
      nestedTranslate.textTs ??
      nestedTranslate.text_ts ??
      now;
    return {
      id: `${speakerUid}:${sentenceId}`,
      speakerUid,
      sourceLang,
      targetLang: viewerLang,
      text: picked.text,
      originalText: '',
      isFinal: picked.isFinal ?? true,
      timestamp: now,
    };
  }

  // Format 2: top-level `data_type === 'translate'` or top-level `trans` / `translations`
  if (msg.data_type === 'translate' || msg.trans || msg.translations) {
    const speakerUid = Number(msg.uid ?? 0);
    if (!speakerUid || speakerUid === myUid) return null;
    const picked = pickTranslation(msg.trans ?? msg.translations, viewerLang);
    if (!picked) return null;
    const sourceLang = normalizeSourceLang(msg.sourceLang || msg.source_lang || msg.language);
    const sentenceId = msg.sentenceId ?? msg.sentence_id ?? msg.time ?? msg.textTs ?? msg.text_ts ?? now;
    return {
      id: `${speakerUid}:${sentenceId}`,
      speakerUid,
      sourceLang,
      targetLang: viewerLang,
      text: picked.text,
      originalText: (msg.text || '').trim(),
      isFinal: picked.isFinal ?? msg.isFinal ?? msg.is_final ?? true,
      timestamp: now,
    };
  }

  // Format 3: nested `transcript` object (may also carry inline `trans`/`translations`)
  if (msg.transcript) {
    const t = msg.transcript;
    const speakerUid = Number(t.uid ?? msg.uid ?? 0);
    if (!speakerUid || speakerUid === myUid) return null;
    const sourceLang = normalizeSourceLang(t.language);
    const parts = Array.isArray(t.results) && t.results.length > 0 ? t.results : [{ text: t.text, isFinal: t.isFinal ?? t.is_final }];
    const original = parts.map(p => (p.text || '').trim()).filter(Boolean).join(' ').trim();
    const picked = pickTranslation(t.trans ?? t.translations, viewerLang);
    if (!original && !picked) return null;
    const isFinal = picked?.isFinal ?? parts.some(p => p.isFinal || p.is_final);
    const sentenceId = t.sentenceId ?? t.sentence_id ?? t.time ?? t.textTs ?? t.text_ts ?? now;
    return {
      id: `${speakerUid}:${sentenceId}`,
      speakerUid,
      sourceLang,
      targetLang: viewerLang,
      text: picked?.text || (sourceLang === viewerLang ? original : ''),
      originalText: original,
      isFinal,
      timestamp: now,
    };
  }

  // Format 4: flat `transcribe` packet
  if (msg.data_type === 'transcribe' && msg.text?.trim()) {
    const speakerUid = Number(msg.uid ?? 0);
    if (!speakerUid || speakerUid === myUid) return null;
    const sourceLang = normalizeSourceLang(msg.language);
    const text = msg.text.trim();
    const sentenceId = msg.sentenceId ?? msg.sentence_id ?? msg.time ?? msg.textTs ?? msg.text_ts ?? now;
    return {
      id: `${speakerUid}:${sentenceId}`,
      speakerUid,
      sourceLang,
      targetLang: viewerLang,
      text: sourceLang === viewerLang ? text : '',
      originalText: text,
      isFinal: msg.isFinal ?? msg.is_final ?? false,
      timestamp: now,
    };
  }

  return null;
}
