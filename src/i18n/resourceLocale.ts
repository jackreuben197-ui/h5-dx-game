/** CMS language codes, including H5/CC's historical short aliases. */
export function normalizeResourceLocale(language: string): string | undefined {
    const value = String(language || '').trim().toLowerCase().replace(/_/g, '-');
    if (['cn', 'zh-cn', 'zh-hans', 'zh-hans-cn'].includes(value)) return 'zh_CN';
    if (['zh', 'tw', 'hk', 'zh-tw', 'zh-hk', 'zh-hant', 'zh-hant-tw'].includes(value)) return 'zh_TW';
    const aliases: Record<string, string> = {en:'en_US',pt:'pt_BR',br:'pt_BR',de:'de_DE',es:'es_ES',fr:'fr_FR',hi:'hi_IN',it:'it_IT',ja:'ja_JP',jp:'ja_JP',ko:'ko_KR',kr:'ko_KR',ru:'ru_RU',th:'th_TH',vi:'vi_VN',vn:'vi_VN'};
    return aliases[value] ?? aliases[value.split('-')[0]!];
}
