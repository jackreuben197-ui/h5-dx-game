import type { GPS } from '@silenthill/agreement-web';
import { i18nMgr } from '../i18n/i18nMgr.js';

type LocationFailure = 'permission-denied' | 'unavailable' | 'timeout' | 'invalid-position';
export class RoomLocationError extends Error {
  constructor(readonly reason: LocationFailure, readonly browserCode?: number) {
    const unauthorized = i18nMgr.Get('Gps_Unauthorized_Tip');
    super(reason === 'permission-denied'
      ? unauthorized
      : i18nMgr.Get('ServerErrorCode_10026', [], unauthorized));
    this.name = 'RoomLocationError';
  }
  withDiagnostics(elapsedMs: number): this {
    // Keep support details in the existing visible error, including production
    // hosts without a debug console. Never include coordinates or raw errors.
    const code = this.browserCode ?? {
      'permission-denied': 'PERMISSION', unavailable: 'API', timeout: 'TIMEOUT', 'invalid-position': 'DATA',
    }[this.reason];
    this.message += `（${code}-${(Math.max(0, elapsedMs) / 1000).toFixed(1)}s）`;
    return this;
  }
}

type LocationApi = Pick<Geolocation, 'getCurrentPosition'> & Partial<Pick<Geolocation, 'watchPosition' | 'clearWatch'>>;
type LocationMethod = 'get' | 'watch';
let requestSerial = 0;

interface PositionMetrics { accuracyM?: number; positionAgeMs?: number; }
function traceLocation(
  requestId: number, attempt: number, event: 'start' | 'located' | 'failed' | 'waiting' | 'aborted',
  startedAt: number, attemptStartedAt: number,
  details: PositionMetrics & { reason?: string; browserCode?: number; willRetry?: boolean; method?: LocationMethod } = {},
): void {
  // H5's existing LOG console captures these bounded metadata entries. Do not
  // pass the position/error object: coordinates and browser messages stay out of diagnostics.
  try {
    console.info('[MX GPS]', {
      requestId, attempt, event,
      elapsedMs: Math.round(performance.now() - attemptStartedAt),
      totalElapsedMs: Math.round(performance.now() - startedAt),
      online: globalThis.navigator?.onLine,
      secureContext: globalThis.isSecureContext,
      visibility: globalThis.document?.visibilityState,
      ...details,
    });
  } catch { /* Diagnostics must not interrupt location acquisition. */ }
}

function requestPosition(
  signal: AbortSignal, geolocation: LocationApi, method: LocationMethod,
  onWaiting: (error: RoomLocationError) => void,
): Promise<GeolocationPosition> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let finished = false;
    let watchId: number | undefined;
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    let waitingForRecovery = false;
    const page = globalThis.document;
    const resetRecoveryDeadline = () => {
      clearTimeout(recoveryTimer);
      recoveryTimer = undefined;
      if (!finished && page?.visibilityState !== 'hidden')
        recoveryTimer = setTimeout(() => finish(undefined, new RoomLocationError('timeout')), 30000);
    };
    const stopWatch = () => {
      if (watchId === undefined) return;
      const id = watchId;
      watchId = undefined;
      try { geolocation.clearWatch?.(id); } catch { /* Keep the acquired result if cleanup fails. */ }
    };
    const finish = (position?: GeolocationPosition, error?: unknown) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', abort);
      page?.removeEventListener('visibilitychange', resetRecoveryDeadline);
      clearTimeout(recoveryTimer);
      stopWatch();
      if (position) resolve(position); else reject(error);
    };
    const abort = () => finish(undefined, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
      // Use the browser's acquisition timeout: unlike a wall-clock timer it does
      // not count time spent in Safari's permission prompt or waiting for visibility.
      const success: PositionCallback = position => finish(position);
      const failure: PositionErrorCallback = ({ code }) => {
        if (finished) return;
        const error = new RoomLocationError(code === 1 ? 'permission-denied' : code === 3 ? 'timeout' : 'unavailable', code);
        if (method === 'watch' && code !== 1 && code !== 3) {
          // A transient provider error does not end a watch. Keep receiving fixes
          // while the network/provider recovers, bounded from this authorized callback.
          if (!waitingForRecovery) {
            waitingForRecovery = true;
            page?.addEventListener('visibilitychange', resetRecoveryDeadline);
            resetRecoveryDeadline();
            onWaiting(error);
          }
          return;
        }
        finish(undefined, error);
      };
      const options = { enableHighAccuracy: true, maximumAge: 0, timeout: method === 'watch' ? 30000 : 20000 };
      if (method === 'watch') {
        watchId = geolocation.watchPosition!(success, failure, options);
        if (finished) stopWatch(); // Also handle a synchronous callback before the watch ID is returned.
      } else geolocation.getCurrentPosition(success, failure, options);
    } catch {
      finish(undefined, new RoomLocationError('unavailable'));
    }
  });
}

