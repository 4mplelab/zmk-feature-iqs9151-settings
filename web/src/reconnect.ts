/** One attempt at a time. Cancellation invalidates stale completions and retry timers. */
export class Reconnector {
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private abort?: AbortController;
  private failures = 0;
  private active = false;
  private attempt: (signal: AbortSignal) => Promise<boolean>;
  private waiting: () => void;
  constructor(
    attempt: (signal: AbortSignal) => Promise<boolean>,
    waiting: () => void
  ) {
    this.attempt = attempt;
    this.waiting = waiting;
  }
  start() {
    this.stop();
    this.active = true;
    this.failures = 0;
    const generation = this.generation;
    const run = async () => {
      if (!this.active || generation !== this.generation) return;
      this.abort = new AbortController();
      let connected = false;
      try {
        connected = await this.attempt(this.abort.signal);
      } catch {
        /* Retry, never pick a different device. */
      }
      if (!this.active || generation !== this.generation || connected) return;
      this.waiting();
      this.timer = setTimeout(
        run,
        Math.min(15000, 2000 * 2 ** Math.min(this.failures++, 3))
      );
    };
    void run();
  }
  stop() {
    this.active = false;
    this.generation++;
    clearTimeout(this.timer);
    this.abort?.abort();
    this.abort = undefined;
  }
}
