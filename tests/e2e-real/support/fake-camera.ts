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

import { APP_ORIGIN, OFFICE } from "./env";

const WIDTH = 640;
const HEIGHT = 480;
/** Largest share of the frame the code may cover, leaving a white quiet zone around it. */
const QR_MAX_SIZE = 440;

/** Smallest module size the fake camera frame is drawn at. */
const MIN_MODULE_PX = 3;

type Action = "Time in" | "Time out";

/** A poster's QR modules, as read from the print page's SVG. */
interface PosterModules {
  readonly cells: ReadonlyArray<readonly [col: number, row: number]>;
  readonly modules: number;
}

/**
 * Reads the QR poster for one checkpoint on /hr/setup/qr/print-all and returns
 * it as a grey-scale camera frame, exactly as the print page signed it.
 *
 * The scan page used to read codes with @zxing/library, which could not read
 * about one such frame in four, so this helper used to retry until it found a
 * readable poster. The scan page now uses zxing-wasm and must read any poster;
 * tests/unit/qr-frame-reader.test.ts proves it reads codes the old decoder misses.
 */
export async function posterFrame(hrPage: Page, action: Action): Promise<Buffer> {
  const poster = await readPoster(hrPage, action);
  return drawFrame(poster, largestModulePx(poster));
}

/** Loads the print page (which signs the poster token again) and reads its QR modules. */
async function readPoster(hrPage: Page, action: Action): Promise<PosterModules> {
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
  const cells = rects.map(([x, y]) => [Math.round((x! - minX) / size), Math.round((y! - minY) / size)] as const);
  return { cells, modules };
}

function largestModulePx(poster: PosterModules): number {
  const px = Math.floor(QR_MAX_SIZE / poster.modules);
  expect(px, "the code is too dense for the fake camera frame").toBeGreaterThanOrEqual(MIN_MODULE_PX);
  return px;
}

/** Draws the modules at a whole number of pixels each, so the frame is as sharp as a printed poster. */
function drawFrame(poster: PosterModules, px: number): Buffer {
  const luma = Buffer.alloc(WIDTH * HEIGHT, 255);
  const left = Math.floor((WIDTH - poster.modules * px) / 2);
  const top = Math.floor((HEIGHT - poster.modules * px) / 2);
  for (const [col, row] of poster.cells) {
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

export interface GeolocationCalls {
  watches: number;
  requests: number;
  /** Timestamp of the newest reading a watch received, or 0. */
  lastWatchFixAt: number;
}

/**
 * Counts the page's location requests, so a test can see that the scan
 * watched the location during the selfie and reused that reading.
 * Call before opening the page.
 */
export async function recordGeolocationCalls(page: Page) {
  await page.addInitScript(() => {
    const geo = navigator.geolocation;
    const calls = { watches: 0, requests: 0, lastWatchFixAt: 0 };
    (window as unknown as { __geoCalls: typeof calls }).__geoCalls = calls;
    const watch = geo.watchPosition.bind(geo);
    const current = geo.getCurrentPosition.bind(geo);
    geo.watchPosition = (success, error, options) => {
      calls.watches += 1;
      return watch(
        (position) => {
          calls.lastWatchFixAt = Math.max(calls.lastWatchFixAt, position.timestamp);
          success(position);
        },
        error,
        options,
      );
    };
    geo.getCurrentPosition = (success, error, options) => {
      calls.requests += 1;
      current(success, error, options);
    };
  });
}

export function geolocationCalls(page: Page): Promise<GeolocationCalls> {
  return page.evaluate(() => (window as unknown as { __geoCalls: GeolocationCalls }).__geoCalls);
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
  /** The internet address the phone appears to come from (as Vercel reports it). */
  clientIp?: string;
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
    ...(options.clientIp ? { extraHTTPHeaders: { "x-real-ip": options.clientIp } } : {}),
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
