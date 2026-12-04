// Copies the QR decoder's WebAssembly file into public/ so the scan page loads
// it from this site, not from a CDN. Runs after npm install and before builds.
// The URL it is served at is ZXING_WASM_URL in src/lib/qr/frame-reader.ts.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = require.resolve("zxing-wasm/reader/zxing_reader.wasm");
const targetDir = join(root, "public", "vendor", "zxing");

mkdirSync(targetDir, { recursive: true });
copyFileSync(source, join(targetDir, "zxing_reader.wasm"));
console.log("Copied zxing_reader.wasm to public/vendor/zxing/");
