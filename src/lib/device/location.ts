/**
 * Location for one scan (Technical Design section 5).
 *
 * The phone's location is watched only while a scan is in progress: from the
 * moment the server accepts the QR code, through the selfie, until the fix is
 * taken. Starting early gives the GPS time to warm up. A single cold
 * high-accuracy request, as before, often failed indoors on iPhones
 * (POSITION_UNAVAILABLE or a timeout).
 *
 * Readings taken before the scan started, or older than MAX_FIX_AGE_MS, are
 * never used: the server refuses them (LOCATION_PRE_INTENT, and its 30 s age
 * limit). If high accuracy gives nothing, normal accuracy is tried before
 * giving up; the server still checks how precise the reading is.
 */

import { classifyLocationError } from "@/lib/device/platform";
import type { LocationFix } from "@/lib/ui/scan-state";

export class LocationError extends Error {
  constructor(readonly reason: ReturnType<typeof classifyLocationError>) {
    super(reason);
    this.name = "LocationError";
  }
}

/** The parts of navigator.geolocation used here, so tests can pass a fake. */
export type GeolocationLike = Pick<Geolocation, "watchPosition" | "clearWatch" | "getCurrentPosition">;

/** How long the location step waits in total before showing a failure. */
export const LOCATION_WAIT_MS = 25_000;
/** How long high accuracy gets before normal accuracy is also tried. */
export const HIGH_ACCURACY_WAIT_MS = 12_000;
/** Oldest reading reused at the location step; the server's limit at save is 30 s. */
export const MAX_FIX_AGE_MS = 20_000;

export interface LocationTracker {
  /** A reading taken after the scan started and at most MAX_FIX_AGE_MS old. Stops the tracker once settled. */
  getFix(): Promise<LocationFix>;
  /** Clears the watch and any timers. Safe to call more than once. */
  stop(): void;
}

export function browserGeolocation(): GeolocationLike | null {
  return typeof navigator !== "undefined" && "geolocation" in navigator ? navigator.geolocation : null;
}

function toFix(position: GeolocationPosition): LocationFix {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: position.coords.accuracy,
    capturedAtUtc: new Date(position.timestamp).toISOString(),
  };
}

/**
 * Starts watching the location. `notBeforeMs` is when the scan started, on
 * this phone's clock (when the scan intent answered).
 */
export function startLocationTracker(
  geolocation: GeolocationLike | null | undefined,
  options: { notBeforeMs: number },
): LocationTracker {
  const { notBeforeMs } = options;
  let latest: { fix: LocationFix; atMs: number } | null = null;
  let denied = false;
  let lastErrorCode: number | null = null;
  let stopped = false;
  let watchId: number | null = null;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let waiter: { resolve: (fix: LocationFix) => void; reject: (error: Error) => void } | null = null;

  const stop = (error?: Error) => {
    if (stopped) return;
    stopped = true;
    if (watchId !== null) geolocation?.clearWatch(watchId);
    watchId = null;
    timers.forEach(clearTimeout);
    timers.length = 0;
    const pending = waiter;
    waiter = null;
    pending?.reject(error ?? new Error("Location stopped"));
  };

  const fresh = (atMs: number) => atMs >= notBeforeMs && Date.now() - atMs <= MAX_FIX_AGE_MS;

  const onPosition = (position: GeolocationPosition) => {
    if (stopped) return;
    const atMs = position.timestamp;
    // A cached reading from before the scan: the server would refuse it.
    if (!Number.isFinite(atMs) || atMs < notBeforeMs) return;
    latest = { fix: toFix(position), atMs };
    if (waiter && fresh(atMs)) {
      const { resolve } = waiter;
      waiter = null;
      stop();
      resolve(latest.fix);
    }
  };

  const onError = (error: GeolocationPositionError) => {
    if (stopped) return;
    if (error.code === 1) {
      denied = true;
      stop(new LocationError("denied"));
      return;
    }
    lastErrorCode = error.code;
  };

  if (geolocation) {
    try {
      watchId = geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0 });
    } catch {
      watchId = null;
    }
  }

  const request = (enableHighAccuracy: boolean, timeout: number, onFail?: () => void) => {
    try {
      geolocation?.getCurrentPosition(
        onPosition,
        (error) => {
          onError(error);
          if (!stopped) onFail?.();
        },
        { enableHighAccuracy, maximumAge: 0, timeout },
      );
    } catch {
      if (!stopped) onFail?.();
    }
  };

  const getFix = (): Promise<LocationFix> => {
    if (!geolocation) {
      stop();
      return Promise.reject(new LocationError("location-unavailable"));
    }
    if (denied) return Promise.reject(new LocationError("denied"));
    if (stopped) return Promise.reject(new Error("Location stopped"));
    if (latest && fresh(latest.atMs)) {
      const { fix } = latest;
      stop();
      return Promise.resolve(fix);
    }

    return new Promise<LocationFix>((resolve, reject) => {
      waiter = { resolve, reject };
      const startedAt = Date.now();
      let fellBack = false;
      const fallBack = () => {
        if (fellBack || stopped) return;
        fellBack = true;
        // Wi-Fi and cell towers often answer indoors when GPS can't.
        request(false, Math.max(1_000, LOCATION_WAIT_MS - (Date.now() - startedAt)));
      };
      timers.push(
        setTimeout(fallBack, HIGH_ACCURACY_WAIT_MS),
        setTimeout(() => stop(new LocationError(classifyLocationError(lastErrorCode === 2 ? 2 : 3))), LOCATION_WAIT_MS),
      );
      // Ask directly as well: some browsers send nothing new to a watch while the phone stands still.
      request(true, HIGH_ACCURACY_WAIT_MS, fallBack);
    });
  };

  return { getFix, stop: () => stop() };
}
