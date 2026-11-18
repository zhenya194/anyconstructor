import type { ReactNode } from "react";
import { HelpCircle, Minus, Plus, Redo2, Trash2, Undo2, X } from "lucide-react";

import { MAX_MEASURES, MAX_TEMPO, MIN_TEMPO } from "@/lib/music/score";
import { MAX_FRET, parsePitch } from "@/lib/music/theory";
import { KEY_NAMES, type Accidental, type Instrument, type KeyName } from "@/lib/music/types";
import type { NoteValue, ScoreDocument, ScoreEvent, TimeSignature } from "@/lib/music/types";
import type { ScoreCursor } from "@/lib/music/cursor";
import type { Translation } from "@/lib/i18n/types";

const MUSIC_FONT = "'Noto Music', 'Segoe UI Symbol', serif";
const TIME_OPTIONS = ["2/4", "3/4", "4/4", "6/8"] as const;

export const VALUE_SYMBOLS: Record<NoteValue, string> = {
  whole: "𝅝",
  half: "𝅗𝅥",
  quarter: "♩",
  eighth: "♪",
  sixteenth: "𝅘𝅥𝅯",
};

const VALUE_KEYS: Record<NoteValue, string> = {
  whole: "1",
  half: "2",
  quarter: "3",
  eighth: "4",
  sixteenth: "5",
};

const NOTE_VALUES_ORDER: readonly NoteValue[] = ["whole", "half", "quarter", "eighth", "sixteenth"];

export type EditorMode = "note" | "rest";

/** "C#4" → "C♯4", so pitch chips read like engraved accidentals. */
export function displayPitch(pitch: string): string {
  const parsed = parsePitch(pitch);
  if (!parsed) return pitch;
  const accidental =
    parsed.alter > 0 ? "♯".repeat(parsed.alter) : parsed.alter < 0 ? "♭".repeat(-parsed.alter) : "";
  return `${parsed.step}${accidental}${parsed.octave}`;
}

