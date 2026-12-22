// Collapse bursts into one follow-up read. A disposed session cannot publish late results.
export function createRefreshQueue<T>(
  read: () => T | Promise<T>,
  apply: (snapshot: T) => void,
  fail: (error: unknown) => void,
) {
  let running: Promise<void> | undefined,
    queued = false,
    disposed = false;
  async function drain() {
    do {
      queued = false;
      try {
        const snapshot = await Promise.resolve().then(read);
        if (!disposed) apply(snapshot);
      } catch (error) {
        if (!disposed) fail(error);
      }
    } while (queued && !disposed);
    running = undefined;
  }
  return {
    poll() {
      if (!running) return this.refresh();
    },
    refresh() {
      if (disposed) return Promise.resolve();
      if (running) queued = true;
      else running = drain();
      return running;
    },
    dispose() {
      disposed = true;
    },
  };
}

type Status = 'connected' | 'error' | 'disconnected';
type Report = (status: Status, message?: string) => void;
type Connect<T> = (receive: (event: T) => void, report: Report) => () => void;

// Only the current socket may deliver events. Retry transport loss, never a vehicle command.
export function subscribeWithRetry<T>(
  connect: Connect<T>,
  onEvent: (event: T) => void,
  onStatus: Report,
  delay = 2000,
) {
  let stopped = false;
  let generation = 0;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disconnect: (() => void) | undefined;

  function start() {
    if (stopped) return;
    const id = ++generation;
    const current = () => !stopped && generation === id;
    const report: Report = (status, message) => {
      if (!current()) return;
      if (status === 'connected') failures = 0;
      if (status === 'disconnected') {
        generation++;
        const wait = Math.min(15000, delay * 2 ** Math.min(failures++, 4));
        retry = setTimeout(start, wait);
      }
      onStatus(status, message);
    };
    try {
      disconnect = connect((event) => {
        if (current()) onEvent(event);
      }, report);
    } catch (error) {
      report('disconnected', error instanceof Error ? error.message : 'Connection failed');
    }
  }
  start();
  return () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(retry);
    disconnect?.();
  };
}
