"use client";

import dynamic from "next/dynamic";
import { useEffect, useReducer, useRef, useState } from "react";

import { InternShell } from "@/components/shell/intern-shell";
import { ScanCheckingView } from "@/components/views/intern/scan-checking-view";
import { ScanReadyView } from "@/components/views/intern/scan-ready-view";
import { browserGeolocation, LocationError, startLocationTracker, type LocationTracker } from "@/lib/device/location";
import { captureLiveVideoFrame, createSyntheticDevPhotoFrame } from "@/lib/device/photo-capture";
import { cameraSupport, classifyCameraError } from "@/lib/device/platform";
import { confirmDecodeHaptic, startQrCamera, type QrCameraHandle } from "@/lib/device/qr-camera";
import { useDevice } from "@/lib/device/use-device";
import { createHttpScanApi, type ScanApi, type TodaySummary } from "@/lib/scan/api";
import { createMockScanApi, type MockScenario } from "@/lib/scan/mock-api";
import { formatClock, formatShortDate } from "@/lib/ui/format";
import { newId } from "@/lib/ui/id";
import { createLatestOnly } from "@/lib/ui/latest-only";
import type { ScanContext } from "@/lib/ui/queries/intern";
import { blockedCopy, failureCopy } from "@/lib/ui/scan-copy";
import { internTodayStatus } from "@/lib/ui/status";
import {
  alignToServerClock,
  initialScanState,
  scanReducer,
  type PhotoCaptureFrame,
  type ScanReceipt,
} from "@/lib/ui/scan-state";

// Tier 4 lazy loading: secondary scan states & dev panel load only when reached.
const ScanBlockedView = dynamic(
  () => import("@/components/views/intern/scan-blocked-view").then((m) => m.ScanBlockedView),
);
const ScanFailedView = dynamic(
  () => import("@/components/views/intern/scan-failed-view").then((m) => m.ScanFailedView),
);
const ScanSavedView = dynamic(
  () => import("@/components/views/intern/scan-saved-view").then((m) => m.ScanSavedView),
);
const ScanSelfieView = dynamic(
  () => import("@/components/views/intern/scan-selfie-view").then((m) => m.ScanSelfieView),
);
const ScanUnconfirmedView = dynamic(
  () => import("@/components/views/intern/scan-unconfirmed-view").then((m) => m.ScanUnconfirmedView),
);
const DevPanel = dynamic(() => import("./dev-panel").then((m) => m.DevPanel));

/** A save that hasn't answered by now is treated as a lost response (Technical Design section 6). */
const REQUEST_TIMEOUT_MS = 12_000;

export interface MockSettings {
  scenario: MockScenario;
  cameraOff: boolean;
}

