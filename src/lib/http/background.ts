/**
 * Work that runs after the response is sent. The daily cron stays as the backup
 * for anything that fails or is skipped here.
 */

import { after } from "next/server";

import { logWarn } from "@/lib/http/logger";
import { runWorkerOnce } from "@/worker/queue";

/** Prepare the advisory reading for a just-queued correction. */
export function processReviewJobSoon(): void {
  try {
    after(async () => {
      try {
        await runWorkerOnce();
      } catch (error) {
        logWarn("review_job.after_failed", { error: error instanceof Error ? error.message : "unknown_error" });
      }
    });
  } catch {
    // after() only works while handling a request, as in unit tests that call handlers directly.
  }
}
