/**
 * Chromium's fake camera, showing a printed office QR poster.
 *
 * The poster comes from the HR print page: its QR SVG is redrawn as a
 * grey-scale video frame and written to a .y4m file that Chromium plays on
 * loop (--use-file-for-fake-video-capture).
 * The intern's scan screen then reads the code with its real decoder, and the
 * selfie is a real camera frame that has to pass the server's photo checks.
 */

import { writeFileSync } from "node:fs";

import { chromium, devices, expect, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";

import { APP_ORIGIN, OFFICE } from "./env";

const WIDTH = 640;
const HEIGHT = 480;
/** Largest share of the frame the code may cover, leaving a white quiet zone around it. */
const QR_MAX_SIZE = 440;

/** Differently signed posters to try before giving up (roughly 1 in 4 can't be read; see posterFrame). */
const POSTER_ATTEMPTS = 10;

/**
 * Reads the QR poster for one checkpoint on /hr/setup/qr/print-all and returns
 * it as a grey-scale camera frame that the scan page's decoder can read.
 *
 * The scan page reads codes with zxing. On a still, pixel-exact frame, zxing's
 * finder-pattern search sometimes locks onto a run of data modules that looks
 * like a corner marker and then never reads the code. Whether this happens
 * depends on the code's content, and the print page signs the token again on
 * every load, so roughly one poster in four was unreadable and the scan tests
 * failed at random. A real phone moves and gets new frames; the fake camera
 * shows the same frame forever. So each frame is checked with the same zxing
 * reader first, and an unreadable one is replaced by a newly signed poster.
 * The scan itself is unchanged: the browser still has to read the code and the
 * server still has to accept it.
 */
export async function posterFrame(hrPage: Page, action: "Time in" | "Time out"): Promise<Buffer> {
  for (let attempt = 1; attempt <= POSTER_ATTEMPTS; attempt += 1) {
    const frame = await drawPoster(hrPage, action);
    if (zxingReads(frame)) return frame;
    // The token's issue time is in whole seconds: a reload within the same second
    // would sign exactly the same code again.
    await hrPage.waitForTimeout(1_000);
  }
  throw new Error(`zxing could not read any of ${POSTER_ATTEMPTS} differently signed ${action} posters`);
}

/** True if zxing, configured as the scan page uses it, reads a QR code in the frame. */
function zxingReads(luma: Buffer): boolean {
  const source = new RGBLuminanceSource(new Uint8ClampedArray(luma), WIDTH, HEIGHT);
  try {
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText().length > 0;
  } catch {
    return false;
  }
}

/**
 * Loads the print page (which signs the poster token again) and redraws the poster's
 * SVG modules at a whole number of pixels each, so the frame is as sharp as a
 * printed poster.
 */
async function drawPoster(hrPage: Page, action: "Time in" | "Time out"): Promise<Buffer> {
  await hrPage.goto("/hr/setup/qr/print-all");
  const qr = hrPage.getByRole("img", { name: new RegExp(`^QR code for ${action}`) }).first();
  await expect(qr).toBeVisible();
  const rects = await qr.evaluate((svg) =>
    Array.from(svg.querySelectorAll("rect"))
      .filter((rect) => rect.getAttribute("fill") === "#000000")
      .map((rect) => [Number(rect.getAttribute("x")), Number(rect.getAttribute("y")), Number(rect.getAttribute("width"))]),
  );
  expect(rects.length, "the poster should draw its QR modules as SVG rects").toBeGreaterThan(100);

  const size = rects[0]![2]!;
  const minX = Math.min(...rects.map((r) => r[0]!));
  const minY = Math.min(...rects.map((r) => r[1]!));
  const modules = Math.max(...rects.map((r) => Math.max(r[0]! - minX, r[1]! - minY))) / size + 1;
  const px = Math.floor(QR_MAX_SIZE / modules);
  expect(px, "the code is too dense for the fake camera frame").toBeGreaterThanOrEqual(3);

  const luma = Buffer.alloc(WIDTH * HEIGHT, 255);
  const left = Math.floor((WIDTH - modules * px) / 2);
  const top = Math.floor((HEIGHT - modules * px) / 2);
  for (const [x, y] of rects) {
    const col = Math.round((x! - minX) / size);
    const row = Math.round((y! - minY) / size);
    for (let dy = 0; dy < px; dy += 1) {
      luma.fill(0, (top + row * px + dy) * WIDTH + left + col * px, (top + row * px + dy) * WIDTH + left + (col + 1) * px);
    }
  }
  return luma;
}

/**
 * Writes a looping YUV4MPEG2 video (4:2:0, grey) for Chromium's fake camera.
 *
 * By default the camera first shows a plain wall (a soft gradient, no code) for
 * half a second and then the poster for a second and a half, like a phone being
 * raised to the poster. `posterFromFirstFrame` shows only the poster.
 */
export function writeCameraFile(file: string, poster: Buffer, options: { posterFromFirstFrame?: boolean } = {}) {
  const wall = Buffer.alloc(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) wall[y * WIDTH + x] = 60 + Math.round((150 * (x + y)) / (WIDTH + HEIGHT));
  }
  const chroma = Buffer.alloc((WIDTH / 2) * (HEIGHT / 2) * 2, 128);
  const frame = (luma: Buffer) => [Buffer.from("FRAME\n", "ascii"), luma, chroma];
  const frames = options.posterFromFirstFrame
    ? [poster]
    : [...Array<Buffer>(15).fill(wall), ...Array<Buffer>(45).fill(poster)];
  const header = Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F30:1 Ip A1:1 C420jpeg\n`, "ascii");
  writeFileSync(file, Buffer.concat([header, ...frames.flatMap(frame)]));
}

/** A GPS reading near the office pin, `jitterMeters` north of it, accurate to 12 m. */
function officeFix(jitterMeters = 0) {
  return { latitude: OFFICE.latitude + jitterMeters / 111_320, longitude: OFFICE.longitude, accuracy: 12 };
}

/**
 * Gives the phone a new location reading. Chromium stamps an emulated position
 * with the time it was set, while a real phone takes a new fix for each scan;
 * call this after the scan has started so the reading is newer than the scan.
 */
export async function takeFreshFix(context: BrowserContext, jitterMeters = 0) {
  await context.setGeolocation(officeFix(jitterMeters));
}

/**
 * A phone-sized Chromium whose camera shows `cameraFile`, with camera and
 * location allowed and the location set near the office pin.
 * `jitterMeters` keeps two scans from reporting identical coordinates.
 */
export async function launchPhone(options: {
  cameraFile: string;
  jitterMeters?: number;
  storageState?: Awaited<ReturnType<BrowserContext["storageState"]>>;
}): Promise<{ browser: Browser; context: BrowserContext; page: Page }> {
  const browser = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-video-capture=${options.cameraFile}`,
    ],
  });
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: APP_ORIGIN,
    permissions: ["camera", "geolocation"],
    geolocation: officeFix(options.jitterMeters),
    timezoneId: OFFICE.timeZone,
    ...(options.storageState ? { storageState: options.storageState } : {}),
  });
  const page = await context.newPage();
  return { browser, context, page };
}

