export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTelegramAutoPostWorker } = await import(
      "./src/lib/telegram/background-worker"
    );
    startTelegramAutoPostWorker();
  }
}
