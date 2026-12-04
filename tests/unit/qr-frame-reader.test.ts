import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import {
  BinaryBitmap,
  HybridBinarizer,
  QRCodeDecoderErrorCorrectionLevel,
  QRCodeEncoder,
  QRCodeReader,
  RGBLuminanceSource,
} from "@zxing/library";
import { beforeAll, describe, expect, it } from "vitest";

import { loadFrameReader, type FrameReader } from "@/lib/qr/frame-reader";
import { signQrCredential } from "@/lib/qr/signer";

const require = createRequire(import.meta.url);
const wasmBinary = readFileSync(require.resolve("zxing-wasm/reader/zxing_reader.wasm")).buffer as ArrayBuffer;

/** Poster tokens as the print page signs them, made repeatable with fixed inputs. */
async function posterTokens(count: number): Promise<string[]> {
  const tokens: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const hex = i.toString(16).padStart(12, "0");
    tokens.push(
      await signQrCredential(
        {
          iss: "trchr:office",
          aud: "trchr:attendance",
          kid: "k1",
          checkpointId: `5f0c2a9e-1b7d-4c3e-9a51-${hex}`,
          action: i % 2 ? "TIME_OUT" : "TIME_IN",
          credentialVersion: 1 + (i % 4),
          notBeforeUtc: new Date(Date.UTC(2026, 0, 1) + i * 61_000),
          expiresAtUtc: new Date(Date.UTC(2026, 6, 1) + i * 61_000),
        },
        "unit-test-qr-signing-secret-32chars!",
      ),
    );
  }
  return tokens;
}

/**
 * A camera-like grey frame: the code scaled by a non-whole factor, softened by
 * a 3x3 blur, as a phone held close to a poster would see it.
 */
function cameraFrame(text: string, scale: number): { data: Uint8ClampedArray; width: number; height: number } {
  const matrix = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.L, new Map()).getMatrix();
  const quiet = 6;
  const n = matrix.getWidth();
  const size = Math.round((n + 2 * quiet) * scale);
  const at = (x: number, y: number) => {
    const mx = Math.floor(x) - quiet;
    const my = Math.floor(y) - quiet;
    return mx >= 0 && my >= 0 && mx < n && my < n && matrix.get(mx, my) === 1 ? 40 : 215;
  };
  const sharp = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      sharp[y * size + x] =
        (at((x + 0.25) / scale, (y + 0.25) / scale) +
          at((x + 0.75) / scale, (y + 0.25) / scale) +
          at((x + 0.25) / scale, (y + 0.75) / scale) +
          at((x + 0.75) / scale, (y + 0.75) / scale)) /
        4;
    }
  }
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < size && yy < size) {
            sum += sharp[yy * size + xx]!;
            count += 1;
          }
        }
      }
      const i = 4 * (y * size + x);
      data[i] = data[i + 1] = data[i + 2] = sum / count;
      data[i + 3] = 255;
    }
  }
  return { data, width: size, height: size };
}

/** The decoder the scan page used before: @zxing/library's QRCodeReader. */
function oldDecoderReads(frame: { data: Uint8ClampedArray; width: number; height: number }): string | null {
  const luma = new Uint8ClampedArray(frame.width * frame.height);
  for (let i = 0; i < luma.length; i += 1) luma[i] = frame.data[4 * i]!;
  try {
    const source = new RGBLuminanceSource(luma, frame.width, frame.height);
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
  } catch {
    return null;
  }
}

describe("QR frame reader", () => {
  let reader: FrameReader;

  beforeAll(async () => {
    reader = await loadFrameReader({ wasmBinary });
  });

  it("reads poster codes held close to the camera that the old decoder missed", async () => {
    const tokens = await posterTokens(60);
    const frames = tokens.map((token) => cameraFrame(token, 6.2));

    // The old decoder misses some of these; otherwise this test proves nothing.
    const missedBefore = tokens.filter((token, i) => oldDecoderReads(frames[i]!) !== token);
    expect(missedBefore.length).toBeGreaterThan(0);

    const read = await Promise.all(frames.map((frame) => reader.read(frame as unknown as ImageData)));
    expect(read).toEqual(tokens);
  });

  it("reads codes at a normal scanning distance", async () => {
    const tokens = await posterTokens(20);
    const read = await Promise.all(tokens.map((token) => reader.read(cameraFrame(token, 3.4) as unknown as ImageData)));
    expect(read).toEqual(tokens);
  });

  it("answers null for a frame with no code", async () => {
    const blank = { data: new Uint8ClampedArray(320 * 240 * 4).fill(200), width: 320, height: 240 };
    await expect(reader.read(blank as unknown as ImageData)).resolves.toBeNull();
  });
});
