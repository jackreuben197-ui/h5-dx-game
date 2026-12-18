import type { EmojiBroadcastData } from '../data/TexasGameRoomDataEmoji.js';
import type { UserPropData } from '../data/UserPropData.js';
import { normalizeResourceLocale } from '../i18n/resourceLocale.js';
import { GameplayChatPropType } from './GameplayChatPropType.js';

export interface EmojiLangResource { lang: string; animation_url?: string; sound_url?: string; }
export interface EmojiLangConfig { default_lang: string; resources: EmojiLangResource[]; }
export interface EmojiResources { animationUrls: string[]; soundUrl?: string; }

/** Wire IDs only: old broadcasts still identify these CMS prop codes by PropsID. No assets or availability live here. */
const protocolCodes: Record<number, string> = {
    710:'smoke',711:'purpleSmoke',712:'gun',713:'smile',714:'shock',715:'poor',716:'pokePanda',
    717:'amazed',718:'octopus',719:'happyMouse',720:'knifeMan',721:'sadDog',722:'toothlessPanda',
    723:'Whistle',724:'coolDog',725:'scorn',726:'happy',
};
export function emojiProtocolType(propCode: string): number {
    const legacy = Object.entries(protocolCodes).find(([, code]) => code === propCode);
    if (legacy) return Number(legacy[0]);
    const numeric = Number(propCode);
    return /^\d+$/.test(propCode) && Number.isSafeInteger(numeric) && numeric >= 700 ? numeric : 0;
}
export function findEmojiProp(list: UserPropData[], message: Pick<EmojiBroadcastData, 'type' | 'propCode'>): UserPropData | undefined {
    const emojis = list.filter(item => item.propType === GameplayChatPropType.CHAT_PROP);
    if (message.propCode) return emojis.find(item => item.propCode === message.propCode);
    return emojis.find(item => item.propCode === protocolCodes[message.type]) ?? emojis.find(item => item.propCode === String(message.type));
}
const remoteUrl = (value?: string): string | undefined => {
    const url = value?.trim();
    if (!url) return undefined;
    try { return ['https:', 'http:'].includes(new URL(url).protocol) ? url : undefined; }
    catch { return undefined; }
};
/** Resolve each field independently; no language/asset cache and no built-in fallback. */
export function resolveEmojiResources(config: EmojiLangConfig | null | undefined, language: string): EmojiResources | null {
    if (!config || !Array.isArray(config.resources)) return null;
    const currentLang = normalizeResourceLocale(language);
    const fallback = config.resources.find(item => item.lang === config.default_lang);
    const current = currentLang ? config.resources.find(item => item.lang === currentLang) : undefined;
    const animationUrls = [...new Set([remoteUrl(current?.animation_url), remoteUrl(fallback?.animation_url)].filter((url): url is string => !!url))];
    if (!animationUrls.length) return null;
    return { animationUrls, soundUrl: remoteUrl(current?.sound_url) || remoteUrl(fallback?.sound_url) };
}