export type EditorToolbarProps = {
  labels: Translation["scores"]["editor"];
  doc: ScoreDocument;
  instrument: Instrument;
  mode: EditorMode;
  value: NoteValue;
  dotted: boolean;
  accidental: Accidental;
  chordMode: boolean;
  fret: number;
  tempoDraft: string;
  selected: ScoreEvent | null;
  cursor: ScoreCursor;
  canUndo: boolean;
  canRedo: boolean;
  helpOpen: boolean;
  onModeChange: (mode: EditorMode) => void;
  onValueChange: (value: NoteValue) => void;
  onToggleDot: () => void;
  onAccidentalChange: (accidental: Accidental) => void;
  onToggleChord: () => void;
  onFretChange: (fret: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
  onClearMeasure: () => void;
  onKeyChange: (key: KeyName) => void;
  onTimeChange: (time: TimeSignature) => void;
  onTempoDraft: (tempo: string) => void;
  onTempoCommit: () => void;
  onAddMeasure: () => void;
  onRemoveMeasure: () => void;
  onRemovePitch: (pitch: string) => void;
  onTranspose: (steps: number) => void;
  onApplyAccidental: (accidental: Accidental) => void;
  onToggleHelp: () => void;
};

/**
 * Grouped editing panel of the score editor: note input on the first row,
 * score settings on the second one and an inspector for the selected event.
 */
export function EditorToolbar({
  labels,
  doc,
  instrument,
  mode,
  value,
  dotted,
  accidental,
  chordMode,
  fret,
  tempoDraft,
  selected,
  cursor,
  canUndo,
  canRedo,
  helpOpen,
  onModeChange,
  onValueChange,
  onToggleDot,
  onAccidentalChange,
  onToggleChord,
  onFretChange,
  onUndo,
  onRedo,
  onDelete,
  onClearMeasure,
  onKeyChange,
  onTimeChange,
  onTempoDraft,
  onTempoCommit,
  onAddMeasure,
  onRemoveMeasure,
  onRemovePitch,
  onTranspose,
  onApplyAccidental,
  onToggleHelp,
}: EditorToolbarProps) {
  const patchable = selected !== null;
  const hasPitches = patchable && selected.notes.length > 0;

  return (
    <section
      aria-label={labels.mode}
      className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm"
    >
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <ToolGroup label={labels.mode}>
          <ToolButton
            active={mode === "note"}
            title={`${labels.noteMode} · N`}
            onClick={() => onModeChange("note")}
          >
            {labels.noteMode}
          </ToolButton>
          <ToolButton
            active={mode === "rest"}
            title={`${labels.restMode} · R`}
            onClick={() => onModeChange("rest")}
          >
            {labels.restMode}
          </ToolButton>
        </ToolGroup>

        <ToolGroup label={labels.duration}>
          {NOTE_VALUES_ORDER.map((option) => (
            <ToolButton
              key={option}
              active={value === option}
              title={`${labels.durations[option]} · ${VALUE_KEYS[option]}`}
              onClick={() => onValueChange(option)}
            >
              <span className="relative leading-none">
                <span style={{ fontFamily: MUSIC_FONT }}>{VALUE_SYMBOLS[option]}</span>
                <span className="absolute -right-2 -top-2 hidden text-[8px] font-semibold text-muted-foreground sm:inline">
                  {VALUE_KEYS[option]}
                </span>
              </span>
            </ToolButton>
          ))}
          <ToolButton active={dotted} title={`${labels.dot} · .`} onClick={onToggleDot}>
            <span className="text-lg leading-none">·</span>
          </ToolButton>
        </ToolGroup>

        <ToolGroup label={labels.accidental}>
          {(
            [
              { id: "natural", glyph: "♮" },
              { id: "sharp", glyph: "♯" },
              { id: "flat", glyph: "♭" },
            ] as const
          ).map((option) => (
            <ToolButton
              key={option.id}
              active={accidental === option.id}
              title={labels.accidentals[option.id]}
              onClick={() => onAccidentalChange(option.id)}
              disabled={mode === "rest"}
            >
              <span style={{ fontFamily: MUSIC_FONT }}>{option.glyph}</span>
            </ToolButton>
          ))}
        </ToolGroup>

        <ToolGroup label={labels.chordMode}>
          <ToolButton
            active={chordMode}
            title={labels.chordModeHint}
            onClick={onToggleChord}
            disabled={mode === "rest"}
          >
            <Plus className="h-4 w-4" />
          </ToolButton>
        </ToolGroup>

        <ToolGroup label={labels.history}>
          <ToolButton title={`${labels.undo} · Ctrl+Z`} onClick={onUndo} disabled={!canUndo}>
            <Undo2 className="h-4 w-4" />
          </ToolButton>
          <ToolButton title={`${labels.redo} · Ctrl+Y`} onClick={onRedo} disabled={!canRedo}>
            <Redo2 className="h-4 w-4" />
          </ToolButton>
          <ToolButton
            title={`${labels.deleteEvent} · Del`}
            onClick={onDelete}
            disabled={!patchable}
          >
            <Trash2 className="h-4 w-4" />
          </ToolButton>
        </ToolGroup>

        <ToolGroup label={labels.measure}>
          <ToolButton title={labels.clearMeasure} onClick={onClearMeasure}>
            <span className="text-xs font-semibold">{labels.clearShort}</span>
          </ToolButton>
        </ToolGroup>
      </div>

      <div className="h-px bg-border" />

      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <ToolGroup label={labels.key}>
          <select
            value={doc.key}
            aria-label={labels.key}
            onChange={(e) => onKeyChange(e.target.value as KeyName)}
            className="h-9 rounded-lg border bg-background px-2 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {KEY_NAMES.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </ToolGroup>

        <ToolGroup label={labels.time}>
          <select
            value={`${doc.time.beats}/${doc.time.unit}`}
            aria-label={labels.time}
            onChange={(e) => {
              const [beats, unit] = e.target.value.split("/").map(Number);
              onTimeChange({ beats: beats ?? 4, unit: unit ?? 4 });
            }}
            className="h-9 rounded-lg border bg-background px-2 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {TIME_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </ToolGroup>

        <ToolGroup label={labels.tempo}>
          <input
            type="number"
            min={MIN_TEMPO}
            max={MAX_TEMPO}
            value={tempoDraft}
            aria-label={labels.tempo}
            onChange={(e) => onTempoDraft(e.target.value)}
            onBlur={onTempoCommit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-9 w-20 rounded-lg border bg-background px-2 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          />
        </ToolGroup>

        <ToolGroup label={labels.measureCount(doc.measures.length)}>
          <ToolButton
            title={labels.addMeasure}
            onClick={onAddMeasure}
            disabled={doc.measures.length >= MAX_MEASURES}
          >
            <Plus className="h-4 w-4" />
          </ToolButton>
          <ToolButton
            title={labels.removeMeasure}
            onClick={onRemoveMeasure}
            disabled={doc.measures.length <= 1}
          >
            <Minus className="h-4 w-4" />
          </ToolButton>
          <span className="self-center text-[11px] text-muted-foreground">
            {labels.measureLimit(MAX_MEASURES)}
          </span>
        </ToolGroup>

        {instrument === "guitar" && (
          <ToolGroup label={labels.fret}>
            <ToolButton
              title={labels.fret}
              onClick={() => onFretChange(Math.max(0, fret - 1))}
              disabled={fret <= 0}
            >
              <Minus className="h-4 w-4" />
            </ToolButton>
            <span className="flex h-9 min-w-9 items-center justify-center rounded-lg border bg-background px-2 text-sm font-semibold tabular-nums">
              {fret}
            </span>
            <ToolButton
              title={labels.fret}
              onClick={() => onFretChange(Math.min(MAX_FRET, fret + 1))}
              disabled={fret >= MAX_FRET}
            >
              <Plus className="h-4 w-4" />
            </ToolButton>
          </ToolGroup>
        )}

        <div className="ml-auto flex items-end gap-2">
          <span className="pb-2 text-xs tabular-nums text-muted-foreground">
            {labels.cursorPosition(cursor.measureIndex + 1, doc.measures.length)}
          </span>
          <div className="relative">
            <ToolButton
              active={helpOpen}
              title={labels.shortcuts.title}
              onClick={onToggleHelp}
              expanded={helpOpen}
            >
              <HelpCircle className="h-4 w-4" />
            </ToolButton>
            {helpOpen && <ShortcutCard labels={labels} onClose={onToggleHelp} />}
          </div>
        </div>
      </div>

      <div className="h-px bg-border" />

      <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {labels.selectedNote}
        </span>

        {!patchable && <span className="text-xs text-muted-foreground">{labels.noSelection}</span>}

        {patchable && !hasPitches && (
          <span className="rounded-full border bg-secondary px-2 py-0.5 text-xs font-medium">
            {labels.restMode} · {labels.durations[selected.value]}
          </span>
        )}

        {hasPitches && (
          <>
            <ul className="flex flex-wrap items-center gap-1.5">
              {selected.notes.map((note) => (
                <li key={note.pitch}>
                  <span className="inline-flex items-center gap-1 rounded-full border bg-secondary px-2 py-0.5 text-xs font-semibold">
                    {displayPitch(note.pitch)}
                    <button
                      type="button"
                      title={labels.removePitch(note.pitch)}
                      aria-label={labels.removePitch(note.pitch)}
                      onClick={() => onRemovePitch(note.pitch)}
                      className="-mr-1 flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex items-center gap-1">
              <ToolButton title={`${labels.transposeDown} · ↓`} onClick={() => onTranspose(-1)}>
                <span className="text-sm leading-none">♭↓</span>
              </ToolButton>
              <ToolButton title={`${labels.transposeUp} · ↑`} onClick={() => onTranspose(1)}>
                <span className="text-sm leading-none">♯↑</span>
              </ToolButton>
              <ToolButton title={`${labels.octaveDown} · Shift+↓`} onClick={() => onTranspose(-7)}>
                <span className="text-sm leading-none">−8</span>
              </ToolButton>
              <ToolButton title={`${labels.octaveUp} · Shift+↑`} onClick={() => onTranspose(7)}>
                <span className="text-sm leading-none">+8</span>
              </ToolButton>
              <ToolButton title={labels.sharpen} onClick={() => onApplyAccidental("sharp")}>
                <span style={{ fontFamily: MUSIC_FONT }}>♯</span>
              </ToolButton>
              <ToolButton title={labels.flatten} onClick={() => onApplyAccidental("flat")}>
                <span style={{ fontFamily: MUSIC_FONT }}>♭</span>
              </ToolButton>
              <ToolButton title={labels.deleteEvent} onClick={onDelete}>
                <Trash2 className="h-4 w-4" />
              </ToolButton>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function ShortcutCard({
  labels,
  onClose,
}: {
  labels: Translation["scores"]["editor"];
  onClose: () => void;
}) {
  const s = labels.shortcuts;
  return (
    <div
      role="dialog"
      aria-label={s.title}
      className="absolute right-0 top-11 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{s.title}</span>
        <button
          type="button"
          onClick={onClose}
          title={s.close}
          aria-label={s.close}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
        <ShortcutRow keys={s.noteKeys} text={s.noteKeysHint} wide />
        <ShortcutRow keys="1 – 5" text={s.durations} />
        <ShortcutRow keys="." text={s.dot} />
        <ShortcutRow keys="N / R" text={s.modes} />
        <ShortcutRow keys="↑ ↓" text={s.transpose} />
        <ShortcutRow keys="Shift + ↑ ↓" text={s.transposeOctave} />
        <ShortcutRow keys="← →" text={s.moveCursor} />
        <ShortcutRow keys="Z / X" text={s.octaveShift} />
        <ShortcutRow keys="Del" text={s.delete} />
        <ShortcutRow keys="Esc" text={s.deselect} />
        <ShortcutRow keys="Space" text={s.play} />
        <ShortcutRow keys="Ctrl + S" text={s.save} />
        <ShortcutRow keys="Ctrl + Z" text={s.undo} />
      </dl>
    </div>
  );
}

function ShortcutRow({ keys, text, wide = false }: { keys: string; text: string; wide?: boolean }) {
  return (
    <>
      <dt>
        <kbd className="whitespace-nowrap rounded border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold">
          {keys}
        </kbd>
      </dt>
      <dd className={wide ? "text-[11px] text-muted-foreground" : "text-muted-foreground"}>
        {text}
      </dd>
    </>
  );
}

function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

function ToolButton({
  active = false,
  title,
  onClick,
  disabled = false,
  expanded,
  children,
}: {
  active?: boolean;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  expanded?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      aria-expanded={expanded}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-35 ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background text-foreground hover:bg-secondary"
      }`}
    >
      {children}
    </button>
  );
}
