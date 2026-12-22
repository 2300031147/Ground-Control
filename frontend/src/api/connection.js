// Collapse bursts into one follow-up read. A disposed session cannot publish late results.
export function createRefreshQueue(read, apply, fail) {
  let running,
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

export function subscribeWithRetry(connect, onEvent, onStatus, delay = 2000) {
  let stopped = false,
    retry,
    disconnect;
  function start() {
    disconnect = connect(onEvent, (status, message) => {
      if (stopped) return;
      onStatus(status, message);
      if (status === 'disconnected') retry = setTimeout(start, delay);
    });
  }
  start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    disconnect();
  };
}
