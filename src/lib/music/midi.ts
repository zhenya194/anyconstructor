/**
 * Dependency-free Standard MIDI File (SMF) exporter.
 *
 * The output is a format 0 file (one track, all events in a single stream)
 * with a 480 ppq division, which every sequencer and notation program accepts.
 * Only the event types the editor can describe are written: track name,
 * time/key signature, tempo, program change, notes and end-of-track.
 */

import { scoreTimeline } from "./score";
import { keyAccidentalCount, pitchToMidi } from "./theory";
import type { Instrument, ScoreDocument } from "./types";

/** MIDI ticks per quarter note; also the SMF `division` field. */
export const TICKS_PER_QUARTER = 480;

/** Channel every message is written on; the app only needs one voice. */
const CHANNEL = 0;

/** Highest value a four-byte variable-length quantity can hold. */
const MAX_VARIABLE_LENGTH = 0x0fffffff;

const TRACK_NAME = "BotForge score";
const NOTE_VELOCITY = 96;
/** Note-offs carry a release velocity; 0x40 is the usual neutral value. */
const NOTE_OFF_VELOCITY = 0x40;

const META_EVENT = 0xff;
const META_TRACK_NAME = 0x03;
const META_END_OF_TRACK = 0x2f;
const META_TEMPO = 0x51;
const META_TIME_SIGNATURE = 0x58;
const META_KEY_SIGNATURE = 0x59;

/** General MIDI programs (zero based) for the instruments the app supports. */
const PROGRAM_BY_INSTRUMENT: Record<Instrument, number> = {
  piano: 0, // Acoustic Grand Piano (GM 1)
  guitar: 24, // Nylon String Guitar (GM 25)
};

/**
 * Encodes a MIDI variable-length quantity: seven bits per byte, with the high
 * bit set on every byte except the last. Values are clamped to the four-byte
 * maximum so an absurd delta cannot produce a stream readers misinterpret.
 */
export function variableLength(value: number): number[] {
  const safe = Math.max(0, Math.min(MAX_VARIABLE_LENGTH, Math.round(value)));
  const bytes = [safe & 0x7f];
  let rest = safe >>> 7;
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  return bytes;
}

function pushUint16(out: number[], value: number): void {
  out.push((value >> 8) & 0xff, value & 0xff);
}

function pushUint32(out: number[], value: number): void {
  out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

/**
 * Meta text is ASCII only. `charCodeAt` keeps the exporter free of `TextEncoder`
 * (and therefore of DOM/Node specific APIs), so it runs anywhere.
 */
function asciiBytes(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0) & 0x7f);
}

/** Appends a meta event; the caller writes the delta time in front of it. */
function pushMetaEvent(out: number[], type: number, data: number[]): void {
  out.push(META_EVENT, type, ...variableLength(data.length), ...data);
}

type NoteMessage = {
  tick: number;
  /** 0 for note-off, 1 for note-on, so releases sort before attacks. */
  order: number;
  pitch: number;
};

/**
 * Flattens the score into note-on/note-off pairs on absolute ticks.
 *
 * `scoreTimeline` already accounts for rests and sequential events, so this
 * only has to convert beats to ticks, drop unusable pitches and order the
 * messages. At a shared tick note-offs come first: a pitch that is released and
 * immediately retriggered (two adjacent events with the same note) would
 * otherwise queue two note-ons followed by two note-offs, and many synths would
 * leave the second voice hanging.
 */
function noteMessages(doc: ScoreDocument): NoteMessage[] {
  const messages: NoteMessage[] = [];

  for (const item of scoreTimeline(doc)) {
    const start = Math.max(0, Math.round(item.startBeat * TICKS_PER_QUARTER));
    const length = Math.max(1, Math.round(item.beats * TICKS_PER_QUARTER));

    // A chord must not contain the same pitch twice; a Set also keeps the
    // output deterministic when the document carries duplicate pitches.
    const pitches = new Set<number>();
    for (const note of item.event.notes) {
      const pitch = pitchToMidi(note.pitch);
      // Out-of-range values are invalid MIDI note numbers (e.g. Cb-1 or B#9).
      if (pitch === null || pitch < 0 || pitch > 127) continue;
      pitches.add(pitch);
    }

    for (const pitch of [...pitches].sort((a, b) => a - b)) {
      messages.push({ tick: start, order: 1, pitch });
      messages.push({ tick: start + length, order: 0, pitch });
    }
  }

  messages.sort((a, b) => a.tick - b.tick || a.order - b.order || a.pitch - b.pitch);
  return messages;
}

