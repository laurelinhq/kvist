/** A crash before reconnection, or just after mounting the same UI, must not start a reload loop. */
export class ChromeRecovery {
  #retryAfter = 0;
  #closing = false;

  claim(now: number): boolean {
    if (this.#closing || now < this.#retryAfter) return false;
    this.#retryAfter = Infinity;

    return true;
  }

  connected(now: number): void {
    if (this.#retryAfter === Infinity) this.#retryAfter = now + 30_000;
  }

  close(): void {
    this.#closing = true;
  }

  get reconnecting(): boolean {
    return !this.#closing && this.#retryAfter === Infinity;
  }

  get closing(): boolean {
    return this.#closing;
  }
}
