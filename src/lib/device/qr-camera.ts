/**
 * Rear-camera QR reading for the scan screen (browser only).
 *
 * iOS Safari needs the <video> to be muted and inline, or it refuses to play
 * the stream (or jumps to fullscreen). Both are set here as properties and
 * attributes, because React's `muted` prop does not reliably reach the DOM.
 *
 * The decoders are imported lazily so camera code loads only on the scan page.
 */

import type { FrameReader } from "@/lib/qr/frame-reader";

export interface QrCameraHandle {
  stop(): void;
}

const CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: {
    // "ideal" rather than "exact": laptops and some Android tablets only have
    // a front camera, and an exact constraint would fail outright.
    facingMode: { ideal: "environment" },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  },
};

function prepareVideo(video: HTMLVideoElement) {
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
}

/** Pause between frames; a read on a phone takes a few tens of milliseconds. */
const SCAN_INTERVAL_MS = 150;

/** Loaded once per page; null when WebAssembly is unavailable (old browsers). */
let frameReader: Promise<FrameReader | null> | null = null;

function getFrameReader(): Promise<FrameReader | null> {
  frameReader ??= import("@/lib/qr/frame-reader")
    .then(({ loadFrameReader }) => loadFrameReader())
    .catch(() => null);
  return frameReader;
}

/**
 * Starts the camera and calls `onDecode` once with the first QR text read,
 * then stops. Rejects with the getUserMedia error if the camera can't start.
 *
 * Reads frames with zxing-wasm, which misses far fewer poster codes. Falls back
 * to @zxing/browser if the WebAssembly decoder cannot load.
 */
export async function startQrCamera(
  video: HTMLVideoElement,
  onDecode: (text: string, video: HTMLVideoElement) => void,
): Promise<QrCameraHandle> {
  prepareVideo(video);
  const reader = await getFrameReader();
  return reader ? startWithFrameReader(video, reader, onDecode) : startWithZxingBrowser(video, onDecode);
}

async function startWithFrameReader(
  video: HTMLVideoElement,
  reader: FrameReader,
  onDecode: (text: string, video: HTMLVideoElement) => void,
): Promise<QrCameraHandle> {
  const stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    finished = true;
    clearTimeout(timer);
    for (const track of stream.getTracks()) track.stop();
    if (video.srcObject === stream) video.srcObject = null;
  };

  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    stop();
    throw error;
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    stop();
    throw new Error("Canvas 2D is not available");
  }

  const scan = async () => {
    if (finished) return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (width > 0 && height > 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(video, 0, 0, width, height);
      const text = await reader.read(context.getImageData(0, 0, width, height)).catch(() => null);
      if (text && !finished) {
        finished = true;
        // Notify caller BEFORE stopping stream so the live rear-camera frame can be captured.
        try {
          onDecode(text, video);
        } finally {
          stop();
        }
        return;
      }
    }
    if (!finished) timer = setTimeout(() => void scan(), SCAN_INTERVAL_MS);
  };
  void scan();

  return { stop };
}

async function startWithZxingBrowser(
  video: HTMLVideoElement,
  onDecode: (text: string, video: HTMLVideoElement) => void,
): Promise<QrCameraHandle> {
  const { BrowserQRCodeReader } = await import("@zxing/browser");
  const reader = new BrowserQRCodeReader(undefined, {
    delayBetweenScanAttempts: 150,
    delayBetweenScanSuccess: 600,
  });

  let finished = false;
  const controls = await reader.decodeFromConstraints(CONSTRAINTS, video, (result, _error, ctl) => {
    if (!result || finished) return;
    finished = true;
    // Notify caller BEFORE stopping stream so the live rear-camera frame can be captured.
    try {
      onDecode(result.getText(), video);
    } finally {
      ctl.stop();
    }
  });

  return {
    stop() {
      finished = true;
      controls.stop();
    },
  };
}

/** A short buzz on decode where supported (Android Chrome); iOS ignores it. */
export function confirmDecodeHaptic() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(30);
  }
}
