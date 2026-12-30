/**
 * Remembers the last few answers for a while, so that correcting a detail
 * doesn't mean asking a shop or a model again. Failures aren't kept.
 */
export class Recent<T> {
  private readonly entries = new Map<
    string,
    { value: Promise<T>; until: number }
  >();

  constructor(
    private readonly size: number,
    private readonly keepMs: number,
  ) {}

  get(key: string, make: () => Promise<T>): Promise<T> {
    const known = this.peek(key);
    if (known) return known;
    const value = make();
    this.entries.delete(key);
    this.entries.set(key, { value, until: Date.now() + this.keepMs });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    if (Number.isFinite(this.keepMs)) {
      setTimeout(() => {
        if (this.entries.get(key)?.value === value) this.entries.delete(key);
      }, this.keepMs).unref();
    }
    // A Map lists its oldest entry first.
    const [oldest] = this.entries.keys();
    if (this.entries.size > this.size) this.entries.delete(oldest);
    return value;
  }

  peek(key: string): Promise<T> | undefined {
    const entry = this.entries.get(key);
    return entry && entry.until > Date.now() ? entry.value : undefined;
  }
}
