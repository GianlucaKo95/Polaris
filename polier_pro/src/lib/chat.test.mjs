import { test } from "node:test";
import assert from "node:assert/strict";
import { chatGruppieren, ungelesen, tagText, sortieren } from "./chat.js";

const n = (id, autor, zeit, extra = {}) => ({ id, autor_id: autor, created_at: zeit, text: `t${id}`, ...extra });

test("gruppiert nach Tag und fasst Folgenachrichten zusammen", () => {
  const tage = chatGruppieren(sortieren([
    n(3, "b", "2026-12-23T08:20:00Z"),
    n(1, "a", "2026-12-22T15:00:00Z"),
    n(2, "a", "2026-12-23T08:00:00Z"),
    n(4, "b", "2026-12-23T08:22:00Z"),
    n(5, "b", "2026-12-23T08:40:00Z"),
  ]));
  assert.deepEqual(tage.map(t => t.nachrichten.map(x => x.id)), [[1], [2, 3, 4, 5]]);
  assert.deepEqual(tage[1].nachrichten.map(x => x.folge), [false, false, true, false]);
});

test("zählt ungelesene ohne eigene und ausgeblendete", () => {
  const l = [n(1, "ich", "2026-12-23T08:00:00Z"), n(2, "b", "2026-12-23T08:01:00Z"), n(3, "b", "2026-12-23T08:02:00Z", { geloescht_am: "x" })];
  assert.equal(ungelesen(l, 7, "ich"), 1);
});

test("benennt Tage", () => {
  const h = new Date("2026-12-23T12:00:00");
  assert.equal(tagText("2026-12-23", h), "Heute");
  assert.equal(tagText("2026-12-22", h), "Gestern");
  assert.match(tagText("2026-12-20", h), /20\. Dezember/);
});
