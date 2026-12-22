/** Settings as plain strings. A missing or blank value counts as not set. */
export type ConfigSource = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function read(source: ConfigSource, key: string): string | null {
  const value = source[key]?.trim();
  return value === undefined || value.length === 0 ? null : value;
}
