/**
 * Runs `task` with an AbortSignal and rejects with `message` after `ms`, so a stalled network
 * request ends in a visible error instead of waiting forever.
 */
export function withTimeout<T>(task: (signal: AbortSignal) => Promise<T>, ms: number, message: string): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new Error(message)); }, ms);
  });
  return Promise.race([task(ctrl.signal), timeout]).finally(() => clearTimeout(timer));
}
