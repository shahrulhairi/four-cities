/**
 * Priority queue of things due at a known tick (a birth 9 months after
 * conception, a graduation, an election). Ties break by insertion order,
 * so the order is always deterministic.
 */

export interface Scheduled<T> {
  tick: number;
  seq: number;
  payload: T;
}

export class Scheduler<T> {
  private heap: Scheduled<T>[] = [];
  private seq = 0;

  get size(): number {
    return this.heap.length;
  }

  schedule(tick: number, payload: T): void {
    const item = { tick, seq: this.seq++, payload };
    this.heap.push(item);
    this.up(this.heap.length - 1);
  }

  /** Remove and return every item due at or before `tick`, in order. */
  popDue(tick: number): T[] {
    const out: T[] = [];
    while (this.heap.length > 0 && (this.heap[0] as Scheduled<T>).tick <= tick) {
      out.push(this.pop().payload);
    }
    return out;
  }

  private pop(): Scheduled<T> {
    const top = this.heap[0] as Scheduled<T>;
    const last = this.heap.pop() as Scheduled<T>;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.down(0);
    }
    return top;
  }

  private less(i: number, j: number): boolean {
    const a = this.heap[i] as Scheduled<T>;
    const b = this.heap[j] as Scheduled<T>;
    return a.tick < b.tick || (a.tick === b.tick && a.seq < b.seq);
  }

  private swap(i: number, j: number): void {
    const t = this.heap[i] as Scheduled<T>;
    this.heap[i] = this.heap[j] as Scheduled<T>;
    this.heap[j] = t;
  }

  private up(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  private down(i: number): void {
    const n = this.heap.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }

  toJSON(): { seq: number; items: Scheduled<T>[] } {
    return { seq: this.seq, items: [...this.heap] };
  }

  static fromJSON<T>(data: { seq: number; items: Scheduled<T>[] }): Scheduler<T> {
    const s = new Scheduler<T>();
    s.seq = data.seq;
    s.heap = [...data.items];
    return s;
  }
}