function tempoMicroseconds(doc: ScoreDocument): number {
  const bpm = Number.isFinite(doc.tempo) && doc.tempo > 0 ? doc.tempo : 120;
  return Math.max(1, Math.min(0xffffff, Math.round(60_000_000 / bpm)));
}

/** Builds everything between the `MTrk` header and the chunk length field. */
function buildTrackBody(doc: ScoreDocument, instrument: Instrument): number[] {
  const body: number[] = [];
  let cursor = 0;

  /**
   * Writes the delta time before an event and advances the cursor. Deltas are
   * always non-negative and the cursor only moves forward: a defensive guard
   * for out-of-order events, because a negative delta would be encoded as a
   * huge unsigned variable-length value.
   */
  const pushDelta = (tick: number): void => {
    const safeTick = Math.max(cursor, Math.round(tick));
    body.push(...variableLength(safeTick - cursor));
    cursor = safeTick;
  };

  pushDelta(0);
  pushMetaEvent(body, META_TRACK_NAME, asciiBytes(TRACK_NAME));

  // Time signature: numerator, log2(denominator), clocks per click, 32nds per
  // quarter. The last two are the conventional 24 and 8.
  pushDelta(0);
  pushMetaEvent(body, META_TIME_SIGNATURE, [
    Math.max(1, Math.min(255, Math.round(doc.time.beats))),
    Math.max(0, Math.min(255, Math.round(Math.log2(Math.max(1, doc.time.unit))))),
    24,
    8,
  ]);

  // Key signature: signed count of sharps (positive) or flats (negative) and
  // "major" mode. Encoded as a byte, so negative counts become two's complement.
  pushDelta(0);
  const accidentals = keyAccidentalCount(doc.key);
  pushMetaEvent(body, META_KEY_SIGNATURE, [accidentals < 0 ? accidentals + 256 : accidentals, 0]);

  pushDelta(0);
  const microsecondsPerQuarter = tempoMicroseconds(doc);
  pushMetaEvent(body, META_TEMPO, [
    (microsecondsPerQuarter >> 16) & 0xff,
    (microsecondsPerQuarter >> 8) & 0xff,
    microsecondsPerQuarter & 0xff,
  ]);

  pushDelta(0);
  body.push(0xc0 | CHANNEL, PROGRAM_BY_INSTRUMENT[instrument]);

  for (const message of noteMessages(doc)) {
    pushDelta(message.tick);
    // Full status bytes are used instead of running status. The file is a few
    // bytes larger, but every event is self-contained: easier to verify, and
    // players can start reading at any event boundary without replaying status.
    // 0x90/0x80 are "note on"/"note off" combined with the channel in the low
    // nibble; channel 0 means the bytes stay at 0x90 and 0x80 here.
    if (message.order === 1) {
      body.push(0x90 | CHANNEL, message.pitch, NOTE_VELOCITY);
    } else {
      body.push(0x80 | CHANNEL, message.pitch, NOTE_OFF_VELOCITY);
    }
  }

  // End of track sits at the current position (delta 0 after the last event).
  pushDelta(cursor);
  pushMetaEvent(body, META_END_OF_TRACK, []);

  return body;
}

/**
 * Serializes a score document into a Standard MIDI File (format 0) for the
 * given instrument. Pure and synchronous: no audio, DOM or I/O involved.
 */
export function scoreToMidi(doc: ScoreDocument, instrument: Instrument): Uint8Array {
  const body = buildTrackBody(doc, instrument);
  const bytes: number[] = [];

  // Header: "MThd", length 6, format 0, one track, division in ticks per
  // quarter note. The length field always counts the six bytes that follow it.
  pushUint32(bytes, 0x4d546864);
  pushUint32(bytes, 6);
  pushUint16(bytes, 0);
  pushUint16(bytes, 1);
  pushUint16(bytes, TICKS_PER_QUARTER);

  // Track chunk: "MTrk", its byte length, then the events.
  pushUint32(bytes, 0x4d54726b);
  pushUint32(bytes, body.length);
  bytes.push(...body);

  return Uint8Array.from(bytes);
}
