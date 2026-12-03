/**
 * Starts the real-mode app and test inbox and keeps them running until stopped
 * (Ctrl+C or SIGTERM). Used by the nightly Claude QA run, and handy locally:
 *
 *   E2E_REAL_DATABASE_URL=postgresql://... npm run qa:serve
 *
 * Same setup as the real-mode Playwright suite: throwaway database only,
 * generated secrets, email captured at http://127.0.0.1:2526/messages.
 */

import globalSetup from "./global-setup";
import { APP_ORIGIN, HR_EMAIL, MAIL_API } from "./support/env";

const teardown = await globalSetup();
console.log(`[e2e-real] app ready at ${APP_ORIGIN} (HR: ${HR_EMAIL}); inbox at ${MAIL_API}/messages`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await teardown();
  process.exit(0);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
setInterval(() => undefined, 60_000);
