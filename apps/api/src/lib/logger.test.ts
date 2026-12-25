import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { DB } from "@kairos/db/client";
import { users } from "@kairos/db/schema";
import { drizzle } from "drizzle-orm/mysql2";
import { errorHandler } from "../middleware/errorHandler";
import { logger, redact } from "./logger";

const HASH = "$2b$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyzABCDEF";

describe("logger", () => {
  let lines: string[] = [];
  beforeEach(() => {
    lines = [];
    vi.stubEnv("LOG_LEVEL", "info");
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("keeps the row out of the log when a database write fails", async () => {
    // Port 1 refuses at once, so this is a real failed write, with no database needed.
    const db = drizzle("mysql://x:x@127.0.0.1:1/x_test") as unknown as DB;
    const err = await db.insert(users).values({ email: "asha@example.com", passwordHash: HASH, name: "Asha Rao" }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(String(err)).toContain("asha@example.com"); // the danger is real

    const res = { headersSent: false, status: () => res, json: () => res } as unknown as Response;
    errorHandler(err, { path: "/api/auth/register" } as never, res, () => {});

    const log = lines.join("\n");
    for (const secret of ["asha", "Asha Rao", HASH]) expect(log).not.toContain(secret);
    // Still enough to find the cause.
    expect(log).toContain("insert into `users`");
    expect(log).toContain("ECONNREFUSED");
    expect(log).toContain(" at ");
  });

  it("keeps the value out when the database names it in its own message", () => {
    const duplicate = Object.assign(new Error("Duplicate entry 'I led a team' for key 'x'"), { code: "ER_DUP_ENTRY", sqlState: "23000" });
    logger.error({ err: new Error("outer", { cause: duplicate }) }, "write failed");
    expect(lines[0]).not.toContain("I led a team");
    expect(lines[0]).toContain("ER_DUP_ENTRY");
  });

  it("hides emails, password hashes and tokens anywhere in a line", () => {
    const line = redact(`for a.b+c@mail.example.in ${HASH} Authorization: Bearer abc.def eyJhbGciOi.eyJzdWIi.c2lnbmF0`);
    expect(line).toBe("for [email] [hash] Authorization: Bearer [token] [token]");
  });

  it("leaves ordinary errors readable", () => {
    logger.error({ err: new Error("Worker stopped"), path: "/x" }, "Unhandled error");
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: "error", msg: "Unhandled error", path: "/x", err: { message: "Worker stopped" } });
  });
});
