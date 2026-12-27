/** Running something again after a while, on a server that stays up: a plain timer. */
import type { Later } from "../../core/install/installer";

export function createNodeLater(log: (detail: string) => void): Later & { stop(): void } {
  let task: (() => Promise<number | null>) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = {
    runs(next: () => Promise<number | null>): void {
      task = next;
    },
    in(seconds: number): Promise<void> {
      clearTimeout(timer);
      timer = setTimeout(() => {
        task?.()
          .then((again) => (again === null ? undefined : later.in(again)))
          .catch((error: unknown) => log(`background work failed: ${error instanceof Error ? error.message : "unknown error"}`));
      }, seconds * 1_000);
      // Never keeps a stopping server alive.
      timer.unref();
      return Promise.resolve();
    },
    stop(): void {
      clearTimeout(timer);
      task = null;
    },
  };
  return later;
}