/** Read a fresh position for GPS-restricted cash tables; never cache across rooms/accounts. */
export async function getRoomLocation(
  signal: AbortSignal,
  geolocation: LocationApi | undefined = globalThis.navigator?.geolocation,
): Promise<GPS.AsObject> {
  signal.throwIfAborted();
  const requestId = ++requestSerial, startedAt = performance.now();
  if (!geolocation) {
    traceLocation(requestId, 0, 'failed', startedAt, startedAt, { reason: 'unavailable', willRetry: false });
    throw new RoomLocationError('unavailable').withDiagnostics(performance.now() - startedAt);
  }

  for (let attempt = 0; ; attempt++) {
    const attemptStartedAt = performance.now();
    const method: LocationMethod = attempt > 0 && typeof geolocation.watchPosition === 'function' &&
      typeof geolocation.clearWatch === 'function' ? 'watch' : 'get';
    let metrics: PositionMetrics = {};
    traceLocation(requestId, attempt + 1, 'start', startedAt, attemptStartedAt, { method });
    try {
      const position = await requestPosition(signal, geolocation, method, error => {
        traceLocation(requestId, attempt + 1, 'waiting', startedAt, attemptStartedAt, {
          method, reason: error.reason, browserCode: error.browserCode,
        });
      });
      signal.throwIfAborted();
      if (!position?.coords) throw new RoomLocationError('invalid-position');
      const { latitude, longitude, accuracy } = position.coords;
      const { timestamp } = position;
      const age = Date.now() - timestamp;
      metrics = {
        accuracyM: Number.isFinite(accuracy) ? accuracy : undefined,
        positionAgeMs: Number.isFinite(age) ? Math.round(age) : undefined,
      };
      // Cash-table GPS carries coordinates only, matching CC. A reported accuracy
      // above 50m is still a real position; the separate MTT registration contract
      // requires that threshold, but cash-table distance checks belong to the server.
      if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
          !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
          !Number.isFinite(accuracy) || accuracy < 0 ||
          !Number.isFinite(timestamp) || timestamp <= 0 || age < -5000 || age > 5 * 60 * 1000)
        throw new RoomLocationError('invalid-position');
      traceLocation(requestId, attempt + 1, 'located', startedAt, attemptStartedAt, { ...metrics, method });
      return { longitude: String(longitude), latitude: String(latitude) };
    } catch (error) {
      if (signal.aborted) traceLocation(requestId, attempt + 1, 'aborted', startedAt, attemptStartedAt, { method });
      signal.throwIfAborted();
      const willRetry = attempt === 0 && error instanceof RoomLocationError &&
        ['unavailable', 'timeout'].includes(error.reason);
      traceLocation(requestId, attempt + 1, 'failed', startedAt, attemptStartedAt, {
        ...metrics,
        method,
        reason: error instanceof RoomLocationError ? error.reason : 'unexpected',
        browserCode: error instanceof RoomLocationError ? error.browserCode : undefined,
        willRetry,
      });
      if (!willRetry) {
        if (error instanceof RoomLocationError) error.withDiagnostics(performance.now() - startedAt);
        throw error;
      }
    }
  }
}
