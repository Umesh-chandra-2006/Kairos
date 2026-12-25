const LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
type Level = (typeof LEVELS)[number];

function threshold(): number {
  const level = (process.env.LOG_LEVEL ?? "info") as Level;
  const index = LEVELS.indexOf(level);
  return index === -1 ? 1 : index;
}

function write(level: Exclude<Level, "silent">, fields: Record<string, unknown>, message: string): void {
  if (LEVELS.indexOf(level) < threshold()) return;
  const line = redact(JSON.stringify({ level, time: new Date().toISOString(), msg: message, ...serialize(fields) }));
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

/**
 * What is safe to log about an error. A failed database write carries the row it tried to save
 * (email, password hash, transcript) in its message, its stack and its cause, so for those only
 * the statement with its placeholders and the database's error code are kept.
 */
function describeError(err: Error, depth = 0): Record<string, unknown> {
  const { code, errno, query, cause } = err as Error & { code?: unknown; errno?: unknown; query?: unknown };
  const fromDatabase = typeof query === "string" || "sqlMessage" in err || "sqlState" in err;
  const message = !fromDatabase ? err.message : typeof query === "string" ? `Failed query: ${query}` : "Database error";
  return {
    name: err.name,
    message,
    ...(code !== undefined ? { code } : {}),
    ...(errno !== undefined ? { errno } : {}),
    // The first lines of a stack repeat the message; the frames are what helps.
    stack: (err.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)).join("\n"),
    ...(cause instanceof Error && depth < 3 ? { cause: describeError(cause, depth + 1) } : {}),
  };
}

function serialize(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) out[key] = value instanceof Error ? describeError(value) : value;
  return out;
}

/** Second net: whatever slips into a line, emails, password hashes and sign-in tokens never leave it. */
export function redact(line: string): string {
  return line
    .replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, "[email]")
    .replace(/\$2[aby]\$\d\d\$[./\w]+/g, "[hash]")
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/Bearer [\w.~+/=-]+/gi, "Bearer [token]");
}

/** Minimal JSON-lines logger. One line per event; never log audio, passwords, tokens, emails or transcripts. */
export const logger = {
  debug: (fields: Record<string, unknown>, message: string) => write("debug", fields, message),
  info: (fields: Record<string, unknown>, message: string) => write("info", fields, message),
  warn: (fields: Record<string, unknown>, message: string) => write("warn", fields, message),
  error: (fields: Record<string, unknown>, message: string) => write("error", fields, message),
};
