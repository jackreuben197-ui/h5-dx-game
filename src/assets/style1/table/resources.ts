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
import { effectiveDeskId, selectedDeskId, selectedSolidFelt, type StaticDeskCatalog } from '../../../ui/TableUiConfig.js';
export { resources };
// Retain decoded source images for the lifetime of this client module.
const images = new Map<string, HTMLImageElement>();
let imageBytes = 0;
export function imageStats() { return { count: images.size, bytes: imageBytes }; }
const cache = new Map<string, Promise<void>>();
export function imageReady(url: string): Promise<void> {
  let task = cache.get(url);
  if (!task) {
    task = new Promise<void>((resolve, reject) => {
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
          imageBytes += image.naturalWidth * image.naturalHeight * 4;
          resolve();
        }, error => { tableDiagnostic('dx.asset', 1, 3); reject(error); });
      };
      image.onerror = () => {
        tableDiagnostic('dx.asset', 1, 2);
        clearTimeout(timer);
        reject(new Error(i18nMgr.Get("MX_TableResourcesFailedToLoadTryAgain", [], "牌桌资源加载失败，请重试")));
      };
      image.src = url;
    }).catch((error) => {
      cache.delete(url);
      images.delete(url);
      throw error;
    });
    cache.set(url, task);
  }
  return task;
}
export async function decodedImage(url: string): Promise<HTMLImageElement> {
  await imageReady(url);
  return images.get(url)!;
}
export function imageURLs(paths:readonly string[]):string[] {
  return [...new Set(paths.map(path=>resources.rawImages[path]??resources.pages[resources.frames[path]?.page??-1]?.url).filter((url):url is string=>!!url))];
}
export async function prepare(report: (progress: number) => void, preferences = settings, catalog?: StaticDeskCatalog, effectsArt?: import('../../../ui/TableEffectArt.js').TableEffectArt, loadingImages = [LoadingAssets.background, LoadingAssets.track]): Promise<void> {
  const start = performance.now();
  if (typeof __DX_BUILD_TIME__ === 'number') tableDiagnostic('dx.build', __DX_BUILD_TIME__);
  tableDiagnostic('dx.load', 0, 0);
  const alternate=new Set(Object.values(cardConfig.paths.facesAlt));
  const paths=resources.preloadPaths.filter(path=>preferences.tableCardType===2||!alternate.has(path));
  const deskType = effectiveDeskId(preferences.tableAppearance, preferences.deskType, catalog) || selectedDeskId(preferences.deskType, catalog);
  const solidFelt = selectedSolidFelt(preferences.tableAppearance, catalog, preferences.deskType);
  const selectedDesk = solidFelt ?? catalog?.image(deskType) ?? resources.desks[String(deskType)] ?? resources.desk;
  const urls=[...new Set([...loadingImages,...imageURLs(paths),selectedDesk])];
  const tasks = urls.map(imageReady);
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
