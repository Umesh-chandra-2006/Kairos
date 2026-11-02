import crypto from "node:crypto";

/** Generate a cryptographically random opaque token. */
export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

/** SHA-256 hash of a token, so only hashes are stored in the DB. */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
