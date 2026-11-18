import {
  durationBeats,
  isInstrument,
  parsePitch,
  pitchToMidi,
  pitchToTab,
  tabToPitch,
  measureCapacity,
} from "./theory";
import {
  KEY_NAMES,
  NOTE_VALUES,
  TIME_SIGNATURES,
  type Instrument,
  type KeyName,
  type NoteValue,
  type Score,
  type ScoreDocument,
  type ScoreEvent,
  type ScoreMeasure,
  type TimeSignature,
} from "./types";

export const MAX_MEASURES = 64;
export const MAX_EVENTS_PER_MEASURE = 32;
export const MAX_NOTES_PER_EVENT = 12;
export const MAX_SCORE_NAME_LENGTH = 80;
export const MIN_TEMPO = 20;
export const MAX_TEMPO = 300;
export const DEFAULT_TEMPO = 100;

/** UUID-ish id that works in the browser, in Node and in tests. */
export function newId(): string {
  const cryptoApi = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyMeasure(): ScoreMeasure {
  return { id: newId(), events: [] };
}

export function emptyScoreDocument(measures = 2): ScoreDocument {
  return {
    tempo: DEFAULT_TEMPO,
    time: { beats: 4, unit: 4 },
    key: "C",
    measures: Array.from({ length: Math.max(1, measures) }, () => emptyMeasure()),
  };
}

export function emptyEvent(value: NoteValue = "quarter"): ScoreEvent {
  return { id: newId(), notes: [], value, dotted: false };
}

// ---------------------------------------------------------------------------
// Normalization (also the server-side input sanitizer)
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function readId(value: unknown): string {
  return typeof value === "string" && value.trim() !== "" ? value : newId();
}

function readTime(value: unknown): TimeSignature {
  const record = asRecord(value);
  const beats = record?.["beats"];
  const unit = record?.["unit"];
  const match = TIME_SIGNATURES.find((t) => t.beats === beats && t.unit === unit);
  return match ?? { beats: 4, unit: 4 };
}

function readKey(value: unknown): KeyName {
  return KEY_NAMES.includes(value as KeyName) ? (value as KeyName) : "C";
}

function readValue(value: unknown): NoteValue {
  return NOTE_VALUES.includes(value as NoteValue) ? (value as NoteValue) : "quarter";
}

function readNotes(value: unknown): ScoreEvent["notes"] {
  if (!Array.isArray(value)) return [];
  const notes: ScoreEvent["notes"] = [];
  for (const raw of value.slice(0, MAX_NOTES_PER_EVENT)) {
    const record = asRecord(raw);
    if (!record) continue;
    const rawTab = asRecord(record["tab"]);
    const tab = rawTab
      ? (() => {
          const string = clampNumber(rawTab["string"], 1, 6, 1);
          const fret = clampNumber(rawTab["fret"], 0, 19, 0);
          return { string, fret };
        })()
      : undefined;
    let pitch = typeof record["pitch"] === "string" ? record["pitch"].trim() : "";
    if (!parsePitch(pitch)) {
      // A valid tab position still identifies the pitch.
      pitch = tab ? (tabToPitch(tab.string, tab.fret) ?? "") : "";
    }
    if (!parsePitch(pitch)) continue;
    notes.push(tab && tabToPitch(tab.string, tab.fret) === pitch ? { pitch, tab } : { pitch });
  }
  return dedupePitches(notes);
}

function dedupePitches(notes: ScoreEvent["notes"]): ScoreEvent["notes"] {
  const seen = new Set<string>();
  return notes.filter((note) => {
    if (seen.has(note.pitch)) return false;
    seen.add(note.pitch);
    return true;
  });
}

function readMeasures(value: unknown): ScoreMeasure[] {
  if (!Array.isArray(value)) return [emptyMeasure()];
  const measures = value.slice(0, MAX_MEASURES).flatMap((raw) => {
    const record = asRecord(raw);
    if (!record) return [];
    const events: ScoreEvent[] = [];
    const ids = new Set<string>();
    if (Array.isArray(record["events"])) {
      for (const rawEvent of record["events"].slice(0, MAX_EVENTS_PER_MEASURE)) {
        const eventRecord = asRecord(rawEvent);
        if (!eventRecord) continue;
        let id = readId(eventRecord["id"]);
        while (ids.has(id)) id = newId();
        ids.add(id);
        events.push({
          id,
          notes: readNotes(eventRecord["notes"]),
          value: readValue(eventRecord["value"]),
          dotted: eventRecord["dotted"] === true,
        });
      }
    }
    return [{ id: readId(record["id"]), events }];
  });
  return measures.length > 0 ? measures : [emptyMeasure()];
}

/** Coerces arbitrary JSON into a valid score document (never throws). */
export function normalizeScoreDocument(input: unknown): ScoreDocument {
  const record = asRecord(input);
  if (!record) return emptyScoreDocument();
  return {
    tempo: clampNumber(record["tempo"], MIN_TEMPO, MAX_TEMPO, DEFAULT_TEMPO),
    time: readTime(record["time"]),
    key: readKey(record["key"]),
    measures: readMeasures(record["measures"]),
  };
}

// ---------------------------------------------------------------------------
// Immutable document edits
// ---------------------------------------------------------------------------

export function addMeasure(doc: ScoreDocument): ScoreDocument {
  if (doc.measures.length >= MAX_MEASURES) return doc;
  return { ...doc, measures: [...doc.measures, emptyMeasure()] };
}

export function removeLastMeasure(doc: ScoreDocument): ScoreDocument {
  if (doc.measures.length <= 1) return doc;
  return { ...doc, measures: doc.measures.slice(0, -1) };
}

function mapMeasure(
  doc: ScoreDocument,
  measureIndex: number,
  update: (measure: ScoreMeasure) => ScoreMeasure,
): ScoreDocument {
  if (measureIndex < 0 || measureIndex >= doc.measures.length) return doc;
  return {
    ...doc,
    measures: doc.measures.map((measure, index) =>
      index === measureIndex ? update(measure) : measure,
    ),
  };
}

/**
 * Inserts an event into a measure. `atBeat` is the click position inside the
 * measure; the event goes before the first slot whose middle lies to the right
 * of that position. Without `atBeat` the event is appended.
 */
export function insertEvent(
  doc: ScoreDocument,
  measureIndex: number,
  event: ScoreEvent,
  atBeat?: number,
): ScoreDocument {
  return mapMeasure(doc, measureIndex, (measure) => {
    if (measure.events.length >= MAX_EVENTS_PER_MEASURE) return measure;
    let index = measure.events.length;
    if (atBeat !== undefined && Number.isFinite(atBeat)) {
      let cursor = 0;
      for (let i = 0; i < measure.events.length; i++) {
        const current = measure.events[i];
        if (!current) continue;
        const length = durationBeats(current.value, current.dotted);
        if (atBeat < cursor + length / 2) {
          index = i;
          break;
        }
        cursor += length;
      }
    }
    const events = [...measure.events];
    events.splice(index, 0, event);
    return { ...measure, events };
  });
}

/** Finds an event anywhere in the document. */
export function findEvent(
  doc: ScoreDocument,
  eventId: string,
): { measureIndex: number; event: ScoreEvent } | null {
  for (let m = 0; m < doc.measures.length; m++) {
    const measure = doc.measures[m];
    if (!measure) continue;
    const event = measure.events.find((candidate) => candidate.id === eventId);
    if (event) return { measureIndex: m, event };
  }
  return null;
}

export function patchEvent(
  doc: ScoreDocument,
  eventId: string,
  patch: Partial<Omit<ScoreEvent, "id">>,
): ScoreDocument {
  return {
    ...doc,
    measures: doc.measures.map((measure) => {
      if (!measure.events.some((event) => event.id === eventId)) return measure;
      return {
        ...measure,
        events: measure.events.map((event) =>
          event.id === eventId ? { ...event, ...patch, id: event.id } : event,
        ),
      };
    }),
  };
}

export function removeEvent(doc: ScoreDocument, eventId: string): ScoreDocument {
  return {
    ...doc,
    measures: doc.measures.map((measure) =>
      measure.events.some((event) => event.id === eventId)
        ? { ...measure, events: measure.events.filter((event) => event.id !== eventId) }
        : measure,
    ),
  };
}

/** Adds a pitch to an existing event, turning a rest or single note into a chord. */
export function addPitchToEvent(
  doc: ScoreDocument,
  eventId: string,
  pitch: string,
  tab?: { string: number; fret: number },
): ScoreDocument {
  const found = findEvent(doc, eventId);
  if (!found) return doc;
  if (found.event.notes.length >= MAX_NOTES_PER_EVENT) return doc;
  if (found.event.notes.some((note) => note.pitch === pitch)) return doc;
  const note = tab ? { pitch, tab } : { pitch };
  return patchEvent(doc, eventId, { notes: [...found.event.notes, note] });
}

/** Removes one pitch from an event; removing the last one leaves a rest. */
export function removePitchFromEvent(
  doc: ScoreDocument,
  eventId: string,
  pitch: string,
): ScoreDocument {
  const found = findEvent(doc, eventId);
  if (!found) return doc;
  return patchEvent(doc, eventId, {
    notes: found.event.notes.filter((note) => note.pitch !== pitch),
  });
}

/** Notes of an event, with tab positions filled in for guitar notes. */
export function notesWithTab(
  event: ScoreEvent,
  instrument: Instrument,
): { pitch: string; string: number; fret: number }[] {
  if (instrument !== "guitar") {
    return event.notes.map((note) => {
      const tab = note.tab ?? pitchToTab(note.pitch) ?? { string: 1, fret: 0 };
      return { pitch: note.pitch, ...tab };
    });
  }
  return event.notes.map((note) => {
    const tab = note.tab ?? pitchToTab(note.pitch) ?? { string: 1, fret: 0 };
    return { pitch: note.pitch, ...tab };
  });
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export type TimelineEvent = {
  event: ScoreEvent;
  measureIndex: number;
  /** Start inside the score, in quarter-note beats. */
  startBeat: number;
  /** Event length in quarter-note beats. */
  beats: number;
};

export function scoreTimeline(doc: ScoreDocument): TimelineEvent[] {
  const timeline: TimelineEvent[] = [];
  const capacity = measureCapacity(doc.time);
  doc.measures.forEach((measure, measureIndex) => {
    let cursor = measureIndex * capacity;
    for (const event of measure.events) {
      const beats = durationBeats(event.value, event.dotted);
      timeline.push({ event, measureIndex, startBeat: cursor, beats });
      cursor += beats;
    }
  });
  return timeline;
}

export function totalBeats(doc: ScoreDocument): number {
  return scoreTimeline(doc).reduce((max, item) => Math.max(max, item.startBeat + item.beats), 0);
}

export function scoreDurationSeconds(doc: ScoreDocument): number {
  return (totalBeats(doc) * 60) / doc.tempo;
}

export function isOverfull(doc: ScoreDocument, measureIndex: number): boolean {
  const measure = doc.measures[measureIndex];
  if (!measure) return false;
  const used = measure.events.reduce(
    (sum, event) => sum + durationBeats(event.value, event.dotted),
    0,
  );
  return used > measureCapacity(doc.time) + 1e-9;
}

export function measureDuration(doc: ScoreDocument, measureIndex: number): number {
  const measure = doc.measures[measureIndex];
  if (!measure) return 0;
  return measure.events.reduce((sum, event) => sum + durationBeats(event.value, event.dotted), 0);
}

export function validPitches(notes: ScoreEvent["notes"]): number[] {
  return notes
    .map((note) => pitchToMidi(note.pitch))
    .filter((midi): midi is number => midi !== null);
}

export type { Score, ScoreDocument, ScoreEvent, ScoreMeasure, TimeSignature };
export { isInstrument, measureCapacity };
