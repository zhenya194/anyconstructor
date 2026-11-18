import { durationBeats, measureCapacity } from "./theory";
import type { ScoreDocument, ScoreEvent, ScoreMeasure } from "./types";

/** Tolerance used when comparing beat positions (they are fractional). */
export const CURSOR_EPSILON = 1e-6;

/**
 * Insertion caret of the score editor. `beat` is a quarter-note offset from
 * the start of the measure, so a quarter note at the top of a 4/4 bar is
 * `{ measureIndex: 0, beat: 0 }` and the second beat is `beat: 1`.
 */
export type ScoreCursor = {
  measureIndex: number;
  beat: number;
};

/** Length of one event in quarter-note beats. */
export function eventDuration(event: ScoreEvent): number {
  return durationBeats(event.value, event.dotted);
}

/** Total length of the events written in a measure. */
export function measureUsed(measure: ScoreMeasure | undefined): number {
  if (!measure) return 0;
  return measure.events.reduce((sum, event) => sum + eventDuration(event), 0);
}

/** How many quarter-note beats one full measure of the document holds. */
export function scoreCapacity(doc: ScoreDocument): number {
  return measureCapacity(doc.time);
}

/**
 * Beat width of a measure as drawn by the editor: a full measure normally,
 * but overfull measures stretch so their notes still fit on the page.
 */
export function measureSpan(doc: ScoreDocument, measureIndex: number): number {
  return Math.max(scoreCapacity(doc), measureUsed(doc.measures[measureIndex]));
}

/** Start beat of the event at `eventIndex` inside its measure. */
export function eventStartBeat(measure: ScoreMeasure | undefined, eventIndex: number): number {
  if (!measure) return 0;
  let beat = 0;
  const last = Math.min(Math.max(0, eventIndex), measure.events.length);
  for (let i = 0; i < last; i++) {
    const event = measure.events[i];
    if (event) beat += eventDuration(event);
  }
  return beat;
}

/** Keeps the cursor inside the document and inside its measure. */
export function clampCursor(doc: ScoreDocument, cursor: ScoreCursor): ScoreCursor {
  const lastMeasure = Math.max(0, doc.measures.length - 1);
  const measureIndex = Math.min(
    lastMeasure,
    Math.max(0, Math.round(Number.isFinite(cursor.measureIndex) ? cursor.measureIndex : 0)),
  );
  const rawBeat = Number.isFinite(cursor.beat) ? cursor.beat : 0;
  const beat = Math.min(measureSpan(doc, measureIndex), Math.max(0, rawBeat));
  return { measureIndex, beat };
}

/** Rounds a beat position to the nearest grid step (used for clicks). */
export function snapBeat(beat: number, grid: number): number {
  if (!Number.isFinite(beat) || !Number.isFinite(grid) || grid <= 0) return 0;
  return Math.round(beat / grid) * grid;
}

/** Snaps the cursor's beat to a grid, then clamps it to the document. */
export function snapCursor(doc: ScoreDocument, cursor: ScoreCursor, grid: number): ScoreCursor {
  return clampCursor(doc, { ...cursor, beat: snapBeat(cursor.beat, grid) });
}

/**
 * Index at which a new event should be inserted for a click at `beat`:
 * the first slot whose middle lies to the right of the position.
 */
export function insertionIndexAtBeat(measure: ScoreMeasure | undefined, beat: number): number {
  if (!measure) return 0;
  let start = 0;
  for (let i = 0; i < measure.events.length; i++) {
    const event = measure.events[i];
    if (!event) continue;
    const length = eventDuration(event);
    if (beat < start + length / 2) return i;
    start += length;
  }
  return measure.events.length;
}

/** Index of an event that starts exactly at `beat`, or null. */
export function eventIndexAtBeat(
  measure: ScoreMeasure | undefined,
  beat: number,
  epsilon = CURSOR_EPSILON,
): number | null {
  if (!measure) return null;
  let start = 0;
  for (let i = 0; i < measure.events.length; i++) {
    const event = measure.events[i];
    if (!event) continue;
    if (Math.abs(start - beat) <= epsilon) return i;
    start += eventDuration(event);
  }
  return null;
}

/**
 * Index of the event closest to `beat`: an event that covers the position
 * wins, otherwise the event with the nearest edge.
 */
export function nearestEventIndex(measure: ScoreMeasure | undefined, beat: number): number | null {
  if (!measure || measure.events.length === 0) return null;
  let start = 0;
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < measure.events.length; i++) {
    const event = measure.events[i];
    if (!event) continue;
    const end = start + eventDuration(event);
    const distance = beat < start ? start - beat : beat > end ? beat - end : 0;
    if (distance < bestDistance - CURSOR_EPSILON) {
      best = i;
      bestDistance = distance;
    }
    start = end;
  }
  return best;
}

