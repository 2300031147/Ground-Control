interface ScheduledJob {
  id: string;
  timer: NodeJS.Timeout;
  kind: 'interval' | 'timeout';
}

/**
 * Deterministic timer and periodic task scheduler with guaranteed shutdown cleanup.
 */
export class TaskScheduler {
  private readonly jobs = new Map<string, ScheduledJob>();

  scheduleInterval(id: string, intervalMs: number, task: () => void | Promise<void>): void {
    this.cancel(id);
    let running = false;
    const timer = setInterval(() => {
      if (running) return;
      running = true;
      Promise.resolve()
        .then(() => task())
        .catch(() => {
          // Swallow isolated task error; callers log internally
        })
        .finally(() => {
          running = false;
        });
    }, intervalMs);
    timer.unref?.();
    this.jobs.set(id, { id, timer, kind: 'interval' });
  }

  scheduleTimeout(id: string, delayMs: number, task: () => void | Promise<void>): void {
    this.cancel(id);
    const timer = setTimeout(() => {
      this.jobs.delete(id);
      Promise.resolve()
        .then(() => task())
        .catch(() => {});
    }, delayMs);
    timer.unref?.();
    this.jobs.set(id, { id, timer, kind: 'timeout' });
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.kind === 'interval') clearInterval(job.timer);
    else clearTimeout(job.timer);
    this.jobs.delete(id);
    return true;
  }

  cancelAll(): void {
    for (const id of [...this.jobs.keys()]) {
      this.cancel(id);
    }
  }

  get activeCount(): number {
    return this.jobs.size;
  }
}
