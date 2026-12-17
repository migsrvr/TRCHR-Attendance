import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HIGH_ACCURACY_WAIT_MS,
  LOCATION_WAIT_MS,
  LocationError,
  MAX_FIX_AGE_MS,
  startLocationTracker,
  type GeolocationLike,
} from "@/lib/device/location";

type Success = (position: GeolocationPosition) => void;
type Failure = (error: GeolocationPositionError) => void;

interface Request {
  success: Success;
  error: Failure;
  options: PositionOptions;
}

/** A stand-in for navigator.geolocation that the test drives by hand. */
class FakeGeolocation implements GeolocationLike {
  watches = new Map<number, Request>();
  current: Request[] = [];
  cleared: number[] = [];
  private nextId = 1;

  watchPosition(success: Success, error?: Failure | null, options: PositionOptions = {}) {
    const id = this.nextId++;
    this.watches.set(id, { success, error: error ?? (() => undefined), options });
    return id;
  }

  clearWatch(id: number) {
    this.cleared.push(id);
    this.watches.delete(id);
  }

  getCurrentPosition(success: Success, error?: Failure | null, options: PositionOptions = {}) {
    this.current.push({ success, error: error ?? (() => undefined), options });
  }

  /** Sends a reading to every running watch. */
  emitWatch(timestamp: number, accuracy = 10) {
    for (const watch of [...this.watches.values()]) watch.success(position(timestamp, accuracy));
  }

  failWatch(code: number) {
    for (const watch of [...this.watches.values()]) watch.error(positionError(code));
  }
}

function position(timestamp: number, accuracy = 10): GeolocationPosition {
  return {
    timestamp,
    coords: { latitude: 14.5, longitude: 121.0, accuracy } as GeolocationCoordinates,
  } as GeolocationPosition;
}

