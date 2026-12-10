import { Reconnector } from "../src/reconnect";

describe("same-device reconnect scheduler", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it("retries with backoff, stops after success, and never overlaps attempts", async () => {
    let active = 0;
    const attempt = jest.fn(async () => {
      expect(++active).toBe(1);
      active--;
      return attempt.mock.calls.length === 3;
    });
    const retry = new Reconnector(attempt, jest.fn());
    retry.start();
    await jest.advanceTimersByTimeAsync(0);
    expect(attempt).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1999);
    expect(attempt).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(4000);
    expect(attempt).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(60000);
    expect(attempt).toHaveBeenCalledTimes(3);
    retry.stop();
  });
  it("cancel aborts in-flight work and ignores its late completion", async () => {
    let finish!: (result: boolean) => void;
    let signal!: AbortSignal;
    const attempt = jest.fn((s: AbortSignal) => {
      signal = s;
      return new Promise<boolean>((resolve) => {
        finish = resolve;
      });
    });
    const waiting = jest.fn();
    const retry = new Reconnector(attempt, waiting);
    retry.start();
    retry.stop();
    expect(signal.aborted).toBe(true);
    finish(false);
    await jest.advanceTimersByTimeAsync(60000);
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(waiting).not.toHaveBeenCalled();
  });
});
