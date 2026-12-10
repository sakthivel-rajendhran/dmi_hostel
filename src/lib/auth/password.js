import crypto from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_KEYLEN = 64;

/**
 * Hash a plaintext password asynchronously with a random 16-byte salt using scrypt.
 * Format: scrypt:<hexSalt>:<hexDerivedKey>
 */
export async function hashPassword(plainPassword) {
  const clean = String(plainPassword ?? "");
  if (!clean) {
    throw new Error("Cannot hash an empty password.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(clean, salt, SCRYPT_KEYLEN);
  return `scrypt:${salt}:${Buffer.from(derived).toString("hex")}`;
}

/**
 * Verify a candidate password asynchronously against a stored scrypt hash using constant-time comparison.
 */
export async function verifyPassword(candidatePassword, storedHash) {
  if (!candidatePassword || !storedHash) return false;
  const stored = String(storedHash);
  if (!stored.startsWith("scrypt:")) return false;

  const parts = stored.split(":");
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;

  try {
    const derived = Buffer.from(await scryptAsync(String(candidatePassword), salt, SCRYPT_KEYLEN));
    const expected = Buffer.from(hexHash, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
