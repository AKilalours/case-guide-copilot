import { describe, expect, it } from "vitest";
import { ICD10CM, isRealCode } from "../src/icd10cm.js";

describe("ICD-10-CM list check", () => {
  const codes = new Set(["S134XXA", "M47816", "I10"]);
  it("matches codes written with or without the dot", () => {
    expect(isRealCode(codes, "S13.4XXA")).toBe(true);
    expect(isRealCode(codes, "m47.816")).toBe(true);
    expect(isRealCode(codes, "I10")).toBe(true);
  });
  it("rejects OCR misreads that still look like codes", () => {
    expect(isRealCode(codes, "S13.4KXD")).toBe(false);
    expect(isRealCode(codes, "S13.4XX")).toBe(false);
  });
  it("pins the release file by URL and checksum", () => {
    expect(ICD10CM.url).toMatch(/^https:\/\/www\.cms\.gov\//);
    expect(ICD10CM.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
