import { describe, expect, it } from "vitest";

import {
  advanceCursor,
  clampCursor,
  cursorForEvent,
  eventAtCursor,
  eventIndexAtBeat,
  eventStartBeat,
  insertionIndexAtBeat,
  measureSpan,
  measureUsed,
  nearestEventIndex,
  nearestSlotBeat,
  retreatCursor,
  shiftCursorBeats,
  slotBoundaries,
  snapBeat,
  snapCursor,
} from "@/lib/music/cursor";
import { emptyEvent, emptyScoreDocument, insertEvent } from "@/lib/music/score";
import type { NoteValue, ScoreDocument } from "@/lib/music/types";

/** Builds a document whose first measure holds the given note values. */
function docWith(values: NoteValue[], measures = 2): ScoreDocument {
  let doc = emptyScoreDocument(measures);
  values.forEach((value) => {
    doc = insertEvent(doc, 0, emptyEvent(value));
  });
  return doc;
}

describe("score cursor", () => {
  it("computes event starts and measure spans", () => {
    const doc = docWith(["half", "quarter", "eighth"]);
    const measure = doc.measures[0];
    expect(measureUsed(measure)).toBe(2 + 1 + 0.5);
    expect(eventStartBeat(measure, 0)).toBe(0);
    expect(eventStartBeat(measure, 1)).toBe(2);
    expect(eventStartBeat(measure, 2)).toBe(3);
    expect(eventStartBeat(measure, 99)).toBe(3.5);
    // A partly filled 4/4 measure still spans four beats.
    expect(measureSpan(doc, 0)).toBe(4);
    // An empty second measure spans the full bar as well.
    expect(measureSpan(doc, 1)).toBe(4);
  });

  it("stretches the span of overfull measures", () => {
    const doc = docWith(["whole", "whole", "whole"]);
    expect(measureSpan(doc, 0)).toBe(12);
  });

  it("clamps the cursor to the document", () => {
    const doc = emptyScoreDocument(2);
    expect(clampCursor(doc, { measureIndex: -3, beat: -1 })).toEqual({
      measureIndex: 0,
      beat: 0,
    });
    expect(clampCursor(doc, { measureIndex: 9, beat: 99 })).toEqual({
      measureIndex: 1,
      beat: 4,
    });
    expect(clampCursor(doc, { measureIndex: 1, beat: 2.5 })).toEqual({
      measureIndex: 1,
      beat: 2.5,
    });
  });

  it("snaps beats to a grid", () => {
    expect(snapBeat(0.62, 0.25)).toBe(0.5);
    expect(snapBeat(0.9, 1)).toBe(1);
    expect(snapBeat(3.1, 0.5)).toBe(3);
    expect(snapBeat(Number.NaN, 0.25)).toBe(0);
    expect(snapBeat(1, 0)).toBe(0);

    const doc = emptyScoreDocument(1);
    expect(snapCursor(doc, { measureIndex: 0, beat: 3.9 }, 0.25)).toEqual({
      measureIndex: 0,
      beat: 4,
    });
  });

  it("finds insertion indexes by beat", () => {
    const measure = docWith(["half", "quarter"]).measures[0];
    expect(insertionIndexAtBeat(measure, 0)).toBe(0);
    expect(insertionIndexAtBeat(measure, 0.9)).toBe(0);
    expect(insertionIndexAtBeat(measure, 1.1)).toBe(1);
    expect(insertionIndexAtBeat(measure, 3)).toBe(2);
    expect(insertionIndexAtBeat(undefined, 2)).toBe(0);
  });

  it("finds events at and near a beat", () => {
    const doc = docWith(["half", "quarter", "eighth"]);
    const measure = doc.measures[0];
    expect(eventIndexAtBeat(measure, 0)).toBe(0);
    expect(eventIndexAtBeat(measure, 2)).toBe(1);
    expect(eventIndexAtBeat(measure, 1.999999)).toBe(1);
    expect(eventIndexAtBeat(measure, 1.5)).toBeNull();

    expect(nearestEventIndex(measure, 0.4)).toBe(0);
    // 1.9 still lies inside the half note that starts at 0.
    expect(nearestEventIndex(measure, 1.9)).toBe(0);
    expect(nearestEventIndex(measure, 2.6)).toBe(1);
    expect(nearestEventIndex(measure, 3.45)).toBe(2);
    expect(nearestEventIndex(undefined, 1)).toBeNull();
  });

  it("lists slot boundaries and snaps to the nearest one", () => {
    const doc = docWith(["half", "quarter", "eighth"]);
    expect(slotBoundaries(doc.measures[0])).toEqual([0, 2, 3, 3.5]);
    expect(nearestSlotBeat(doc, 0, 1.2)).toBe(2);
    expect(nearestSlotBeat(doc, 0, 3.4)).toBe(3.5);
    expect(nearestSlotBeat(doc, 1, 2.5)).toBe(0);
  });

  it("advances and retreats through slot boundaries", () => {
    const doc = docWith(["half", "quarter", "eighth"]);
    let cursor = { measureIndex: 0, beat: 0 };
    cursor = advanceCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 2 });
    cursor = advanceCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 3 });
    cursor = advanceCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 3.5 });
    cursor = advanceCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 1, beat: 0 });

    cursor = retreatCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 3.5 });
    cursor = retreatCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 3 });
    cursor = retreatCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 2 });
    cursor = retreatCursor(doc, cursor);
    expect(cursor).toEqual({ measureIndex: 0, beat: 0 });
    // Nothing before the very first slot.
    expect(retreatCursor(doc, cursor)).toEqual({ measureIndex: 0, beat: 0 });
  });

  it("stays put at the end of the score", () => {
    const doc = docWith(["whole"], 1);
    const end = { measureIndex: 0, beat: 4 };
    expect(advanceCursor(doc, end)).toEqual(end);
    expect(advanceCursor(doc, { measureIndex: 0, beat: 2 })).toEqual({
      measureIndex: 0,
      beat: 4,
    });
  });

  it("shifts by arbitrary durations across measures", () => {
    const doc = docWith(["half"], 2);
    expect(shiftCursorBeats(doc, { measureIndex: 0, beat: 0 }, 2)).toEqual({
      measureIndex: 0,
      beat: 2,
    });
    expect(shiftCursorBeats(doc, { measureIndex: 0, beat: 3 }, 2)).toEqual({
      measureIndex: 1,
      beat: 1,
    });
    expect(shiftCursorBeats(doc, { measureIndex: 1, beat: 1 }, -2)).toEqual({
      measureIndex: 0,
      beat: 3,
    });
    expect(shiftCursorBeats(doc, { measureIndex: 0, beat: 0 }, -4)).toEqual({
      measureIndex: 0,
      beat: 0,
    });
    // Clamped at the end of the last measure.
    expect(shiftCursorBeats(doc, { measureIndex: 1, beat: 3 }, 10)).toEqual({
      measureIndex: 1,
      beat: 4,
    });
  });

  it("maps events to cursors and back", () => {
    const doc = docWith(["half", "quarter"]);
    const second = doc.measures[0]?.events[1];
    expect(second).toBeDefined();
    const cursor = cursorForEvent(doc, second!.id);
    expect(cursor).toEqual({ measureIndex: 0, beat: 2 });
    expect(eventAtCursor(doc, { measureIndex: 0, beat: 2 })?.event.id).toBe(second!.id);
    expect(eventAtCursor(doc, { measureIndex: 0, beat: 1 })).toBeNull();
    expect(cursorForEvent(doc, "missing")).toBeNull();
  });
});
