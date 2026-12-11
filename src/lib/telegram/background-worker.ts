import { processDueTelegramScheduledPosts } from "./scheduler-service";

interface TelegramWorkerGlobal {
  __travellinkTelegramWorkerStarted?: boolean;
}

const DEFAULT_POLL_MS = 30_000;
const MIN_POLL_MS = 10_000;
const INITIAL_DELAY_MS = 5_000;

function resolvePollIntervalMs(): number {
  const raw = Number.parseInt(
    process.env.TELEGRAM_AUTOPOST_POLL_MS?.trim() || "",
    10
  );
  if (!Number.isFinite(raw) || raw < MIN_POLL_MS) {
    return DEFAULT_POLL_MS;
  }
  return raw;
}

/**
 * Starts a singleton in-process background poller on Next.js Node.js runtime
 * so scheduled Telegram posts dispatch automatically even without an external cron service.
 */
export function startTelegramAutoPostWorker(): void {
  if (
    process.env.NEXT_RUNTIME === "edge" ||
    process.env.NODE_ENV === "test" ||
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.TELEGRAM_DISABLE_BACKGROUND_WORKER === "true"
  ) {
    return;
  }

  const globalState = globalThis as typeof globalThis & TelegramWorkerGlobal;
  if (globalState.__travellinkTelegramWorkerStarted) {
    return;
  }
  globalState.__travellinkTelegramWorkerStarted = true;

  const pollMs = resolvePollIntervalMs();
  console.info("[TELEGRAM_AUTOPOST_WORKER] Started", { pollMs });

  let inFlight = false;

  const runTick = async () => {
    if (inFlight) return;
    if (
      !process.env.TELEGRAM_BOT_TOKEN?.trim() ||
      !process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    ) {
      return;
    }

    inFlight = true;
    try {
      const summary = await processDueTelegramScheduledPosts({ limit: 10 });
      if (summary.error) {
        console.warn("[TELEGRAM_AUTOPOST_WORKER_WARN]", summary.error);
      }
      if (summary.processed > 0) {
        console.info("[TELEGRAM_AUTOPOST_WORKER]", {
          processed: summary.processed,
          sent: summary.sent,
          requeued: summary.requeued,
          failed: summary.failed,
        });
      }
    } catch (error: unknown) {
      console.error(
        "[TELEGRAM_AUTOPOST_WORKER_ERROR]",
        error instanceof Error ? error.message : error
      );
    } finally {
      inFlight = false;
    }
  };

  const initialTimer = setTimeout(() => {
    void runTick();
  }, INITIAL_DELAY_MS);
  initialTimer.unref?.();

  const pollTimer = setInterval(() => {
    void runTick();
  }, pollMs);
  pollTimer.unref?.();
}
