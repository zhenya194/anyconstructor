import { describe, expect, it } from "vitest";

import { TICKS_PER_QUARTER, scoreToMidi, variableLength } from "@/lib/music/midi";
import { emptyEvent, emptyScoreDocument, insertEvent } from "@/lib/music/score";
import type { NoteValue, ScoreDocument, ScoreEvent } from "@/lib/music/types";

// ---------------------------------------------------------------------------
// Minimal SMF reader used by the assertions below
// ---------------------------------------------------------------------------

type TrackEvent = {
  tick: number;
  delta: number;
  status: number;
  data: number[];
  metaType?: number;
};

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function readUint16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) >>> 0) +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function readVariableLength(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let index = offset;
  for (let count = 0; count < 4; count++) {
    const byte = bytes[index];
    if (byte === undefined) throw new Error("Unexpected end of variable-length value");
    index += 1;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return { value, next: index };
  }
  throw new Error("Variable-length value longer than four bytes");
}

/** Parses the single track after validating the chunk header and length. */
function parseTrack(bytes: Uint8Array): TrackEvent[] {
  expect(ascii(bytes, 14, 18)).toBe("MTrk");
  // 14-byte header, 4-byte "MTrk" tag, 4-byte chunk length.
  expect(readUint32(bytes, 18)).toBe(bytes.length - 22);

  const events: TrackEvent[] = [];
  let index = 22;
  let tick = 0;

  while (index < bytes.length) {
    const delta = readVariableLength(bytes, index);
    index = delta.next;
    tick += delta.value;

    const status = bytes[index];
    if (status === undefined) throw new Error("Unexpected end of track event");
    index += 1;

    if (status === 0xff) {
      const metaType = bytes[index];
      if (metaType === undefined) throw new Error("Unexpected end of meta event");
      index += 1;
      const length = readVariableLength(bytes, index);
      index = length.next;
      const data = Array.from(bytes.subarray(index, index + length.value));
      index += length.value;
      events.push({ tick, delta: delta.value, status, data, metaType });
    } else if ((status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0) {
      // Program change and channel pressure carry a single data byte.
      const data = Array.from(bytes.subarray(index, index + 1));
      index += 1;
      events.push({ tick, delta: delta.value, status, data });
    } else {
      const data = Array.from(bytes.subarray(index, index + 2));
      index += 2;
      events.push({ tick, delta: delta.value, status, data });
    }
  }

  return events;
}

function makeDocument(...events: ScoreEvent[]): ScoreDocument {
  let doc = emptyScoreDocument(1);
  for (const event of events) doc = insertEvent(doc, 0, event);
  return doc;
}

function noteEvent(value: NoteValue, pitches: string[]): ScoreEvent {
  return { ...emptyEvent(value), notes: pitches.map((pitch) => ({ pitch })) };
}

function restEvent(value: NoteValue): ScoreEvent {
  return emptyEvent(value);
}

function tempoOf(events: TrackEvent[]): number | undefined {
  const tempo = events.find((event) => event.metaType === 0x51);
  if (!tempo) return undefined;
  return ((tempo.data[0] ?? 0) << 16) | ((tempo.data[1] ?? 0) << 8) | (tempo.data[2] ?? 0);
}

// ---------------------------------------------------------------------------

describe("variableLength", () => {
  it("encodes seven bits per byte with a continuation bit", () => {
    expect(variableLength(0)).toEqual([0x00]);
    expect(variableLength(127)).toEqual([0x7f]);
    expect(variableLength(128)).toEqual([0x81, 0x00]);
    expect(variableLength(480)).toEqual([0x83, 0x60]);
    expect(variableLength(0x0fffffff)).toEqual([0xff, 0xff, 0xff, 0x7f]);
  });

  it("clamps negative and oversized values", () => {
    expect(variableLength(-5)).toEqual([0x00]);
    expect(variableLength(0x1fffffff)).toEqual([0xff, 0xff, 0xff, 0x7f]);
  });
});

describe("scoreToMidi", () => {
  it("writes a format 0 header with one track at 480 ppq", () => {
    const bytes = scoreToMidi(emptyScoreDocument(1), "piano");

    expect(ascii(bytes, 0, 4)).toBe("MThd");
    expect(readUint32(bytes, 4)).toBe(6);
    expect(readUint16(bytes, 8)).toBe(0); // format 0
    expect(readUint16(bytes, 10)).toBe(1); // one track
    expect(readUint16(bytes, 12)).toBe(TICKS_PER_QUARTER);
  });

  it("declares a track chunk length that covers its bytes", () => {
    const bytes = scoreToMidi(makeDocument(noteEvent("quarter", ["C4"])), "piano");

    expect(ascii(bytes, 14, 18)).toBe("MTrk");
    expect(readUint32(bytes, 18)).toBe(bytes.length - 22);
  });

  it("writes tempo meta events as microseconds per quarter note", () => {
    expect(tempoOf(parseTrack(scoreToMidi(emptyScoreDocument(1), "piano")))).toBe(600_000);

    const slow = { ...emptyScoreDocument(1), tempo: 40 };
    expect(tempoOf(parseTrack(scoreToMidi(slow, "piano")))).toBe(1_500_000);

    // 60_000_000 / 90 is not integral; it must be rounded, not truncated.
    const fast = { ...emptyScoreDocument(1), tempo: 90 };
    expect(tempoOf(parseTrack(scoreToMidi(fast, "piano")))).toBe(666_667);
  });

  it("writes the track name, signatures and guitar program", () => {
    const doc = {
      ...emptyScoreDocument(1),
      time: { beats: 6, unit: 8 },
      key: "Eb" as const,
    };
    const events = parseTrack(scoreToMidi(doc, "guitar"));

    const name = events.find((event) => event.metaType === 0x03);
    expect(name?.data).toEqual(Array.from("BotForge score", (char) => char.charCodeAt(0)));

    const time = events.find((event) => event.metaType === 0x58);
    expect(time?.data).toEqual([6, 3, 24, 8]);

    // Eb major has three flats, stored as the signed byte -3.
    const key = events.find((event) => event.metaType === 0x59);
    expect(key?.data).toEqual([253, 0]);

    const program = events.find((event) => event.status === 0xc0);
    expect(program?.data).toEqual([24]); // Nylon String Guitar
    expect(program?.tick).toBe(0);
  });

  it("writes a quarter note as one note-on and one note-off 480 ticks later", () => {
    const bytes = scoreToMidi(makeDocument(noteEvent("quarter", ["C4"])), "piano");
    const events = parseTrack(bytes);
    const noteOns = events.filter((event) => event.status === 0x90);
    const noteOffs = events.filter((event) => event.status === 0x80);

    expect(noteOns).toHaveLength(1);
    expect(noteOns[0]).toMatchObject({ tick: 0, delta: 0, data: [0x3c, 0x60] });

    expect(noteOffs).toHaveLength(1);
    expect(noteOffs[0]).toMatchObject({ tick: 480, delta: 480, data: [0x3c, 0x40] });

    // The program change must precede the first note on the same channel.
    const programIndex = events.findIndex((event) => event.status === 0xc0);
    const firstNoteIndex = events.findIndex((event) => event.status === 0x90);
    expect(programIndex).toBeGreaterThanOrEqual(0);
    expect(programIndex).toBeLessThan(firstNoteIndex);
  });

  it("writes chord notes at the same tick with zero deltas", () => {
    const bytes = scoreToMidi(makeDocument(noteEvent("half", ["G4", "C4", "E4"])), "piano");
    const events = parseTrack(bytes);
    const noteOns = events.filter((event) => event.status === 0x90);
    const noteOffs = events.filter((event) => event.status === 0x80);

    expect(noteOns.map((event) => event.tick)).toEqual([0, 0, 0]);
    expect(noteOns.map((event) => event.delta)).toEqual([0, 0, 0]);
    expect(noteOns.map((event) => event.data[0])).toEqual([60, 64, 67]); // sorted
    expect(noteOns.every((event) => event.data[1] === 96)).toBe(true);

    expect(noteOffs.map((event) => event.tick)).toEqual([960, 960, 960]);
    expect(noteOffs.map((event) => event.delta)).toEqual([960, 0, 0]);
  });

  it("skips rests and invalid or out-of-range pitches", () => {
    const doc = makeDocument(
      restEvent("quarter"),
      noteEvent("quarter", ["H4", "C4", "C4"]),
      noteEvent("quarter", ["B#9"]),
    );
    const events = parseTrack(scoreToMidi(doc, "piano"));
    const noteOns = events.filter((event) => event.status === 0x90);
    const noteOffs = events.filter((event) => event.status === 0x80);

    // The rest offsets the note by one beat; duplicates collapse to one pitch.
    expect(noteOns).toHaveLength(1);
    expect(noteOns[0]).toMatchObject({ tick: 480, delta: 480, data: [0x3c, 0x60] });
    expect(noteOffs).toHaveLength(1);
    expect(noteOffs[0]).toMatchObject({ tick: 960, delta: 480 });

    const restsOnly = parseTrack(scoreToMidi(makeDocument(restEvent("whole")), "guitar"));
    expect(restsOnly.some((event) => event.status === 0x90 || event.status === 0x80)).toBe(false);
  });

  it("releases repeated pitches before retriggering them", () => {
    const doc = makeDocument(noteEvent("quarter", ["C4"]), noteEvent("quarter", ["C4"]));
    const events = parseTrack(scoreToMidi(doc, "piano"));
    const atBarline = events.filter(
      (event) => event.tick === 480 && (event.status === 0x80 || event.status === 0x90),
    );

    expect(atBarline.map((event) => event.status)).toEqual([0x80, 0x90]);
    expect(atBarline.map((event) => event.delta)).toEqual([480, 0]);
  });

  it("ends the track with an end-of-track meta event", () => {
    const doc = makeDocument(noteEvent("whole", ["C4"]));
    const events = parseTrack(scoreToMidi(doc, "piano"));
    const last = events.at(-1);

    expect(last?.status).toBe(0xff);
    expect(last?.metaType).toBe(0x2f);
    expect(last?.data).toEqual([]);
    expect(last?.tick).toBe(4 * TICKS_PER_QUARTER);
  });
});
