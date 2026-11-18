/** Instruments supported by the sheet-music constructor. */
export type Instrument = "piano" | "guitar";

/** Note lengths, measured in quarter-note beats once scaled by the dots. */
export type NoteValue = "whole" | "half" | "quarter" | "eighth" | "sixteenth";

export const NOTE_VALUES: readonly NoteValue[] = [
  "whole",
  "half",
  "quarter",
  "eighth",
  "sixteenth",
];

export type TimeSignature = {
  /** Beats per measure (the upper number). */
  beats: number;
  /** Note value that receives one beat (the lower number). */
  unit: number;
};

export const TIME_SIGNATURES: readonly TimeSignature[] = [
  { beats: 2, unit: 4 },
  { beats: 3, unit: 4 },
  { beats: 4, unit: 4 },
  { beats: 6, unit: 8 },
];

export type KeyName = "C" | "G" | "D" | "A" | "E" | "B" | "F" | "Bb" | "Eb" | "Ab" | "Db";

export const KEY_NAMES: readonly KeyName[] = [
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F",
  "Bb",
  "Eb",
  "Ab",
  "Db",
];

/** Accidentals the toolbar can apply to the next note (or the selected one). */
export type Accidental = "natural" | "sharp" | "flat";

/** A single pitched note inside an event (chords carry several notes). */
export type ScoreNote = {
  /** Scientific pitch name, e.g. "C4", "F#5", "Bb3". */
  pitch: string;
  /** Guitar string/fret, when the note was entered on the tab staff. */
  tab?: { string: number; fret: number };
};

/**
 * One rhythmic slot on a measure: a note, a chord (several `notes`) or a rest
 * (`notes` is empty). `dotted` extends the slot by half of its length.
 */
export type ScoreEvent = {
  id: string;
  notes: ScoreNote[];
  value: NoteValue;
  dotted: boolean;
};

export type ScoreMeasure = {
  id: string;
  events: ScoreEvent[];
};

/** Stored as JSON in the `scores.document` column. */
export type ScoreDocument = {
  tempo: number;
  time: TimeSignature;
  key: KeyName;
  measures: ScoreMeasure[];
};

/** Staff the note is drawn on. Piano uses treble + bass, guitar treble + tab. */
export type Clef = "treble" | "bass";

export type ScoreSummary = {
  id: string;
  name: string;
  instrument: Instrument;
  measureCount: number;
  created_at: string;
  updated_at: string;
};

export type Score = ScoreSummary & {
  user_id: string;
  document: ScoreDocument;
};