/**
 * Runs `steps` on a phone browser and closes it. On failure the phone's screen
 * is attached to the report (the test's trace also covers its pages).
 */
export async function withPhone<T>(
  testInfo: TestInfo,
  name: string,
  options: Parameters<typeof launchPhone>[0],
  steps: (phone: { context: BrowserContext; page: Page }) => Promise<T>,
): Promise<T> {
  const phone = await launchPhone(options);
  const log: string[] = [];
  phone.page.on("console", (message) => log.push(`[${message.type()}] ${message.text()}`));
  phone.page.on("pageerror", (error) => log.push(`[pageerror] ${error.message}`));
  phone.page.on("response", (response) => {
    if (response.status() < 400 || !response.url().includes("/api/")) return;
    void response.text().then(
      (body) => log.push(`[http ${response.status()}] ${response.request().method()} ${response.url()} ${body.slice(0, 500)}`),
      () => undefined,
    );
  });
  try {
    return await steps(phone);
  } catch (error) {
    const slug = name.replace(/\W+/g, "-").toLowerCase();
    const file = testInfo.outputPath(`${slug}-screen.png`);
    if (await phone.page.screenshot({ path: file, fullPage: true }).then(() => true, () => false)) {
      await testInfo.attach(`${name} screen`, { path: file, contentType: "image/png" });
    }
    await testInfo.attach(`${name} console`, { body: log.join("\n") || "(empty)", contentType: "text/plain" });
    throw error;
  } finally {
    // Closing the context first lets the test runner keep its trace.
    await phone.context.close().catch(() => undefined);
    await phone.browser.close();
  }
}
