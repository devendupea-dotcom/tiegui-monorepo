type PollEnvironment = {
  isActive: () => boolean;
  schedule: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (timer: ReturnType<typeof setTimeout>) => void;
  subscribe: (wake: () => void) => () => void;
};

/** One request at a time; cleanup aborts work and background tabs stop polling. */
export function startInboxPolling(
  load: (signal: AbortSignal) => Promise<void>,
  intervalMs: number,
  environment: PollEnvironment = {
    isActive: () => document.visibilityState !== "hidden" && navigator.onLine,
    schedule: (callback, delay) => setTimeout(callback, delay),
    clear: timer => clearTimeout(timer),
    subscribe: wake => {
      document.addEventListener("visibilitychange", wake);
      window.addEventListener("online", wake);
      return () => {
        document.removeEventListener("visibilitychange", wake);
        window.removeEventListener("online", wake);
      };
    },
  },
) {
  let stopped = false;
  let running = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;

  async function run() {
    if (stopped || running) return;
    if (timer !== undefined) environment.clear(timer);
    if (!environment.isActive()) return;
    running = true;
    controller = new AbortController();
    try {
      await load(controller.signal);
      failures = 0;
    } catch {
      // The caller displays the request error; retries use bounded backoff.
      failures++;
    } finally {
      running = false;
      if (!stopped) timer = environment.schedule(() => void run(), Math.min(intervalMs * 2 ** failures, 30000));
    }
  }

  const unsubscribe = environment.subscribe(() => void run());
  void run();
  return () => {
    stopped = true;
    controller?.abort();
    if (timer !== undefined) environment.clear(timer);
    unsubscribe();
  };
}
