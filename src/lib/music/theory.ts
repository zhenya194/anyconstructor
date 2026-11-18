import type { Accidental, Clef, Instrument, KeyName, NoteValue, TimeSignature } from "./types";

// ---------------------------------------------------------------------------
// Pitches
// ---------------------------------------------------------------------------

export const NOTE_STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
export type NoteStep = (typeof NOTE_STEPS)[number];

const STEP_SEMITONES: Record<NoteStep, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export type ParsedPitch = {
  step: NoteStep;
  /** Chromatic alteration: -2 (double flat) … +2 (double sharp). */
  alter: number;
  octave: number;
};

const PITCH_RE = /^([A-G])(#{1,2}|b{1,2})?(-?\d{1,2})$/;

/** Parses scientific pitch notation ("C4", "F#5", "Bb3"); null when invalid. */
export function parsePitch(value: string): ParsedPitch | null {
  const match = PITCH_RE.exec(value.trim());
  if (!match) return null;
  const step = match[1] as NoteStep;
  const accidental = match[2] ?? "";
  const octave = Number(match[3]);
  if (!Number.isInteger(octave) || octave < -1 || octave > 9) return null;
  let alter = 0;
  for (const symbol of accidental) alter += symbol === "#" ? 1 : -1;
  return { step, alter, octave };
}

export function formatPitch(pitch: ParsedPitch): string {
  const accidental = pitch.alter > 0 ? "#".repeat(pitch.alter) : "b".repeat(-pitch.alter);
  return `${pitch.step}${accidental}${pitch.octave}`;
}

export function pitchToMidi(value: string | ParsedPitch): number | null {
  const pitch = typeof value === "string" ? parsePitch(value) : value;
  if (!pitch) return null;
  return (pitch.octave + 1) * 12 + STEP_SEMITONES[pitch.step] + pitch.alter;
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Diatonic position of a pitch: C0 = 0, D0 = 1, … B0 = 6, C1 = 7. */
export function diatonicIndex(value: string | ParsedPitch): number | null {
  const pitch = typeof value === "string" ? parsePitch(value) : value;
  if (!pitch) return null;
  return pitch.octave * 7 + NOTE_STEPS.indexOf(pitch.step);
}

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Chooses a readable spelling for a MIDI note (sharps by default). */
export function midiToPitch(midi: number, prefer: "sharp" | "flat" = "sharp"): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const pitchClass = ((rounded % 12) + 12) % 12;
  return `${prefer === "flat" ? FLAT_NAMES[pitchClass] : SHARP_NAMES[pitchClass]}${octave}`;
}

export function transposePitch(value: string, diatonicSteps: number): string | null {
  const index = diatonicIndex(value);
  if (index === null) return null;
  return pitchFromDiatonic(index + diatonicSteps);
}

/** Builds a natural pitch from a diatonic index (C0 = 0). */
export function pitchFromDiatonic(index: number): string {
  const octave = Math.floor(index / 7);
  const step = NOTE_STEPS[((index % 7) + 7) % 7];
  return `${step}${octave}`;
}

/** Applies a toolbar accidental to a natural (or already altered) pitch name. */
export function withAccidental(pitch: string, accidental: Accidental): string {
  const parsed = parsePitch(pitch);
  if (!parsed) return pitch;
  const alter = accidental === "sharp" ? 1 : accidental === "flat" ? -1 : 0;
  return formatPitch({ ...parsed, alter });
}

/** Sharp/flat sign of a pitch as used by the key-signature display. */
export function accidentalSymbol(alter: number): string {
  return alter > 0
    ? "♯".repeat(Math.min(2, alter))
    : alter < 0
      ? "♭".repeat(Math.min(2, -alter))
      : "♮";
}

// ---------------------------------------------------------------------------
// Clefs and staff positions
// ---------------------------------------------------------------------------

const CLEF_REFERENCE: Record<Clef, { pitch: string; diatonic: number }> = {
  // Bottom line of the staff.
  treble: { pitch: "E4", diatonic: 4 * 7 + 2 },
  bass: { pitch: "G2", diatonic: 2 * 7 + 4 },
};

/** Staff step of a pitch: 0 = bottom line, 1 = first space, 8 = top line. */
export function staffStep(value: string, clef: Clef): number | null {
  const index = diatonicIndex(value);
  if (index === null) return null;
  return index - CLEF_REFERENCE[clef].diatonic;
}

/** Inverse of `staffStep`: returns a natural pitch for a vertical staff step. */
export function pitchForStaffStep(step: number, clef: Clef): string {
  return pitchFromDiatonic(CLEF_REFERENCE[clef].diatonic + Math.round(step));
}

/** Which staff a piano pitch belongs to. C4 and above use the treble staff. */
export function clefForPitch(pitch: string): Clef {
  const midi = pitchToMidi(pitch);
  return midi !== null && midi < 60 ? "bass" : "treble";
}

// ---------------------------------------------------------------------------
// Key signatures
// ---------------------------------------------------------------------------

const SHARP_ORDER: NoteStep[] = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER: NoteStep[] = ["B", "E", "A", "D", "G", "C", "F"];

const KEY_ACCIDENTALS: Record<KeyName, number> = {
  // Positive = sharps, negative = flats.
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
};

export function keyAlter(key: KeyName, step: NoteStep): number {
  const count = KEY_ACCIDENTALS[key];
  if (count > 0 && SHARP_ORDER.slice(0, count).includes(step)) return 1;
  if (count < 0 && FLAT_ORDER.slice(0, -count).includes(step)) return -1;
  return 0;
}

export function keyAccidentalCount(key: KeyName): number {
  return KEY_ACCIDENTALS[key];
}

/** Pitch spellings used to draw the key signature on a staff. */
export function keySignaturePitches(key: KeyName, clef: Clef): string[] {
  const count = KEY_ACCIDENTALS[key];
  const sharpOctaves: Record<Clef, number[]> = {
    // Per accidental: F C G D A E B
    treble: [5, 5, 5, 5, 4, 5, 4],
    bass: [3, 3, 3, 3, 2, 3, 2],
  };
  const flatOctaves: Record<Clef, number[]> = {
    // Per accidental: B E A D G C F
    treble: [4, 5, 4, 5, 4, 5, 4],
    bass: [2, 3, 2, 3, 2, 3, 2],
  };
  if (count > 0) {
    return SHARP_ORDER.slice(0, count).map((step, i) => `${step}${sharpOctaves[clef][i] ?? 4}`);
  }
  if (count < 0) {
    return FLAT_ORDER.slice(0, -count).map((step, i) => `${step}${flatOctaves[clef][i] ?? 4}`);
  }
  return [];
}

/**
 * Accidental that must be drawn in front of a note: null when the key
 * signature already implies the written pitch.
 */
export function neededAccidental(
  pitch: string,
  key: KeyName,
  previousEffectiveAlter: number | null = null,
): "sharp" | "flat" | "natural" | null {
  const parsed = parsePitch(pitch);
  if (!parsed) return null;
  const effective = previousEffectiveAlter ?? keyAlter(key, parsed.step);
  if (parsed.alter === effective) return null;
  if (parsed.alter > 0) return "sharp";
  if (parsed.alter < 0) return "flat";
  return "natural";
}

// ---------------------------------------------------------------------------
// Rhythm
// ---------------------------------------------------------------------------

const BASE_BEATS: Record<NoteValue, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  sixteenth: 0.25,
};

