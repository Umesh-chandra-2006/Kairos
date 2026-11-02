const LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
type Level = (typeof LEVELS)[number];

function threshold(): number {
  const level = (process.env.LOG_LEVEL ?? "info") as Level;
  const index = LEVELS.indexOf(level);
  return index === -1 ? 1 : index;
}

function write(level: Exclude<Level, "silent">, fields: Record<string, unknown>, message: string): void {
  if (LEVELS.indexOf(level) < threshold()) return;
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg: message, ...serialize(fields) });
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

function serialize(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value;
  }
  return out;
}

/** Minimal JSON-lines logger. One line per event; never log audio, passwords or tokens. */
export const logger = {
  debug: (fields: Record<string, unknown>, message: string) => write("debug", fields, message),
  info: (fields: Record<string, unknown>, message: string) => write("info", fields, message),
  warn: (fields: Record<string, unknown>, message: string) => write("warn", fields, message),
  error: (fields: Record<string, unknown>, message: string) => write("error", fields, message),
};
