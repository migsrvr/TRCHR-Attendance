"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { captureSelfie } from "@/lib/device/photo-capture";
import type { PhotoCaptureFrame, ScanAction } from "@/lib/ui/scan-state";

export interface ScanSelfieViewProps {
  action: ScanAction;
  checkpointName: string;
  intentId: string;
  wallPoster: PhotoCaptureFrame | null;
  cameraOff: boolean;
  onConfirm: (selfie: PhotoCaptureFrame) => void;
  onCancel: () => void;
  /** The front camera is blocked or missing, so this scan cannot continue. */
  onCameraFailed?: () => void;
}

export function ScanSelfieView({
  action,
  checkpointName,
  intentId,
  wallPoster,
  cameraOff,
  onConfirm,
  onCancel,
  onCameraFailed,
}: ScanSelfieViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraStreamReady, setCameraStreamReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [notReady, setNotReady] = useState(false);
  // Held in a ref so a new callback identity doesn't restart the camera.
  const cameraFailedRef = useRef(onCameraFailed);
  const streamReady = cameraOff || cameraStreamReady;
  const actionLabel = action === "TIME_IN" ? "Time in" : "Time out";

  useEffect(() => {
    cameraFailedRef.current = onCameraFailed;
  }, [onCameraFailed]);

  useEffect(() => {
    if (cameraOff) return;
    if (typeof navigator === "undefined" || typeof navigator.mediaDevices?.getUserMedia !== "function") {
      cameraFailedRef.current?.();
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      })
      .then((mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = mediaStream;
        const video = videoRef.current;
        if (video) {
          video.muted = true;
          video.playsInline = true;
          video.srcObject = mediaStream;
          void video.play().catch(() => {});
        }
        setCameraStreamReady(true);
      })
      .catch(() => {
        if (!cancelled) cameraFailedRef.current?.();
      });

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraOff]);

  const handleCapture = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const watermarkText = `TRCHR · ${actionLabel} · ${new Date().toISOString().slice(0, 19)}Z · ${intentId.slice(0, 8)}`;
      const frame = await captureSelfie({ video: videoRef.current, cameraOff, watermarkText });
      setNotReady(!frame);
      if (frame) onConfirm(frame);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Step 2 of 2 · Selfie
            </p>
            <h1 className="mt-0.5 text-[18px] font-semibold leading-6 tracking-[-0.01em]">
              Take a quick selfie to save {actionLabel}
            </h1>
            <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
              {checkpointName} · Take your selfie at the entrance, then your location is checked. HR can see this photo.{" "}
            <a href="/privacy" target="_blank" rel="noopener" className="underline">
              How your data is handled
            </a>
            </p>
          </div>
          {wallPoster ? (
            <div className="shrink-0 text-right">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={wallPoster.dataUrl}
                alt="Captured wall QR poster"
                className="h-12 w-16 rounded border border-border object-cover"
              />
              <span className="mt-0.5 block text-[10px] font-medium text-settled">Poster captured</span>
            </div>
          ) : null}
        </div>

        <div className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-md border border-border bg-sidebar">
          {cameraOff ? (
            <div className="flex size-full flex-col items-center justify-center p-4 text-center text-sidebar-foreground">
              <p className="text-[13px] font-medium">Front camera preview (developer mode)</p>
              <p className="mt-1 text-[11px] opacity-75">
                Tap below to generate a watermarked verification selfie frame.
              </p>
            </div>
          ) : (
            <video
              ref={videoRef}
              className="size-full -scale-x-100 object-cover"
              playsInline
              muted
              autoPlay
              aria-label="Front camera selfie preview"
            />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/65 px-3 py-1.5 font-mono text-[11px] text-white">
            TRCHR · {actionLabel} · {checkpointName}
          </div>
        </div>

        {notReady ? (
          <p role="alert" className="mt-3 text-[13px] font-medium leading-5 text-attn">
            The camera isn&apos;t ready yet. Wait a moment, then try again.
          </p>
        ) : null}

        <div className="mt-4 flex flex-col gap-2">
          <Button
            type="button"
            className="h-11 w-full"
            disabled={!streamReady || capturing}
            onClick={() => void handleCapture()}
            data-testid="confirm-selfie-btn"
          >
            {capturing ? "Verifying photo…" : `Take selfie & save ${actionLabel}`}
          </Button>
          <Button type="button" variant="outline" className="h-11 w-full" onClick={onCancel} disabled={capturing}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
