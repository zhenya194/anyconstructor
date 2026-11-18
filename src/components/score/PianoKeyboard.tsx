import { Minus, Plus } from "lucide-react";

import { midiToPitch, pitchToMidi } from "@/lib/music/theory";

const WHITE_W = 30;
const WHITE_H = 132;
const BLACK_W = 19;
const BLACK_H = 82;

/** Semitones of the white keys, starting at C. */
const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;
/** Black keys: semitone and the white-key boundary they sit on. */
const BLACK_KEYS = [
  { semitone: 1, boundary: 1 },
  { semitone: 3, boundary: 2 },
  { semitone: 6, boundary: 4 },
  { semitone: 8, boundary: 5 },
  { semitone: 10, boundary: 6 },
] as const;

const KEY_LABEL_FONT = "Manrope, sans-serif";

export type PianoKeyboardProps = {
  /** Octave of the leftmost C. */
  startOctave: number;
  /** Number of octaves to draw (default 4). */
  octaves?: number;
  /** Pitches of the selected event, highlighted on the keys. */
  activePitches?: string[];
  /** Pitch under the mouse, highlighted as a preview. */
  previewPitch?: string | null;
  /** Spell black keys as flats (used for flat keys). */
  preferFlat?: boolean;
  disabled?: boolean;
  label: string;
  hint: string;
  rangeLabel: string;
  octaveDownLabel: string;
  octaveUpLabel: string;
  canShiftDown: boolean;
  canShiftUp: boolean;
  onPitch: (pitch: string) => void;
  onHover?: (pitch: string | null) => void;
  onShiftOctave: (delta: number) => void;
};

/**
 * Presentational on-screen piano. Clicks and hovers are reported upwards; the
 * editor decides what to do with a pitch (insert a note, build a chord, …).
 */
export function PianoKeyboard({
  startOctave,
  octaves = 4,
  activePitches = [],
  previewPitch = null,
  preferFlat = false,
  disabled = false,
  label,
  hint,
  rangeLabel,
  octaveDownLabel,
  octaveUpLabel,
  canShiftDown,
  canShiftUp,
  onPitch,
  onHover,
  onShiftOctave,
}: PianoKeyboardProps) {
  const whiteCount = octaves * 7;
  const width = whiteCount * WHITE_W;
  const active = new Set(
    activePitches
      .map((pitch) => pitchToMidi(pitch))
      .filter((midi): midi is number => midi !== null),
  );
  const previewMidi = previewPitch ? pitchToMidi(previewPitch) : null;

  const spell = (midi: number): string => midiToPitch(midi, preferFlat ? "flat" : "sharp");

  return (
    <section
      aria-label={label}
      className="rounded-2xl border bg-card p-3 shadow-sm"
      onMouseLeave={() => onHover?.(null)}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">{rangeLabel}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={octaveDownLabel}
            aria-label={octaveDownLabel}
            onClick={() => onShiftOctave(-1)}
            disabled={!canShiftDown}
            className="flex h-9 w-9 items-center justify-center rounded-lg border bg-background text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            title={octaveUpLabel}
            aria-label={octaveUpLabel}
            onClick={() => onShiftOctave(1)}
            disabled={!canShiftUp}
            className="flex h-9 w-9 items-center justify-center rounded-lg border bg-background text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${width} ${WHITE_H}`}
          role="group"
          aria-label={label}
          aria-disabled={disabled}
          className={`block w-full min-w-[640px] select-none ${
            disabled ? "pointer-events-none opacity-45" : ""
          }`}
        >
          {Array.from({ length: octaves }, (_, octaveIndex) =>
            WHITE_SEMITONES.map((semitone, stepIndex) => {
              const midi = (startOctave + octaveIndex + 1) * 12 + semitone;
              const pitch = spell(midi);
              const x = (octaveIndex * 7 + stepIndex) * WHITE_W;
              const isActive = active.has(midi);
              const isPreview = previewMidi === midi;
              return (
                <g
                  key={`white-${pitch}`}
                  role="button"
                  aria-label={pitch}
                  aria-pressed={isActive}
                  className="cursor-pointer"
                  onClick={() => onPitch(pitch)}
                  onMouseEnter={() => onHover?.(pitch)}
                >
                  <title>{pitch}</title>
                  <rect
                    x={x + 0.5}
                    y={0.5}
                    width={WHITE_W - 1}
                    height={WHITE_H - 1}
                    rx={4}
                    fill={isActive ? "#bbf7d0" : "#ffffff"}
                    stroke={isPreview ? "#0284c7" : isActive ? "#15803d" : "#cbd5e1"}
                    strokeWidth={isPreview ? 2.4 : 1}
                    className="transition-colors"
                  />
                  {stepIndex === 0 && (
                    <text
                      x={x + WHITE_W / 2}
                      y={WHITE_H - 9}
                      fontSize={10}
                      fontWeight={600}
                      fill={isActive ? "#15803d" : "#94a3b8"}
                      textAnchor="middle"
                      fontFamily={KEY_LABEL_FONT}
                      pointerEvents="none"
                    >
                      C{startOctave + octaveIndex}
                    </text>
                  )}
                </g>
              );
            }),
          )}

          {Array.from({ length: octaves }, (_, octaveIndex) =>
            BLACK_KEYS.map(({ semitone, boundary }) => {
              const midi = (startOctave + octaveIndex + 1) * 12 + semitone;
              const pitch = spell(midi);
              const x = (octaveIndex * 7 + boundary) * WHITE_W - BLACK_W / 2;
              const isActive = active.has(midi);
              const isPreview = previewMidi === midi;
              return (
                <g
                  key={`black-${pitch}`}
                  role="button"
                  aria-label={pitch}
                  aria-pressed={isActive}
                  className="cursor-pointer"
                  onClick={() => onPitch(pitch)}
                  onMouseEnter={() => onHover?.(pitch)}
                >
                  <title>{pitch}</title>
                  <rect
                    x={x}
                    y={0}
                    width={BLACK_W}
                    height={BLACK_H}
                    rx={3}
                    fill={isPreview ? "#0369a1" : isActive ? "#15803d" : "#1f2937"}
                    stroke={isPreview ? "#7dd3fc" : isActive ? "#065f46" : "#0f172a"}
                    strokeWidth={isPreview ? 2 : 1}
                    className="transition-colors"
                  />
                  {isActive && (
                    <text
                      x={x + BLACK_W / 2}
                      y={BLACK_H - 10}
                      fontSize={8}
                      fontWeight={700}
                      fill="#f0fdf4"
                      textAnchor="middle"
                      fontFamily={KEY_LABEL_FONT}
                      pointerEvents="none"
                    >
                      {pitch.replace(/-?\d+$/, "")}
                    </text>
                  )}
                </g>
              );
            }),
          )}
        </svg>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
    </section>
  );
}
