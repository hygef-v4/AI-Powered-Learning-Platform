import { describe, expect, it } from "vitest";
import { fitsKeepalive, KEEPALIVE_MAX_BYTES } from "@/shared/api/keepalive";

describe("fitsKeepalive", () => {
  it("counts bytes rather than characters, so accented text reaches the limit sooner", () => {
    const quotes = 2;
    expect(fitsKeepalive("a".repeat(KEEPALIVE_MAX_BYTES - quotes))).toBe(true);
    expect(fitsKeepalive("a".repeat(KEEPALIVE_MAX_BYTES - quotes + 1))).toBe(false);
    expect(fitsKeepalive("ế".repeat(KEEPALIVE_MAX_BYTES / 3))).toBe(false);
  });
});
