/**
 * Reads a QR code from one camera frame with zxing-wasm (zxing-cpp compiled
 * to WebAssembly). It reads poster codes the older @zxing/library decoder
 * misses, especially when the code is large in the frame.
 *
 * The WebAssembly file is served from this site (copied to public/ by
 * scripts/copy-zxing-wasm.mjs), never from the library's default CDN.
 */

import type { ReaderOptions } from "zxing-wasm/reader";

/** Where the browser loads the decoder from. Keep in step with scripts/copy-zxing-wasm.mjs. */
export const ZXING_WASM_URL = "/vendor/zxing/zxing_reader.wasm";

const READER_OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  tryHarder: true,
  maxNumberOfSymbols: 1,
};

export interface FrameReader {
  /** The text of the first QR code in the frame, or null if none was read. */
  read(frame: ImageData): Promise<string | null>;
}

/**
 * Loads the decoder. Rejects if the WebAssembly cannot be fetched or started
 * (for example an old browser), so the caller can fall back to another decoder.
 * Tests pass the file's bytes instead of fetching it.
 */
export async function loadFrameReader(options: { wasmBinary?: ArrayBuffer } = {}): Promise<FrameReader> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  await prepareZXingModule({
    overrides: options.wasmBinary
      ? { wasmBinary: options.wasmBinary }
      : { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? ZXING_WASM_URL : prefix + path) },
    fireImmediately: true,
  });
  return {
    async read(frame) {
      const results = await readBarcodes(frame, READER_OPTIONS);
      return results.find((result) => result.isValid && result.text)?.text ?? null;
    },
  };
}
