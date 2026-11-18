import { useMemo } from "react";
import {
  clefForPitch,
  durationBeats,
  keySignaturePitches,
  neededAccidental,
  parsePitch,
  pitchForStaffStep,
  staffStep,
  transposePitch,
} from "@/lib/music/theory";
import { isOverfull, notesWithTab } from "@/lib/music/score";
import { measureUsed, type ScoreCursor } from "@/lib/music/cursor";
import type {
  Clef,
  Instrument,
  KeyName,
  ScoreDocument,
  ScoreEvent,
  TimeSignature,
} from "@/lib/music/types";

const MEASURES_PER_SYSTEM = 4;
const VIEW_W = 1040;
const HEADER_W = 108;
const MEASURE_W = (VIEW_W - HEADER_W) / MEASURES_PER_SYSTEM;
const LINE_GAP = 12;
const HALF_GAP = LINE_GAP / 2;
const INK = "#1f2937";
const PAPER = "#ffffff";
const MUTED = "#64748b";
const ACCENT = "#15803d";
const SELECT = "#dbeafe";

type StaffGeometry = {
  height: number;
  /** Every five-line staff and the tab staff. */
  staves: { clef: Clef; top: number; bottom: number }[];
  tab?: { top: number; bottom: number; gap: number };
};

function geometryFor(instrument: Instrument): StaffGeometry {
  if (instrument === "piano") {
    return {
      height: 252,
      staves: [
        { clef: "treble", top: 54, bottom: 102 },
        { clef: "bass", top: 152, bottom: 200 },
      ],
    };
  }
  return {
    height: 250,
    staves: [{ clef: "treble", top: 38, bottom: 86 }],
    tab: { top: 148, bottom: 208, gap: 12 },
  };
}

const REST_GLYPHS: Record<string, string> = {
  whole: "𝄻",
  half: "𝄼",
  quarter: "𝄽",
  eighth: "𝄾",
  sixteenth: "𝄿",
};

function lineYs(top: number): number[] {
  return [0, 1, 2, 3, 4].map((i) => top + i * LINE_GAP);
}

function yForStep(bottom: number, step: number): number {
  return bottom - step * HALF_GAP;
}

function ledgerLines(bottom: number, step: number): number[] {
  const lines: number[] = [];
  if (step <= -2) {
    for (let s = -2; s >= step; s -= 2) lines.push(yForStep(bottom, s));
  }
  if (step >= 10) {
    for (let s = 10; s <= step; s += 2) lines.push(yForStep(bottom, s));
  }
  return lines;
}

function accidentalGlyph(symbol: "sharp" | "flat" | "natural"): string {
  return symbol === "sharp" ? "♯" : symbol === "flat" ? "♭" : "♮";
}

/**
 * Guitar sounds an octave below the treble staff, so sounding pitches are
 * written one octave higher (and staff clicks are transposed back down).
 */
function writtenPitch(pitch: string, instrument: Instrument): string {
  if (instrument !== "guitar") return pitch;
  return transposePitch(pitch, 7) ?? pitch;
}

function soundingPitch(pitch: string, instrument: Instrument): string {
  if (instrument !== "guitar") return pitch;
  return transposePitch(pitch, -7) ?? pitch;
}

function noteHeadSize(value: ScoreEvent["value"]): { rx: number; ry: number } {
  if (value === "whole") return { rx: 7.4, ry: 4.8 };
  return { rx: 6.2, ry: 4.4 };
}

function isHollow(value: ScoreEvent["value"]): boolean {
  return value === "whole" || value === "half";
}

function flagCount(value: ScoreEvent["value"]): number {
  return value === "eighth" ? 1 : value === "sixteenth" ? 2 : 0;
}

function eventAtBeat(used: number, innerLeft: number, innerWidth: number, x: number): number {
  if (used <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, (x - innerLeft) / innerWidth));
  return ratio * used;
}

function measureBeatAt(
  measure: ScoreDocument["measures"][number] | undefined,
  innerLeft: number,
  innerWidth: number,
  x: number,
): number {
  const used = measure?.events.reduce(
    (sum, event) => sum + durationBeats(event.value, event.dotted),
    0,
  );
  if (!used) return 0;
  return eventAtBeat(used, innerLeft, innerWidth, x);
}

