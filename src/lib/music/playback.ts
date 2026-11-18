import { midiToFrequency, pitchToMidi } from "./theory";
import { scoreTimeline } from "./score";
import type { Instrument, ScoreDocument } from "./types";

export type PlaybackHandle = { stop: () => void };

export function isPlaybackSupported(): boolean {
  return typeof window !== "undefined" && typeof window.AudioContext !== "undefined";
}

type WebAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function createContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const ctor = window.AudioContext ?? (window as WebAudioWindow).webkitAudioContext ?? null;
  if (!ctor) return null;
  try {
    return new ctor();
  } catch {
    return null;
  }
}

function schedulePianoNote(
  context: AudioContext,
  destination: AudioNode,
  frequency: number,
  start: number,
  duration: number,
  velocity: number,
): void {
  const gain = context.createGain();
  const body = context.createOscillator();
  const shimmer = context.createOscillator();
  const shimmerGain = context.createGain();

  body.type = "triangle";
  body.frequency.value = frequency;
  shimmer.type = "sine";
  shimmer.frequency.value = frequency * 2;
  shimmerGain.gain.value = 0.18;

  const peak = 0.16 * velocity;
  const end = start + Math.max(0.18, duration * 1.15);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  body.connect(gain);
  shimmer.connect(shimmerGain);
  shimmerGain.connect(gain);
  gain.connect(destination);

  body.start(start);
  shimmer.start(start);
  body.stop(end + 0.05);
  shimmer.stop(end + 0.05);
}

function scheduleGuitarNote(
  context: AudioContext,
  destination: AudioNode,
  frequency: number,
  start: number,
  duration: number,
  velocity: number,
): void {
  const gain = context.createGain();
  const osc = context.createOscillator();
  const filter = context.createBiquadFilter();

  osc.type = "sawtooth";
  osc.frequency.value = frequency;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(Math.min(6000, frequency * 8), start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(300, frequency * 2), start + 0.4);
  filter.Q.value = 0.7;

  const peak = 0.2 * velocity;
  const end = start + Math.max(0.16, Math.min(duration * 1.2, 2.2));
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  osc.start(start);
  osc.stop(end + 0.05);
}

/**
 * Plays the score with the Web Audio API. Returns null when audio is not
 * available (SSR, unsupported browser) or the score has nothing to play.
 */
export function playScore(
  doc: ScoreDocument,
  instrument: Instrument,
  onActive?: (eventId: string | null) => void,
): PlaybackHandle | null {
  const context = createContext();
  if (!context) return null;

  const timeline = scoreTimeline(doc);
  if (timeline.length === 0) {
    void context.close();
    return null;
  }

  const master = context.createGain();
  master.gain.value = 0.85;
  master.connect(context.destination);

  const secondsPerBeat = 60 / doc.tempo;
  const startedAt = context.currentTime + 0.08;
  const timers: number[] = [];
  const totalSeconds = timeline.reduce(
    (max, item) => Math.max(max, (item.startBeat + item.beats) * secondsPerBeat),
    0,
  );

  for (const item of timeline) {
    const start = startedAt + item.startBeat * secondsPerBeat;
    const duration = item.beats * secondsPerBeat;
    if (item.event.notes.length > 0) {
      const velocity = Math.max(0.45, Math.min(1, 1 - item.event.notes.length * 0.06));
      for (const note of item.event.notes) {
        const midi = pitchToMidi(note.pitch);
        if (midi === null) continue;
        const frequency = midiToFrequency(midi);
        if (instrument === "piano") {
          schedulePianoNote(context, master, frequency, start, duration, velocity);
        } else {
          scheduleGuitarNote(context, master, frequency, start, duration, velocity);
        }
      }
    }
    if (onActive) {
      const eventId = item.event.id;
      const delay = Math.max(0, (start - context.currentTime) * 1000);
      timers.push(window.setTimeout(() => onActive(eventId), delay));
    }
  }

  if (onActive) {
    timers.push(window.setTimeout(() => onActive(null), Math.max(0, totalSeconds * 1000 + 120)));
  }

  void context.resume();

  return {
    stop() {
      for (const timer of timers) window.clearTimeout(timer);
      try {
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setValueAtTime(master.gain.value, context.currentTime);
        master.gain.linearRampToValueAtTime(0.0001, context.currentTime + 0.06);
      } catch {
        // The context may already be closed — nothing to fade.
      }
      window.setTimeout(() => {
        void context.close();
      }, 90);
      onActive?.(null);
    },
  };
}