export function ScanClient({ context, mock }: { context: ScanContext; mock: MockSettings | null }) {
  const [api] = useState<ScanApi>(() =>
    mock
      ? createMockScanApi({ scenario: mock.scenario, openSince: context.openSince, timeZone: context.timeZone })
      : createHttpScanApi(),
  );
  const [state, dispatch] = useReducer(scanReducer, context.openSince ? "TIME_OUT" : "TIME_IN", initialScanState);
  const [openSince, setOpenSince] = useState(context.openSince);
  const [scannedToday, setScannedToday] = useState(context.scannedToday);
  const [summary, setSummary] = useState<TodaySummary | null | "error">(null);
  const device = useDevice();
  const [pageVisible, setPageVisible] = useState(true);
  const [wallPosterFrame, setWallPosterFrame] = useState<PhotoCaptureFrame | null>(null);
  const [selfieFrame, setSelfieFrame] = useState<PhotoCaptureFrame | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  /** When the intent answered, on this phone's clock. */
  const intentReceivedAtRef = useRef(0);
  /** Server clock in the intent answer, to restate the location time in server time. */
  const intentServerNowRef = useRef<string | undefined>(undefined);
  /** Watches the location from the accepted QR code until the fix is taken. */
  const locationRef = useRef<LocationTracker | null>(null);
  const cameraOff = mock?.cameraOff ?? false;
  // A wall photo still being taken when the intern starts over must not land on the next scan.
  const [wallPhotoRound] = useState(createLatestOnly);

  const resetToScanner = (event: { type: "reset" } | { type: "retry-camera" }) => {
    wallPhotoRound.reset();
    setWallPosterFrame(null);
    setSelfieFrame(null);
    dispatch(event);
  };

  // Release the camera when the intern switches apps; iOS would black it out anyway.
  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Each new screen starts at the top of the scroll area.
  useEffect(() => {
    document.getElementById("app-main")?.scrollTo({ top: 0 });
  }, [state.status]);

  // Camera: runs while the scanner is showing and the page is visible.
  const cameraWanted = (state.status === "starting" || state.status === "ready") && pageVisible;
  useEffect(() => {
    if (!cameraWanted) return;
    if (cameraOff) {
      dispatch({ type: "camera-ready" });
      return;
    }
    const unsupported = cameraSupport({
      isSecureContext: window.isSecureContext,
      hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === "function",
    });
    if (unsupported) {
      dispatch({ type: "camera-error", reason: unsupported });
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let handle: QrCameraHandle | null = null;
    startQrCamera(video, (token, liveVideo) => {
      if (cancelled) return;
      confirmDecodeHaptic();
      const watermarkText = `TRCHR · WALL-QR · ${new Date().toISOString().slice(0, 19)}Z`;
      void captureLiveVideoFrame(liveVideo, {
        facingMode: "environment",
        watermarkText,
      }).then(
        // The wall photo is optional: send none rather than a stand-in.
        wallPhotoRound.wrap(setWallPosterFrame),
      );
      dispatch({ type: "decoded", token, requestKey: newId() });
    })
      .then((started) => {
        if (cancelled) {
          started.stop();
          return;
        }
        handle = started;
        dispatch({ type: "camera-ready" });
      })
      .catch((error: unknown) => {
        if (!cancelled) dispatch({ type: "camera-error", reason: classifyCameraError(error) });
      });

    return () => {
      cancelled = true;
      handle?.stop();
    };
  }, [cameraWanted, cameraOff, wallPhotoRound]);

  // Location: watched during the selfie and location steps so the GPS has time to
  // warm up (cold single requests often fail indoors on iPhones). Stops on any other
  // step, when the page is hidden, and on leaving the page.
  const watchKey =
    state.status === "checking" && !state.rechecking && (state.step === "selfie" || state.step === "location") && pageVisible
      ? state.requestKey
      : null;
  useEffect(() => {
    if (!watchKey) return;
    const tracker = startLocationTracker(browserGeolocation(), { notBeforeMs: intentReceivedAtRef.current });
    locationRef.current = tracker;
    return () => {
      tracker.stop();
      if (locationRef.current === tracker) locationRef.current = null;
    };
  }, [watchKey]);

  // Location step: take the warmed-up fix, or wait for a fresh one.
  const locationKey = state.status === "checking" && state.step === "location" && pageVisible ? state.requestKey : null;
  useEffect(() => {
    const tracker = locationRef.current;
    if (!locationKey || !tracker) return;
    let cancelled = false;
    tracker.getFix().then(
      (location) => {
        if (cancelled) return;
        const capturedAtUtc = alignToServerClock(
          location.capturedAtUtc,
          intentServerNowRef.current,
          intentReceivedAtRef.current,
        );
        dispatch({ type: "location-ok", location: { ...location, capturedAtUtc } });
      },
      (error: unknown) => {
        if (cancelled) return;
        const reason = error instanceof LocationError ? error.reason : "location-unavailable";
        dispatch(reason === "denied" ? { type: "location-denied" } : { type: "failed", failure: { reason } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [locationKey]);

  // Checking: one step per state; the reducer moves us to the next.
  useEffect(() => {
    if (state.status !== "checking") return;
    // The selfie screen drives the selfie step; the location effect above drives the location step.
    if (state.step === "selfie" || state.step === "location") return;

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const commitSavedReceipt = (receipt: ScanReceipt) => {
      if (receipt.action === "TIME_IN") {
        setOpenSince(formatClock(new Date(receipt.receivedAtUtc), context.timeZone));
        setScannedToday(true);
      } else {
        setOpenSince(null);
        setSummary(null);
      }
      dispatch({ type: "saved", receipt });
    };

    const run = async () => {
      try {
        if (state.step === "intent") {
          const result = await api.createIntent(state.token, controller.signal);
          if (cancelled) return;
          intentReceivedAtRef.current = Date.now();
          if (result.ok) intentServerNowRef.current = result.value.serverNowUtc;
          dispatch(result.ok ? { type: "intent-ok", intent: result.value } : { type: "failed", failure: result.failure });
        } else if (state.rechecking) {
          const receipt = await api.getReceipt(state.requestKey, controller.signal);
          if (cancelled) return;
          if (receipt) commitSavedReceipt(receipt);
          else dispatch({ type: "failed", failure: { reason: "not-saved" } });
        } else if (state.intent && state.location && selfieFrame) {
          const result = await api.submitScan(
            {
              intentId: state.intent.intentId,
              requestKey: state.requestKey,
              location: state.location,
              photoEvidence: {
                wallPoster: wallPosterFrame ?? undefined,
                selfie: selfieFrame,
              },
            },
            controller.signal,
          );
          if (cancelled) return;
          if (result.ok) commitSavedReceipt(result.value);
          else dispatch({ type: "failed", failure: result.failure });
        }
      } catch {
        if (cancelled) return;
        // No answer: before saving this means nothing was sent; while saving it may have saved.
        dispatch({ type: "timeout" });
      }
    };
    void run();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [state, api, selfieFrame, wallPosterFrame, context.timeZone]);

  // After a Time out save: fetch today's credited totals from the server.
  useEffect(() => {
    if (state.status !== "saved" || state.receipt.action === "TIME_IN") return;
    let cancelled = false;
    const controller = new AbortController();
    api
      .getTodaySummary(controller.signal)
      .then((value) => !cancelled && setSummary(value))
      .catch(() => !cancelled && setSummary("error"));
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [state, api]);

  const todayStatus = internTodayStatus(openSince, scannedToday);
  const identity = {
    name: context.internName,
    department: context.department,
    dateLabel: formatShortDate(context.todayIso, { weekday: true }),
  };

  let body: React.ReactNode;
  switch (state.status) {
    case "starting":
    case "ready":
      body = (
        <ScanReadyView
          identity={identity}
          status={todayStatus.kind}
          statusMeta={todayStatus.meta}
          expected={state.expected}
          cameraState={state.status}
          cameraSlot={
            cameraOff ? (
              <div className="absolute left-3 top-3 text-[11px] leading-4 text-sidebar-foreground">
                Camera off (developer mode)
              </div>
            ) : (
              <video
                ref={videoRef}
                className="camera-video absolute inset-0 size-full object-cover"
                playsInline
                muted
                autoPlay
                aria-label="Camera preview"
              />
            )
          }
          devPanel={
            mock ? (
              <DevPanel
                scenario={mock.scenario}
                openSince={context.openSince}
                cameraOff={cameraOff}
                onSimulate={(token) => {
                  void createSyntheticDevPhotoFrame({
                    facingMode: "environment",
                    watermarkText: `TRCHR · WALL-QR · ${token}`,
                  }).then(wallPhotoRound.wrap(setWallPosterFrame));
                  dispatch({ type: "decoded", token, requestKey: newId() });
                }}
              />
            ) : undefined
          }
        />
      );
      break;
    case "checking":
      body =
        state.step === "selfie" && state.intent ? (
          <ScanSelfieView
            action={state.intent.action}
            checkpointName={state.intent.checkpointName}
            intentId={state.intent.intentId}
            wallPoster={wallPosterFrame}
            cameraOff={cameraOff}
            onConfirm={(selfie) => {
              setSelfieFrame(selfie);
              dispatch({ type: "selfie-ok" });
            }}
            onCameraFailed={() => dispatch({ type: "failed", failure: { reason: "no-selfie" } })}
            onCancel={() =>
              dispatch({
                type: "failed",
                failure: { reason: "photo-invalid" },
              })
            }
          />
        ) : (
          <ScanCheckingView
            step={state.step}
            attempted={state.intent?.action ?? state.expected}
            checkpointName={state.intent?.checkpointName}
            rechecking={state.rechecking}
          />
        );
      break;
    case "saved":
      body = (
        <ScanSavedView
          receipt={state.receipt}
          name={context.internName}
          timeZone={context.timeZone}
          summary={summary}
          onDone={() => resetToScanner({ type: "reset" })}
        />
      );
      break;
    case "failed":
      body = (
        <ScanFailedView
          copy={failureCopy(state.failure, state.attempted, device)}
          onReset={() => resetToScanner({ type: "reset" })}
        />
      );
      break;
    case "unconfirmed":
      body = (
        <ScanUnconfirmedView
          attempted={state.intent.action}
          checkpointName={state.intent.checkpointName}
          onCheckAgain={() => dispatch({ type: "recheck" })}
        />
      );
      break;
    case "blocked": {
      const reason = state.reason;
      body = (
        <ScanBlockedView
          copy={blockedCopy(reason, device)}
          onRetry={() => {
            // Browsers often keep a denial until the page reloads, on iOS especially.
            if (reason === "camera-denied" || reason === "location-denied") window.location.reload();
            else resetToScanner({ type: "retry-camera" });
          }}
        />
      );
      break;
    }
  }

  // Tabs only while scanning; hidden mid-save and on results so a stray tap can't abandon a scan.
  const showTabs = state.status === "starting" || state.status === "ready";
  return (
    <InternShell active="scan" showTabs={showTabs} initials={context.initials}>
      {body}
    </InternShell>
  );
}
