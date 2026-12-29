import { activeProbe } from '../../../core/CrashProbe.js';
import cardConfig from './components/CardView/config.json';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
declare const __DX_BUILD_TIME__: number;
import { DeskBackgroundView } from './components/DeskBackgroundView/DeskBackgroundView.js';
import { SpineEffects } from '../effects/SpineEffects.js';
import { usesReducedTableRendering } from './layouts/stage-scaling.js';
import settings from '../../../data/TexasGamePersonalSettings.js';
import { LoadingAssets } from '../LoadingAssets.js';
import { i18nMgr } from '../../../i18n/i18nMgr.js';
import { resources } from 'virtual:mx-images';
import { effectiveDeskId, selectedDeskId, selectedSolidFelt, type StaticDeskCatalog, type TableUiConfig } from '../../../ui/TableUiConfig.js';
import { retainResourceFootprint } from '../../../logic/ResourceFootprint.js';
export { resources };
// Shared UI stays warm. Loading art and replaceable appearance assets have shorter lifetimes.
const images = new Map<string, HTMLImageElement>();
export function imageStats() {
  let bytes = 0;
  for (const image of images.values()) bytes += image.naturalWidth * image.naturalHeight * 4;
  return { count: images.size, bytes };
}
const cache = new Map<string, Promise<HTMLImageElement>>();
const imageFootprints = new Map<string, () => void>();
function releaseImage(url: string) {
  if (activeProbe && images.has(url)) activeProbe.drops++;
  imageFootprints.get(url)?.();
  imageFootprints.delete(url);
  images.delete(url);
  cache.delete(url);
}
export function decodedImage(url: string): Promise<HTMLImageElement> {
  let task = cache.get(url);
  if (activeProbe) { if (task) activeProbe.hits++; else activeProbe.loads++; }
  if (!task) {
    task = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      images.set(url, image);
      const timer = setTimeout(() => {
        tableDiagnostic('dx.asset', 1, 1);
        image.onerror = image.onload = null;
        image.src = '';
        reject(new Error(i18nMgr.Get("MX_LoadingTimedOutTryAgain", [], "资源加载超时，请重试")));
      }, 15000);
      image.onload = () => {
        clearTimeout(timer);
        image.decode().then(() => {
          if (images.get(url) === image) {
            imageFootprints.set(url, retainResourceFootprint('imageCache', image.naturalWidth * image.naturalHeight * 4));
          }
          resolve(image);
        }, error => { tableDiagnostic('dx.asset', 1, 3); reject(error); });
      };
      image.onerror = () => {
        tableDiagnostic('dx.asset', 1, 2);
        clearTimeout(timer);
        reject(new Error(i18nMgr.Get("MX_TableResourcesFailedToLoadTryAgain", [], "牌桌资源加载失败，请重试")));
      };
      image.src = url;
    }).catch((error) => {
      if (cache.get(url) === task) releaseImage(url);
      throw error;
    });
    cache.set(url, task);
  }
  return task;
}
export async function imageReady(url: string): Promise<void> {
  await decodedImage(url);
}
export function imageURLs(paths:readonly string[]):string[] {
  return [...new Set(paths.map(path=>resources.rawImages[path]??resources.pages[resources.frames[path]?.page??-1]?.url).filter((url):url is string=>!!url))];
}
const decks = [Object.values(cardConfig.paths.faces), Object.values(cardConfig.paths.facesAlt)];
const deckPaths = new Set(decks.flat());
let lastDesk: string | undefined;
// Categorize existing cache entries only. Shared atlas pages are counted once.
let cardPages: Set<string> | undefined;
export function imageBreakdown(root: HTMLElement) {
  cardPages ??= new Set(imageURLs([...deckPaths, cardConfig.paths.back, cardConfig.paths.smallBack]));
  let desk = 0, cards = 0, other = 0, avatar = 0;
  for (const [url, img] of images) {
    const bytes = img.naturalWidth * img.naturalHeight * 4;
    if (url === lastDesk) desk += bytes;
    else if (cardPages.has(url)) cards += bytes;
    else other += bytes;
  }
  const seen = new Set<string>();
  for (const img of root.querySelectorAll<HTMLImageElement>('img.mx-avatar-image')) {
    if (seen.has(img.src)) continue;
    seen.add(img.src);
    avatar += img.naturalWidth * img.naturalHeight * 4;
  }
  return {desk, cards, other, avatar};
}
export function selectDesk(url: string) {
  if (lastDesk && lastDesk !== url) releaseImage(lastDesk);
  lastDesk = url;
}
export function selectDeck(type: number, retain?: TableUiConfig['retainFaceImages']): string[] {
  const index = type === 2 ? 1 : 0;
  const selected = imageURLs(decks[index]!);
  if (retain) {
    retain(selected);
    return [];
  }
  for (const url of imageURLs(decks[1-index]!)) if (!selected.includes(url)) releaseImage(url);
  return selected;
}
export async function prepare(report: (progress: number) => void, preferences = settings, catalog?: StaticDeskCatalog, effectsArt?: import('../../../ui/TableEffectArt.js').TableEffectArt, loadingImages = [LoadingAssets.background, LoadingAssets.track], retain?: TableUiConfig['retainFaceImages']): Promise<void> {
  const start = performance.now();
  if (typeof __DX_BUILD_TIME__ === 'number') tableDiagnostic('dx.build', __DX_BUILD_TIME__);
  tableDiagnostic('dx.load', 0, 0);
  const paths=resources.preloadPaths.filter(path=>!deckPaths.has(path));
  const deskType = effectiveDeskId(preferences.tableAppearance, preferences.deskType, catalog) || selectedDeskId(preferences.deskType, catalog);
  const solidFelt = selectedSolidFelt(preferences.tableAppearance, catalog, preferences.deskType);
  const selectedDesk = solidFelt ?? catalog?.image(deskType) ?? resources.desks[String(deskType)] ?? resources.desk;
  selectDesk(selectedDesk);
  const urls=[...new Set([...selectDeck(preferences.tableCardType, retain),...loadingImages,...imageURLs(paths),selectedDesk])];
  const tasks = urls.map(imageReady);
  // The loading view owns the visible images until the table replaces it.
  for (const url of loadingImages) releaseImage(url);
  if (!usesReducedTableRendering(document)) {
    tasks.push(
      SpineEffects.preload(effectsArt?.seats).catch(error => console.warn('[MX Spine] Preload failed; retry when playing.', error)),
      catalog ? Promise.resolve() : DeskBackgroundView.preload(deskType).catch(error => console.warn('[MX Spine] Desk preload failed; retry on entry.', error)),
    );
  }
  let done = 0;
  try {
    await Promise.all(tasks.map(task => task.then(() => report(++done / tasks.length))));
    tableDiagnostic('dx.load', 1, Math.round(performance.now() - start));
  } catch (error) {
    tableDiagnostic('dx.load', 2, Math.round(performance.now() - start));
    throw error;
  }
}
