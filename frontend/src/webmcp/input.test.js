import { describe, expect, it } from "vitest";
import { ToolError } from "./errors";
import {
  optionalBoolean,
  optionalEnum,
  optionalNumber,
  optionalString,
  parseParts,
  requireEnum,
  requireNumber,
  requireString,
} from "./input";

describe("text", () => {
  it("trims text and rejects empty or non-text values with the field name", () => {
    expect(requireString("  oi ", "name")).toBe("oi");
    expect(() => requireString("  ", "name")).toThrow('Informe "name"');
    expect(() => requireString(5, "name")).toThrow(ToolError);
    expect(optionalString(undefined, "name")).toBeUndefined();
    expect(optionalString("", "name")).toBeUndefined();
  });
});

describe("numbers", () => {
  it("accepts numbers inside the bounds, and only real numbers (never text)", () => {
    expect(optionalNumber(undefined, "x")).toBeUndefined();
    expect(requireNumber(5, "x", { min: 1, max: 10 })).toBe(5);
    expect(() => requireNumber("5", "x")).toThrow("deve ser um número");
    expect(() => requireNumber(Number.NaN, "x")).toThrow(ToolError);
    expect(() => requireNumber(0, "x", { min: 1 })).toThrow("no mínimo 1");
    expect(() => requireNumber(11, "x", { max: 10 })).toThrow("no máximo 10");
    expect(() => requireNumber(1.5, "x", { integer: true })).toThrow("inteiro");
    expect(() => requireNumber(undefined, "x")).toThrow('Informe "x"');
  });
});

describe("booleans and enums", () => {
  it("validates them and lists the accepted values", () => {
    expect(optionalBoolean(true, "b")).toBe(true);
    expect(optionalBoolean(undefined, "b")).toBeUndefined();
    expect(() => optionalBoolean("true", "b")).toThrow("verdadeiro ou falso");
    expect(optionalEnum("a", "e", ["a", "b"])).toBe("a");
    expect(() => optionalEnum("z", "e", ["a", "b"])).toThrow("a, b");
    expect(() => requireEnum(undefined, "e", ["a", "b"])).toThrow('Informe "e"');
  });
});

describe("parseParts", () => {
  it("returns product ids as text, ignoring empty slots", () => {
    expect(parseParts(undefined)).toEqual({});
    expect(parseParts({ cpu: 1, ram: "", gpu: "14" })).toEqual({ cpu: "1", gpu: "14" });
  });

  it("rejects unknown slots, listing the valid ones", () => {
    expect(() => parseParts({ monitor: "1" })).toThrow(/Posição desconhecida "monitor".*cpu/);
  });

  it("rejects values that are not ids", () => {
    expect(() => parseParts([])).toThrow(ToolError);
    expect(() => parseParts({ cpu: { id: 1 } })).toThrow('posição "cpu"');
  });
});