/** Length of one event in quarter-note beats (a dot adds half). */
export function durationBeats(value: NoteValue, dotted: boolean): number {
  return BASE_BEATS[value] * (dotted ? 1.5 : 1);
}

/** How many quarter-note beats fit in one measure of the given signature. */
export function measureCapacity(time: TimeSignature): number {
  return (time.beats * 4) / time.unit;
}

// ---------------------------------------------------------------------------
// Guitar tablature
// ---------------------------------------------------------------------------

/** Standard tuning, string 1 (high E) first. */
export const GUITAR_TUNING: readonly { string: number; pitch: string }[] = [
  { string: 1, pitch: "E4" },
  { string: 2, pitch: "B3" },
  { string: 3, pitch: "G3" },
  { string: 4, pitch: "D3" },
  { string: 5, pitch: "A2" },
  { string: 6, pitch: "E2" },
];

export const MAX_FRET = 19;

/** Pitch produced by pressing `fret` on `string` (1 = high E). */
export function tabToPitch(string: number, fret: number): string | null {
  if (!Number.isInteger(string) || string < 1 || string > 6) return null;
  if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) return null;
  const open = GUITAR_TUNING[string - 1];
  if (!open) return null;
  const midi = pitchToMidi(open.pitch);
  if (midi === null) return null;
  return midiToPitch(midi + fret);
}

/** Finds the most comfortable string/fret for a pitch, or null when unplayable. */
export function pitchToTab(pitch: string): { string: number; fret: number } | null {
  const midi = pitchToMidi(pitch);
  if (midi === null) return null;
  let best: { string: number; fret: number } | null = null;
  for (const { string, pitch: open } of GUITAR_TUNING) {
    const openMidi = pitchToMidi(open);
    if (openMidi === null) continue;
    const fret = midi - openMidi;
    if (fret < 0 || fret > MAX_FRET) continue;
    if (!best || fret < best.fret || (fret === best.fret && string > best.string)) {
      best = { string, fret };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Instrument helpers
// ---------------------------------------------------------------------------

export function isInstrument(value: unknown): value is Instrument {
  return value === "piano" || value === "guitar";
}

/** Pitch range shown in the editor's staff for each instrument. */
export function instrumentClefs(instrument: Instrument): Clef[] {
  return instrument === "piano" ? ["treble", "bass"] : ["treble"];
}