type ScoreSheetProps = {
  document: ScoreDocument;
  instrument: Instrument;
  selectedEventId: string | null;
  activeEventId: string | null;
  /** Insertion caret of the editor; drawn when it falls inside this system. */
  cursor?: ScoreCursor | null;
  /** Translucent note drawn at the cursor position (keyboard hover preview). */
  previewPitch?: string | null;
  onSelect: (eventId: string) => void;
  onStaffClick: (measureIndex: number, pitch: string, atBeat: number) => void;
  onTabClick: (measureIndex: number, guitarString: number, atBeat: number) => void;
};

export function ScoreSheet({
  document: doc,
  instrument,
  selectedEventId,
  activeEventId,
  cursor = null,
  previewPitch = null,
  onSelect,
  onStaffClick,
  onTabClick,
}: ScoreSheetProps) {
  const geometry = geometryFor(instrument);
  const systems = useMemo(() => {
    const chunked: { measure: ScoreDocument["measures"][number]; index: number }[][] = [];
    doc.measures.forEach((measure, index) => {
      const systemIndex = Math.floor(index / MEASURES_PER_SYSTEM);
      if (!chunked[systemIndex]) chunked[systemIndex] = [];
      chunked[systemIndex]!.push({ measure, index });
    });
    return chunked;
  }, [doc.measures]);

  function handleClick(e: React.MouseEvent<SVGSVGElement>, systemStart: number): void {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    const y = ((e.clientY - rect.top) / rect.height) * geometry.height;
    if (x < HEADER_W - 2) return;

    const within = Math.min(
      MEASURES_PER_SYSTEM - 1,
      Math.max(0, Math.floor((x - HEADER_W) / MEASURE_W)),
    );
    const measureIndex = systemStart + within;
    if (measureIndex >= doc.measures.length) return;
    const x0 = HEADER_W + within * MEASURE_W;
    const innerLeft = x0 + 16;
    const innerWidth = MEASURE_W - 32;
    const atBeat = measureBeatAt(doc.measures[measureIndex], innerLeft, innerWidth, x);

    if (instrument === "guitar" && geometry.tab) {
      const tabPad = 10;
      if (y >= geometry.tab.top - tabPad && y <= geometry.tab.bottom + tabPad) {
        const guitarString = Math.min(
          6,
          Math.max(1, Math.round((y - geometry.tab.top) / geometry.tab.gap) + 1),
        );
        onTabClick(measureIndex, guitarString, atBeat);
        return;
      }
    }

    const treble = geometry.staves[0]!;
    const bass = geometry.staves[1];
    const clef: Clef = bass && y > (treble.bottom + bass.top) / 2 ? "bass" : "treble";
    const staff = clef === "bass" && bass ? bass : treble;
    const step = Math.min(16, Math.max(-12, Math.round((staff.bottom - y) / HALF_GAP)));
    const pitch = pitchForStaffStep(step, clef);
    onStaffClick(measureIndex, soundingPitch(pitch, instrument), atBeat);
  }

  return (
    <div className="space-y-6 rounded-2xl bg-white p-4 text-zinc-900 shadow-sm ring-1 ring-black/5">
      {systems.map((system, systemIndex) => (
        <div key={systemIndex} className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${VIEW_W} ${geometry.height}`}
            className="block w-full min-w-[720px] cursor-crosshair select-none"
            role="img"
            aria-label={`Measures ${systemStart(systemIndex) + 1}–${systemStart(systemIndex) + system.length}`}
            onClick={(e) => handleClick(e, systemStart(systemIndex))}
          >
            <rect x={0} y={0} width={VIEW_W} height={geometry.height} fill={PAPER} />
            {cursor &&
              systems[systemIndex]?.map(({ index }, position) => {
                if (index !== cursor.measureIndex) return null;
                const x0 = HEADER_W + position * MEASURE_W;
                return (
                  <rect
                    key={`cursor-measure-${index}`}
                    x={x0 + 1}
                    y={8}
                    width={MEASURE_W - 2}
                    height={geometry.height - 16}
                    fill="#f0f9ff"
                    opacity={0.65}
                  />
                );
              })}
            <StaffHeader
              instrument={instrument}
              geometry={geometry}
              keySignature={doc.key}
              time={doc.time}
            />
            {system.map(({ measure, index }, position) => {
              const x0 = HEADER_W + position * MEASURE_W;
              const overfull = isOverfull(doc, index);
              return (
                <g key={measure.id}>
                  <text
                    x={x0 + 4}
                    y={16}
                    fontSize={10}
                    fill={overfull ? "#dc2626" : MUTED}
                    fontFamily="Manrope, sans-serif"
                  >
                    {index + 1}
                    {overfull ? " !" : ""}
                  </text>
                  <MeasureNotes
                    measure={measure}
                    instrument={instrument}
                    geometry={geometry}
                    keySignature={doc.key}
                    x0={x0}
                    selectedEventId={selectedEventId}
                    activeEventId={activeEventId}
                    onSelect={onSelect}
                  />
                </g>
              );
            })}
            {cursor &&
              system.map(({ measure, index }, position) => {
                if (index !== cursor.measureIndex) return null;
                const used = measureUsed(measure);
                const innerLeft = HEADER_W + position * MEASURE_W + 16;
                const innerWidth = MEASURE_W - 32;
                const ratio = used > 0 ? Math.min(1, Math.max(0, cursor.beat / used)) : 0;
                const cx = innerLeft + ratio * innerWidth;
                return (
                  <g key={`cursor-${index}`} pointerEvents="none">
                    <line
                      x1={cx}
                      x2={cx}
                      y1={8}
                      y2={geometry.height - 8}
                      stroke="#0284c7"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      opacity={0.9}
                    />
                    <path d={`M ${cx - 6} 2.5 L ${cx + 6} 2.5 L ${cx} 12 Z`} fill="#0284c7" />
                  </g>
                );
              })}
            {previewPitch && cursor && (
              <PreviewNote
                pitch={previewPitch}
                systemStarts={systemStart(systemIndex)}
                instrument={instrument}
                geometry={geometry}
                doc={doc}
                cursor={cursor}
              />
            )}
            <SystemLines instrument={instrument} geometry={geometry} measureCount={system.length} />
          </svg>
        </div>
      ))}
    </div>
  );
}

function systemStart(systemIndex: number): number {
  return systemIndex * MEASURES_PER_SYSTEM;
}

function StaffHeader({
  instrument,
  geometry,
  keySignature,
  time,
}: {
  instrument: Instrument;
  geometry: StaffGeometry;
  keySignature: KeyName;
  time: TimeSignature;
}) {
  const treble = geometry.staves[0]!;
  const keyCount = keySignaturePitches(keySignature, "treble").length;
  // Keep the time signature clear of the clef and however many key accidentals.
  const timeX = 64 + keyCount * 8;
  return (
    <g>
      <text
        x={22}
        y={treble.bottom}
        fontSize={48}
        fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
        fill={INK}
        textAnchor="start"
      >
        𝄞
      </text>
      {geometry.staves[1] && (
        <text
          x={22}
          y={geometry.staves[1].bottom}
          fontSize={48}
          fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
          fill={INK}
          textAnchor="start"
        >
          𝄢
        </text>
      )}
      {keySignaturePitches(keySignature, "treble").map((pitch, i) => (
        <KeyGlyph key={pitch} pitch={pitch} clef="treble" x={50 + i * 8} geometry={geometry} />
      ))}
      {geometry.staves[1] &&
        keySignaturePitches(keySignature, "bass").map((pitch, i) => (
          <KeyGlyph
            key={`bass-${pitch}`}
            pitch={pitch}
            clef="bass"
            x={50 + i * 8}
            geometry={geometry}
          />
        ))}
      <g>
        <text
          x={timeX}
          y={treble.top + LINE_GAP}
          fontSize={22}
          fill={INK}
          textAnchor="middle"
          dominantBaseline="middle"
          fontFamily="Manrope, sans-serif"
          fontWeight={600}
        >
          {time.beats}
        </text>
        <text
          x={timeX}
          y={treble.top + 3 * LINE_GAP}
          fontSize={22}
          fill={INK}
          textAnchor="middle"
          dominantBaseline="middle"
          fontFamily="Manrope, sans-serif"
          fontWeight={600}
        >
          {time.unit}
        </text>
      </g>
      {geometry.tab && (
        <text
          x={16}
          y={geometry.tab.top + 2.5 * geometry.tab.gap}
          fontSize={11}
          fill={MUTED}
          fontFamily="Manrope, sans-serif"
          fontWeight={700}
          letterSpacing={1}
        >
          TAB
        </text>
      )}
    </g>
  );
}

function KeyGlyph({
  pitch,
  clef,
  x,
  geometry,
}: {
  pitch: string;
  clef: Clef;
  x: number;
  geometry: StaffGeometry;
}) {
  const staff = geometry.staves.find((s) => s.clef === clef);
  if (!staff) return null;
  const step = staffStep(pitch, clef);
  const parsed = parsePitch(pitch);
  if (step === null || !parsed) return null;
  return (
    <text
      x={x}
      y={yForStep(staff.bottom, step)}
      fontSize={28}
      fill={INK}
      textAnchor="middle"
      dominantBaseline="central"
      fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
    >
      {parsed.alter < 0 ? "♭" : "♯"}
    </text>
  );
}

function SystemLines({
  instrument,
  geometry,
  measureCount,
}: {
  instrument: Instrument;
  geometry: StaffGeometry;
  measureCount: number;
}) {
  const lines: React.ReactNode[] = [];
  const right = HEADER_W + measureCount * MEASURE_W;
  for (const staff of geometry.staves) {
    for (const y of lineYs(staff.top)) {
      lines.push(
        <line
          key={`${staff.clef}-${y}`}
          x1={8}
          x2={right}
          y1={y}
          y2={y}
          stroke={INK}
          strokeWidth={0.9}
        />,
      );
    }
  }
  if (geometry.tab) {
    for (let i = 0; i < 6; i++) {
      const y = geometry.tab.top + i * geometry.tab.gap;
      lines.push(
        <line key={`tab-${i}`} x1={8} x2={right} y1={y} y2={y} stroke={MUTED} strokeWidth={0.8} />,
      );
    }
  }
  for (let i = 0; i <= measureCount; i++) {
    const x = HEADER_W + i * MEASURE_W;
    const isLast = i === measureCount;
    lines.push(
      <line
        key={`bar-${i}`}
        x1={x}
        x2={x}
        y1={geometry.staves[0]!.top - 8}
        y2={(geometry.tab?.bottom ?? geometry.staves.at(-1)!.bottom) + 8}
        stroke={INK}
        strokeWidth={isLast ? 2.4 : 1.1}
      />,
    );
  }
  lines.push(
    <line
      key="start"
      x1={8}
      x2={8}
      y1={geometry.staves[0]!.top - 8}
      y2={(geometry.tab?.bottom ?? geometry.staves.at(-1)!.bottom) + 8}
      stroke={INK}
      strokeWidth={1.2}
    />,
  );
  if (instrument === "piano") {
    const top = geometry.staves[0]!.top;
    const bottom = geometry.staves[1]!.bottom;
    const middle = (top + bottom) / 2;
    lines.push(
      <path
        key="brace"
        d={`M 11 ${top} C 3 ${top}, 5 ${top + 10}, 5 ${top + 18}
            L 5 ${middle - 8} C 5 ${middle - 3}, 1 ${middle - 1}, -1 ${middle}
            C 1 ${middle + 1}, 5 ${middle + 3}, 5 ${middle + 8}
            L 5 ${bottom - 18} C 5 ${bottom - 10}, 3 ${bottom}, 11 ${bottom}`}
        fill="none"
        stroke={INK}
        strokeWidth={2}
      />,
    );
  }
  return <g>{lines}</g>;
}

function MeasureNotes({
  measure,
  instrument,
  geometry,
  keySignature,
  x0,
  selectedEventId,
  activeEventId,
  onSelect,
}: {
  measure: ScoreDocument["measures"][number];
  instrument: Instrument;
  geometry: StaffGeometry;
  keySignature: KeyName;
  x0: number;
  selectedEventId: string | null;
  activeEventId: string | null;
  onSelect: (eventId: string) => void;
}) {
  const used = measure.events.reduce(
    (sum, event) => sum + durationBeats(event.value, event.dotted),
    0,
  );
  const innerLeft = x0 + 16;
  const innerWidth = MEASURE_W - 32;
  let cursor = 0;

  return (
    <g>
      {measure.events.map((event) => {
        const start = cursor;
        cursor += durationBeats(event.value, event.dotted);
        const x = innerLeft + (used > 0 ? (start / used) * innerWidth : 0);
        const active = activeEventId === event.id;
        const selected = selectedEventId === event.id;
        return (
          <g key={event.id}>
            {selected && (
              <rect
                x={x - 15}
                y={20}
                width={30}
                height={geometry.height - 32}
                rx={5}
                fill={SELECT}
                opacity={0.75}
              />
            )}
            {event.notes.length === 0 ? (
              <RestGlyph
                event={event}
                x={x}
                staff={geometry.staves[0]!}
                color={active ? ACCENT : INK}
              />
            ) : (
              <EventGlyph
                event={event}
                instrument={instrument}
                geometry={geometry}
                keySignature={keySignature}
                x={x}
                color={active ? ACCENT : INK}
              />
            )}
            {instrument === "guitar" && geometry.tab && event.notes.length > 0 && (
              <TabGlyph event={event} x={x} tab={geometry.tab} color={active ? ACCENT : INK} />
            )}
            <rect
              x={x - 11}
              y={16}
              width={22}
              height={geometry.height - 28}
              fill="transparent"
              className="cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(event.id);
              }}
            />
            <title>
              {event.notes.length > 0 ? event.notes.map((note) => note.pitch).join(" ") : "rest"}
              {` · ${event.value}${event.dotted ? " (dotted)" : ""}`}
            </title>
          </g>
        );
      })}
    </g>
  );
}

function RestGlyph({
  event,
  x,
  staff,
  color,
}: {
  event: ScoreEvent;
  x: number;
  staff: { top: number; bottom: number };
  color: string;
}) {
  const middle = staff.top + 2 * LINE_GAP;
  const y =
    event.value === "whole"
      ? staff.top + LINE_GAP
      : event.value === "half"
        ? staff.top + 3 * LINE_GAP
        : middle;
  return (
    <g>
      <text
        x={x}
        y={y}
        fontSize={44}
        fill={color}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
      >
        {REST_GLYPHS[event.value] ?? REST_GLYPHS["quarter"]}
      </text>
      {event.dotted && <circle cx={x + 15} cy={middle} r={2} fill={color} />}
    </g>
  );
}

function EventGlyph({
  event,
  instrument,
  geometry,
  keySignature,
  x,
  color,
}: {
  event: ScoreEvent;
  instrument: Instrument;
  geometry: StaffGeometry;
  keySignature: KeyName;
  x: number;
  color: string;
}) {
  const groups = new Map<Clef, { pitch: string; step: number; y: number }[]>();
  for (const note of event.notes) {
    const clef = instrument === "piano" ? clefForPitch(note.pitch) : "treble";
    const staff = geometry.staves.find((s) => s.clef === clef);
    if (!staff) continue;
    const written = writtenPitch(note.pitch, instrument);
    const step = staffStep(written, clef);
    if (step === null) continue;
    const list = groups.get(clef) ?? [];
    list.push({ pitch: written, step, y: yForStep(staff.bottom, step) });
    groups.set(clef, list);
  }

  return (
    <g>
      {[...groups.entries()].map(([clef, notes]) => {
        const staff = geometry.staves.find((s) => s.clef === clef)!;
        notes.sort((a, b) => b.y - a.y);
        const lowest = notes[0]!;
        const highest = notes.at(-1)!;
        const averageStep = notes.reduce((sum, note) => sum + note.step, 0) / notes.length;
        const direction: "up" | "down" = averageStep < 4 ? "up" : "down";
        const stemX = x + (direction === "up" ? 5.4 : -5.4);
        const stemEnd = direction === "up" ? highest.y - 30 : lowest.y + 30;
        const hollow = isHollow(event.value);
        const { rx, ry } = noteHeadSize(event.value);
        const flags = flagCount(event.value);

        return (
          <g key={clef}>
            {notes.map((note) => (
              <g key={`${clef}-${note.pitch}`}>
                {ledgerLines(staff.bottom, note.step).map((y) => (
                  <line key={y} x1={x - 9} x2={x + 9} y1={y} y2={y} stroke={INK} strokeWidth={1} />
                ))}
                <ellipse
                  cx={x}
                  cy={note.y}
                  rx={rx}
                  ry={ry}
                  transform={`rotate(-20 ${x} ${note.y})`}
                  fill={hollow ? PAPER : color}
                  stroke={color}
                  strokeWidth={hollow ? 1.6 : 1.2}
                />
                {event.dotted && (
                  <circle
                    cx={x + 11}
                    cy={note.step % 2 === 0 ? note.y - HALF_GAP : note.y}
                    r={1.9}
                    fill={color}
                  />
                )}
                <AccidentalGlyph
                  pitch={note.pitch}
                  keySignature={keySignature}
                  x={x - 12}
                  y={note.y}
                  color={color}
                />
              </g>
            ))}
            {event.value !== "whole" && (
              <g>
                <line
                  x1={stemX}
                  x2={stemX}
                  y1={direction === "up" ? lowest.y : highest.y}
                  y2={stemEnd}
                  stroke={color}
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                {Array.from({ length: flags }).map((_, i) => (
                  <path
                    key={i}
                    d={
                      direction === "up"
                        ? `M ${stemX} ${stemEnd + i * 7} Q ${stemX + 12} ${stemEnd + 4 + i * 7} ${stemX + 3} ${stemEnd + 18 + i * 7}`
                        : `M ${stemX} ${stemEnd - i * 7} Q ${stemX - 12} ${stemEnd - 4 - i * 7} ${stemX - 3} ${stemEnd - 18 - i * 7}`
                    }
                    fill="none"
                    stroke={color}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                ))}
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

function AccidentalGlyph({
  pitch,
  keySignature,
  x,
  y,
  color,
}: {
  pitch: string;
  keySignature: KeyName;
  x: number;
  y: number;
  color: string;
}) {
  const needed = neededAccidental(pitch, keySignature);
  if (!needed) return null;
  return (
    <text
      x={x}
      y={y}
      fontSize={24}
      fill={color}
      textAnchor="middle"
      dominantBaseline="central"
      fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
    >
      {accidentalGlyph(needed)}
    </text>
  );
}

function PreviewNote({
  pitch,
  systemStarts,
  instrument,
  geometry,
  doc,
  cursor,
}: {
  pitch: string;
  systemStarts: number;
  instrument: Instrument;
  geometry: StaffGeometry;
  doc: ScoreDocument;
  cursor: ScoreCursor;
}) {
  const within = cursor.measureIndex - systemStarts;
  const systemLength = Math.min(MEASURES_PER_SYSTEM, doc.measures.length - systemStarts);
  if (within < 0 || within >= systemLength) return null;
  const measure = doc.measures[cursor.measureIndex];
  const used = measureUsed(measure);
  const innerLeft = HEADER_W + within * MEASURE_W + 16;
  const innerWidth = MEASURE_W - 32;
  const ratio = used > 0 ? Math.min(1, Math.max(0, cursor.beat / used)) : 0;
  const x = innerLeft + ratio * innerWidth;
  const clef: Clef = instrument === "piano" ? clefForPitch(pitch) : "treble";
  const staff = geometry.staves.find((candidate) => candidate.clef === clef);
  if (!staff) return null;
  const written = writtenPitch(pitch, instrument);
  const step = staffStep(written, clef);
  if (step === null) return null;
  const y = yForStep(staff.bottom, step);
  return (
    <g pointerEvents="none" opacity={0.5}>
      {ledgerLines(staff.bottom, step).map((lineY) => (
        <line
          key={lineY}
          x1={x - 9}
          x2={x + 9}
          y1={lineY}
          y2={lineY}
          stroke="#0284c7"
          strokeWidth={1}
        />
      ))}
      <ellipse cx={x} cy={y} rx={6.4} ry={4.6} transform={`rotate(-20 ${x} ${y})`} fill="#0284c7" />
    </g>
  );
}

function TabGlyph({
  event,
  x,
  tab,
  color,
}: {
  event: ScoreEvent;
  x: number;
  tab: { top: number; bottom: number; gap: number };
  color: string;
}) {
  const positions = notesWithTab(event, "guitar");
  const seen = new Set<string>();
  return (
    <g>
      {positions.map((note) => {
        const key = `${note.string}-${note.fret}`;
        if (seen.has(key)) return null;
        seen.add(key);
        const y = tab.top + (note.string - 1) * tab.gap;
        const width = String(note.fret).length > 1 ? 18 : 14;
        return (
          <g key={`${note.pitch}-${note.string}`}>
            <rect x={x - width / 2} y={y - 8} width={width} height={16} fill={PAPER} />
            <text
              x={x}
              y={y}
              fontSize={12}
              fontWeight={600}
              fill={color}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily="Manrope, sans-serif"
            >
              {note.fret}
            </text>
          </g>
        );
      })}
    </g>
  );
}
