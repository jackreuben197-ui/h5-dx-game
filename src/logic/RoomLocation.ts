import type { GPS } from '@silenthill/agreement-web';
import { i18nMgr } from '../i18n/i18nMgr.js';

/** Read a fresh position for GPS-restricted cash tables; never cache across rooms/accounts. */
export async function getRoomLocation(
  signal: AbortSignal,
  geolocation: Pick<Geolocation, 'getCurrentPosition'> | undefined = globalThis.navigator?.geolocation,
): Promise<GPS.AsObject> {
  signal.throwIfAborted();
  const unauthorized = () => new Error(i18nMgr.Get('Gps_Unauthorized_Tip'));
  const unavailable = () => new Error(i18nMgr.Get('ServerErrorCode_10026', [], unauthorized().message));
  if (!geolocation) throw unavailable();

  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => {
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      cleanup();
      reject(error);
    };
    const abort = () => fail(signal.reason);
    const timer = setTimeout(() => fail(unavailable()), 10000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      geolocation.getCurrentPosition(({ coords, timestamp }) => {
        if (finished) return;
        const { latitude, longitude, accuracy } = coords;
        const age = Date.now() - timestamp;
        // Match the H5 MTT location quality/freshness requirements.
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
            !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 50 ||
            !Number.isSafeInteger(timestamp) || timestamp <= 0 || age < 0 || age > 5 * 60 * 1000) {
          fail(unavailable());
          return;
        }
        cleanup();
        resolve({ longitude: String(longitude), latitude: String(latitude) });
      }, ({ code }) => fail(code === 1 ? unauthorized() : unavailable()), { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
    } catch {
      fail(unavailable());
    }
  });
}
