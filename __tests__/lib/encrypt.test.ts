import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Must be set before importing encrypt module
beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY = "a".repeat(64); // 32 bytes hex = 64 hex chars
});

afterEach(() => {
  delete process.env.TOKEN_ENCRYPTION_KEY;
  vi.resetModules();
});

describe("encrypt/decrypt", () => {
  it("round-trips plaintext correctly", async () => {
    const { encrypt, decrypt } = await import("@/lib/encrypt");
    const plaintext = "etsy_access_token_abc123";
    const ciphertext = encrypt(plaintext);
    expect(decrypt(ciphertext)).toBe(plaintext);
  });

  it("produces different ciphertext each time (random IV)", async () => {
    const { encrypt } = await import("@/lib/encrypt");
    const plaintext = "same_token";
    const ct1 = encrypt(plaintext);
    const ct2 = encrypt(plaintext);
    expect(ct1).not.toBe(ct2);
  });

  it("ciphertext is not plaintext (not base64 identity)", async () => {
    const { encrypt } = await import("@/lib/encrypt");
    const plaintext = "secret_token";
    const ciphertext = encrypt(plaintext);
    expect(ciphertext).not.toContain(plaintext);
    expect(ciphertext).not.toBe(plaintext);
  });

  it("ciphertext has 3 parts separated by colons", async () => {
    const { encrypt } = await import("@/lib/encrypt");
    const ciphertext = encrypt("token");
    const parts = ciphertext.split(":");
    expect(parts).toHaveLength(3);
  });

  it("throws on tampered ciphertext (auth tag mismatch)", async () => {
    const { encrypt, decrypt } = await import("@/lib/encrypt");
    const ciphertext = encrypt("token");
    const parts = ciphertext.split(":");
    // Flip a character in the encrypted portion
    parts[2] = parts[2].slice(0, -2) + "00";
    const tampered = parts.join(":");
    expect(() => decrypt(tampered)).toThrow();
  });

  it("throws on tampered auth tag", async () => {
    const { encrypt, decrypt } = await import("@/lib/encrypt");
    const ciphertext = encrypt("token");
    const parts = ciphertext.split(":");
    // Corrupt the auth tag
    parts[1] = "0".repeat(parts[1].length);
    const tampered = parts.join(":");
    expect(() => decrypt(tampered)).toThrow();
  });

  it("throws when TOKEN_ENCRYPTION_KEY is missing", async () => {
    delete process.env.TOKEN_ENCRYPTION_KEY;
    const { encrypt } = await import("@/lib/encrypt");
    expect(() => encrypt("token")).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });

  it("throws when TOKEN_ENCRYPTION_KEY is wrong length", async () => {
    process.env.TOKEN_ENCRYPTION_KEY = "abc123"; // too short
    const { encrypt } = await import("@/lib/encrypt");
    expect(() => encrypt("token")).toThrow(/64-character/);
  });

  it("throws on invalid ciphertext format", async () => {
    const { decrypt } = await import("@/lib/encrypt");
    expect(() => decrypt("notvalid")).toThrow(/Invalid ciphertext format/);
  });

  it("handles long tokens (Etsy tokens are ~300 chars)", async () => {
    const { encrypt, decrypt } = await import("@/lib/encrypt");
    const longToken = "x".repeat(300);
    const ciphertext = encrypt(longToken);
    expect(decrypt(ciphertext)).toBe(longToken);
  });
});
