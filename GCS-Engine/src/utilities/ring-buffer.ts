/**
 * Fixed-capacity FIFO circular buffer for bounded telemetry/event queues.
 * Drops oldest entries on overflow and tracks drop count for backpressure metrics.
 */
export class BoundedRingBuffer<T> {
  private readonly buffer: Array<T | undefined>;
  private head = 0;
  private tail = 0;
  private count = 0;
  private dropped = 0;

  constructor(public readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`BoundedRingBuffer capacity must be a positive integer, got ${capacity}`);
    }
    this.buffer = new Array<T | undefined>(capacity);
  }

  push(item: T): boolean {
    let overwritten = false;
    if (this.count === this.capacity) {
      this.head = (this.head + 1) % this.capacity;
      this.count--;
      this.dropped++;
      overwritten = true;
    }
    this.buffer[this.tail] = item;
    this.tail = (this.tail + 1) % this.capacity;
    this.count++;
    return !overwritten;
  }

  shift(): T | undefined {
    if (this.count === 0) return undefined;
    const item = this.buffer[this.head];
    this.buffer[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this.count--;
    return item;
  }

  drain(): T[] {
    const out: T[] = [];
    while (this.count > 0) {
      const v = this.shift();
      if (v !== undefined) out.push(v);
    }
    return out;
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }

  get size(): number {
    return this.count;
  }

  get droppedCount(): number {
    return this.dropped;
  }
}