function positionError(code: number): GeolocationPositionError {
  return { code, message: "fake", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError;
}

const START = Date.parse("2026-12-17T01:00:00Z");

describe("startLocationTracker", () => {
  let geo: FakeGeolocation;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    geo = new FakeGeolocation();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts a high-accuracy watch straight away, with no cached readings", () => {
    startLocationTracker(geo, { notBeforeMs: START });
    expect(geo.watches.size).toBe(1);
    const [watch] = [...geo.watches.values()];
    expect(watch!.options).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  });

  it("reuses a reading the watch took during the selfie, without asking again", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    vi.advanceTimersByTime(3_000);
    geo.emitWatch(Date.now(), 8);
    vi.advanceTimersByTime(4_000);

    const fix = await tracker.getFix();
    expect(fix).toEqual({
      latitude: 14.5,
      longitude: 121.0,
      accuracyMeters: 8,
      capturedAtUtc: new Date(START + 3_000).toISOString(),
    });
    expect(geo.current).toHaveLength(0);
    expect(geo.watches.size).toBe(0);
  });

  it("ignores a reading taken before the scan started and waits for a new one", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    geo.emitWatch(START - 5_000);

    let settled = false;
    const promise = tracker.getFix().finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(settled).toBe(false);

    geo.emitWatch(Date.now());
    const fix = await promise;
    expect(fix.capturedAtUtc).toBe(new Date(START + 1_000).toISOString());
  });

  it("ignores an old reading from a one-off request too", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    let settled = false;
    const promise = tracker.getFix().finally(() => (settled = true));
    geo.current[0]!.success(position(START - 60_000));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    geo.emitWatch(Date.now());
    await expect(promise).resolves.toMatchObject({ capturedAtUtc: new Date(START).toISOString() });
  });

  it("does not reuse a reading that has gone stale; it asks for a new one", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    geo.emitWatch(START);
    vi.advanceTimersByTime(MAX_FIX_AGE_MS + 1_000);

    let settled = false;
    const promise = tracker.getFix().finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    expect(geo.current).toHaveLength(1);
    expect(geo.current[0]!.options).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });

    geo.current[0]!.success(position(Date.now(), 15));
    await expect(promise).resolves.toMatchObject({ accuracyMeters: 15 });
  });

  it.each([2, 3])("falls back to normal accuracy when high accuracy fails with code %i", async (code) => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    const promise = tracker.getFix();
    geo.current[0]!.error(positionError(code));
    await vi.advanceTimersByTimeAsync(0);

    expect(geo.current).toHaveLength(2);
    expect(geo.current[1]!.options).toMatchObject({ enableHighAccuracy: false, maximumAge: 0 });
    geo.current[1]!.success(position(Date.now(), 40));
    await expect(promise).resolves.toMatchObject({ accuracyMeters: 40 });
    expect(geo.watches.size).toBe(0);
  });

  it("falls back to normal accuracy when high accuracy gives nothing in time", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    const promise = tracker.getFix();
    await vi.advanceTimersByTimeAsync(HIGH_ACCURACY_WAIT_MS - 1);
    expect(geo.current).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(geo.current).toHaveLength(2);
    expect(geo.current[1]!.options.enableHighAccuracy).toBe(false);

    geo.current[1]!.success(position(Date.now(), 30));
    await expect(promise).resolves.toMatchObject({ accuracyMeters: 30 });
  });

  it("reports denied at once for code 1, from the watch or a request", async () => {
    const fromWatch = startLocationTracker(geo, { notBeforeMs: START });
    geo.failWatch(1);
    await expect(fromWatch.getFix()).rejects.toEqual(new LocationError("denied"));
    expect(geo.watches.size).toBe(0);

    const fromRequest = startLocationTracker(geo, { notBeforeMs: START });
    const promise = fromRequest.getFix();
    geo.current.at(-1)!.error(positionError(1));
    await expect(promise).rejects.toMatchObject({ reason: "denied" });
    expect(geo.watches.size).toBe(0);
  });

  it("gives up after the overall wait, as unavailable when the phone said so", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    const promise = tracker.getFix();
    const outcome = promise.catch((error: unknown) => error);
    geo.current[0]!.error(positionError(2));
    await vi.advanceTimersByTimeAsync(0);
    geo.current[1]!.error(positionError(2));
    await vi.advanceTimersByTimeAsync(LOCATION_WAIT_MS);

    const error = await outcome;
    expect(error).toBeInstanceOf(LocationError);
    expect((error as LocationError).reason).toBe("location-unavailable");
    expect(geo.watches.size).toBe(0);
  });

  it("gives up after the overall wait as a timeout when nothing came back", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    const outcome = tracker.getFix().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LOCATION_WAIT_MS - 1);
    expect(geo.watches.size).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toMatchObject({ reason: "location-timeout" });
    expect(geo.watches.size).toBe(0);
    // A late answer after giving up changes nothing.
    geo.current[0]!.success(position(Date.now()));
  });

  it("clears the watch when stopped, and a stop is safe to repeat", () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    tracker.stop();
    tracker.stop();
    expect(geo.watches.size).toBe(0);
    expect(geo.cleared).toEqual([1]);
  });

  it("stopping while waiting clears the timers and the watch", async () => {
    const tracker = startLocationTracker(geo, { notBeforeMs: START });
    const outcome = tracker.getFix().catch((error: unknown) => error);
    tracker.stop();
    expect(await outcome).toBeInstanceOf(Error);
    expect(geo.watches.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports unavailable when the browser has no location support", async () => {
    const tracker = startLocationTracker(null, { notBeforeMs: START });
    await expect(tracker.getFix()).rejects.toMatchObject({ reason: "location-unavailable" });
    tracker.stop();
  });

  it("reports unavailable when the browser throws on watch", async () => {
    const broken: GeolocationLike = {
      watchPosition: () => {
        throw new Error("blocked by policy");
      },
      clearWatch: () => undefined,
      getCurrentPosition: (_s, error) => error?.(positionError(2)),
    };
    const tracker = startLocationTracker(broken, { notBeforeMs: START });
    const outcome = tracker.getFix().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LOCATION_WAIT_MS);
    expect(await outcome).toMatchObject({ reason: "location-unavailable" });
  });
});