/** Every slot boundary of a measure: its start, the event starts and its end. */
export function slotBoundaries(measure: ScoreMeasure | undefined): number[] {
  const boundaries = [0];
  if (!measure) return boundaries;
  let beat = 0;
  for (const event of measure.events) {
    beat += eventDuration(event);
    boundaries.push(beat);
  }
  return boundaries;
}

/** Beat of the slot boundary nearest to `beat` (a click on the ruler). */
export function nearestSlotBeat(doc: ScoreDocument, measureIndex: number, beat: number): number {
  const boundaries = slotBoundaries(doc.measures[measureIndex]);
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const boundary of boundaries) {
    const distance = Math.abs(boundary - beat);
    if (distance < bestDistance - CURSOR_EPSILON) {
      best = boundary;
      bestDistance = distance;
    }
  }
  return best;
}

export type CursorEvent = {
  measureIndex: number;
  eventIndex: number;
  event: ScoreEvent;
  startBeat: number;
};

/** Event that starts at the cursor position, or null when the slot is empty. */
export function eventAtCursor(doc: ScoreDocument, cursor: ScoreCursor): CursorEvent | null {
  const safe = clampCursor(doc, cursor);
  const measure = doc.measures[safe.measureIndex];
  const eventIndex = eventIndexAtBeat(measure, safe.beat);
  if (eventIndex === null || !measure) return null;
  const event = measure.events[eventIndex];
  if (!event) return null;
  return {
    measureIndex: safe.measureIndex,
    eventIndex,
    event,
    startBeat: eventStartBeat(measure, eventIndex),
  };
}

/** Cursor pointing at the start of the given event. */
export function cursorForEvent(doc: ScoreDocument, eventId: string): ScoreCursor | null {
  for (let m = 0; m < doc.measures.length; m++) {
    const measure = doc.measures[m];
    if (!measure) continue;
    const eventIndex = measure.events.findIndex((event) => event.id === eventId);
    if (eventIndex === -1) continue;
    return { measureIndex: m, beat: eventStartBeat(measure, eventIndex) };
  }
  return null;
}

/** Moves the cursor forward to the next slot boundary. */
export function advanceCursor(doc: ScoreDocument, cursor: ScoreCursor): ScoreCursor {
  const safe = clampCursor(doc, cursor);
  const next = slotBoundaries(doc.measures[safe.measureIndex]).find(
    (boundary) => boundary > safe.beat + CURSOR_EPSILON,
  );
  if (next !== undefined) return clampCursor(doc, { ...safe, beat: next });
  if (safe.measureIndex < doc.measures.length - 1) {
    return clampCursor(doc, { measureIndex: safe.measureIndex + 1, beat: 0 });
  }
  return safe;
}

/** Moves the cursor back to the previous slot boundary. */
export function retreatCursor(doc: ScoreDocument, cursor: ScoreCursor): ScoreCursor {
  const safe = clampCursor(doc, cursor);
  const boundaries = slotBoundaries(doc.measures[safe.measureIndex]);
  for (let i = boundaries.length - 1; i >= 0; i--) {
    const boundary = boundaries[i];
    if (boundary !== undefined && boundary < safe.beat - CURSOR_EPSILON) {
      return clampCursor(doc, { ...safe, beat: boundary });
    }
  }
  if (safe.measureIndex > 0) {
    const previous = safe.measureIndex - 1;
    const boundariesOfPrevious = slotBoundaries(doc.measures[previous]);
    const last = boundariesOfPrevious[boundariesOfPrevious.length - 1] ?? 0;
    return clampCursor(doc, { measureIndex: previous, beat: last });
  }
  return safe;
}

/**
 * Moves the cursor by a number of quarter-note beats, rolling over into the
 * next (or previous) measure as needed.
 */
export function shiftCursorBeats(
  doc: ScoreDocument,
  cursor: ScoreCursor,
  beats: number,
): ScoreCursor {
  const safe = clampCursor(doc, cursor);
  let measureIndex = safe.measureIndex;
  let beat = safe.beat + (Number.isFinite(beats) ? beats : 0);

  while (beat > measureSpan(doc, measureIndex) + CURSOR_EPSILON) {
    if (measureIndex >= doc.measures.length - 1) break;
    beat -= measureSpan(doc, measureIndex);
    measureIndex += 1;
  }
  while (beat < -CURSOR_EPSILON) {
    if (measureIndex <= 0) break;
    measureIndex -= 1;
    beat += measureSpan(doc, measureIndex);
  }
  if (beat < 0) beat = 0;
  return clampCursor(doc, { measureIndex, beat });
}

/** Stable key for React lists and memo dependencies. */
export function cursorKey(cursor: ScoreCursor): string {
  return `${cursor.measureIndex}:${cursor.beat}`;
}
