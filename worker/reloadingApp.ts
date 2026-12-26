/**
 * The app, built again when what is set up on the website changes (a voice service, outside sign-in). The copy of the
 * server that saved it rebuilds on its next request; others notice within `checkEveryMs`.
 */
export interface Built<App> {
  readonly app: App;
  /** What it was built from. */
  readonly revision: string;
}

export interface ReloadOptions<App> {
  readonly build: () => Promise<Built<App>>;
  readonly revision: () => Promise<string>;
  readonly checkEveryMs: () => Promise<number>;
  readonly now?: () => number;
  readonly log: (detail: string) => void;
}

export interface Reloading<App> {
  /** Called after a change on this copy of the server. */
  changed(): void;
  current(): Promise<App>;
}

export async function createReloading<App>(options: ReloadOptions<App>): Promise<Reloading<App>> {
  const now = options.now ?? Date.now;
  let built = await options.build();
  let checkedAt = now();
  let checking: Promise<void> | null = null;

  async function check(): Promise<void> {
    try {
      if ((await options.revision()) !== built.revision) built = await options.build();
    } catch (error) {
      // The app that works stays; the next check tries again.
      options.log(`could not apply a change made on the website: ${error instanceof Error ? error.message : "unknown_error"}`);
    }
  }

  return {
    changed(): void {
      checkedAt = Number.NEGATIVE_INFINITY;
    },
    async current(): Promise<App> {
      if (checking === null && now() - checkedAt >= (await options.checkEveryMs())) {
        checkedAt = now();
        checking = check().finally(() => (checking = null));
      }
      await checking;
      return built.app;
    },
  };
}
