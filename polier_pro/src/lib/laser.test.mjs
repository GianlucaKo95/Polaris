import test from "node:test";
import assert from "node:assert/strict";
import { boschMessung, leicaMessung } from "./laser.js";

const hex = s => s.trim().split(/\s+/).map(x => parseInt(x, 16));

test("Bosch GLM: Messrahmen C0 55 10 liefert Meter ab Byte 7", () => {
  // aus einem mitgeschnittenen Rahmen eines GLM 100 C: 1,484 m
  assert.equal(boschMessung(hex("C0 55 10 0A 08 6B 00 A0 F8 BD 3F F7 E4 BD 3F C6 DC C1 3F 8A")), 1.484);
  assert.equal(boschMessung(hex("C0 55 10 0A 08 6A 00 DC D7 C1 3F 4E D1 C1 3F C6 DC C1 3F 3C")), 1.514);
});
test("Bosch GLM: andere Rahmen und Unsinn werden ignoriert", () => {
  assert.equal(boschMessung(hex("C0 55 02 01 00 1A")), null);
  assert.equal(boschMessung(hex("00 04 13 0E 00 00 32")), null);
  assert.equal(boschMessung([]), null);
});
test("Leica DISTO: Float32 LE in den ersten 4 Bytes", () => {
  const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, 3.257, true);
  assert.equal(leicaMessung(b), 3.257);
  assert.equal(leicaMessung([0, 0, 0, 0]), null);
});
