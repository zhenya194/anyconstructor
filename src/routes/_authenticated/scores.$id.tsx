import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Minus,
  Pencil,
  Play,
  Plus,
  Redo2,
  Save,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { getScore, renameScore, saveScoreDocument } from "@/lib/scores";
import { MAX_FRET, parsePitch, tabToPitch, withAccidental } from "@/lib/music/theory";
import {
  MAX_MEASURES,
  addMeasure,
  addPitchToEvent,
  emptyEvent,
  emptyScoreDocument,
  findEvent,
  insertEvent,
  isOverfull,
  patchEvent,
  removeEvent,
  removeLastMeasure,
  scoreDurationSeconds,
} from "@/lib/music/score";
import type {
  Accidental,
  Instrument,
  NoteValue,
  ScoreDocument,
  ScoreEvent,
} from "@/lib/music/types";
import { isPlaybackSupported, playScore, type PlaybackHandle } from "@/lib/music/playback";
import { ScoreSheet } from "@/components/score/ScoreSheet";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { localizeServerError, useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/scores/$id")({
  head: () => ({
    meta: [
      { title: "Sheet music — BotForge" },
      { property: "og:title", content: "Sheet music — BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ScoreEditor,
});

const MUSIC_FONT = "'Noto Music', 'Segoe UI Symbol', serif";
const VALUE_SYMBOLS: Record<NoteValue, string> = {
  whole: "𝅝",
  half: "𝅗𝅥",
  quarter: "♩",
  eighth: "♪",
  sixteenth: "𝅘𝅥𝅯",
};
const TIME_OPTIONS = ["2/4", "3/4", "4/4", "6/8"] as const;
const KEY_OPTIONS = ["C", "G", "D", "A", "E", "B", "F", "Bb", "Eb", "Ab", "Db"] as const;

type Mode = "note" | "rest";

function ScoreEditor() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const s = t.scores.editor;

  const query = useQuery({
    queryKey: ["score", id],
    queryFn: () => getScore({ data: { id } }),
  });

  const [doc, setDoc] = useState<ScoreDocument>(() => emptyScoreDocument());
  const [name, setName] = useState("");
  const [instrument, setInstrument] = useState<Instrument>("piano");
  const [loaded, setLoaded] = useState(false);
  const loadedIdRef = useRef<string | null>(null);

  const [mode, setMode] = useState<Mode>("note");
  const [value, setValue] = useState<NoteValue>("quarter");
  const [dotted, setDotted] = useState(false);
  const [accidental, setAccidental] = useState<Accidental>("natural");
  const [chordMode, setChordMode] = useState(false);
  const [fret, setFret] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [tempoDraft, setTempoDraft] = useState("100");

  const [renaming, setRenaming] = useState(false);
  const [nameValue, setNameValue] = useState("");

  const [playing, setPlaying] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const playHandleRef = useRef<PlaybackHandle | null>(null);
  const playStopTimerRef = useRef<number | null>(null);

  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const pastRef = useRef<ScoreDocument[]>([]);
  const futureRef = useRef<ScoreDocument[]>([]);

  const docRef = useRef(doc);
  docRef.current = doc;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Seed the editor once per score id; background refetches must not wipe edits.
  useEffect(() => {
    const score = query.data;
    if (!score || loadedIdRef.current === score.id) return;
    loadedIdRef.current = score.id;
    setDoc(score.document);
    setName(score.name);
    setInstrument(score.instrument);
    setTempoDraft(String(score.document.tempo));
    setDirty(false);
    setSavedOnce(false);
    pastRef.current = [];
    futureRef.current = [];
    setHistoryState({ canUndo: false, canRedo: false });
    setLoaded(true);
  }, [query.data]);

  useEffect(() => {
    setTempoDraft(String(doc.tempo));
  }, [doc.tempo]);

  function refreshHistory() {
    setHistoryState({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }

  function commit(next: ScoreDocument) {
    if (next === docRef.current) return;
    pastRef.current.push(docRef.current);
    if (pastRef.current.length > 120) pastRef.current.shift();
    futureRef.current = [];
    docRef.current = next;
    setDoc(next);
    setDirty(true);
    setSavedOnce(false);
    refreshHistory();
  }

  function undo() {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(docRef.current);
    docRef.current = previous;
    setDoc(previous);
    setDirty(true);
    setSavedOnce(false);
    refreshHistory();
  }

  function redo() {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(docRef.current);
    docRef.current = next;
    setDoc(next);
    setDirty(true);
    setSavedOnce(false);
    refreshHistory();
  }

  async function save(nextDoc: ScoreDocument): Promise<void> {
    setSaving(true);
    try {
      await saveScoreDocument({ data: { id, document: nextDoc } });
      if (docRef.current === nextDoc) {
        setDirty(false);
        setSavedOnce(true);
      }
    } catch (error) {
      toast.error(localizeServerError(error, t));
    } finally {
      setSaving(false);
    }
  }

  // Debounced autosave.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      void save(docRef.current);
    }, 900);
    return () => window.clearTimeout(timer);
    // `save` is stable enough: it only depends on the score id and translations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, dirty]);

  // Warn before leaving with unsaved edits and flush when the tab is hidden.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        void save(docRef.current);
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  useEffect(() => {
    return () => {
      playHandleRef.current?.stop();
      if (playStopTimerRef.current) window.clearTimeout(playStopTimerRef.current);
    };
  }, []);

  const rename = useMutation({
    mutationFn: (nextName: string) => renameScore({ data: { id, name: nextName } }),
    onSuccess: (_result, nextName) => {
      setName(nextName);
      setRenaming(false);
      toast.success(t.scores.renamed);
      qc.invalidateQueries({ queryKey: ["scores"] });
    },
    onError: (error) => toast.error(localizeServerError(error, t)),
  });

  function submitRename(e: FormEvent) {
    e.preventDefault();
    const nextName = nameValue.trim();
    if (!nextName || rename.isPending) return;
    rename.mutate(nextName);
  }

  function startRename() {
    setNameValue(name);
    setRenaming(true);
  }

  function selectEvent(eventId: string) {
    setSelectedId(eventId);
    const found = findEvent(docRef.current, eventId);
    if (!found) return;
    setValue(found.event.value);
    setDotted(found.event.dotted);
    const only = found.event.notes.length === 1 ? found.event.notes[0] : null;
    if (only) {
      const parsed = parsePitch(only.pitch);
      setAccidental(
        parsed && parsed.alter > 0 ? "sharp" : parsed && parsed.alter < 0 ? "flat" : "natural",
      );
    }
  }

  function insertRest(measureIndex: number, atBeat: number) {
    const event = emptyEvent(value);
    event.dotted = dotted;
    commit(insertEvent(docRef.current, measureIndex, event, atBeat));
    setSelectedId(event.id);
  }

  function addStaffNote(measureIndex: number, pitch: string, atBeat: number) {
    if (mode === "rest") {
      insertRest(measureIndex, atBeat);
      return;
    }
    const nextPitch = withAccidental(pitch, accidental);
    if (chordMode && selectedId && findEvent(docRef.current, selectedId)) {
      commit(addPitchToEvent(docRef.current, selectedId, nextPitch));
      return;
    }
    const event: ScoreEvent = {
      id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      notes: [{ pitch: nextPitch }],
      value,
      dotted,
    };
    commit(insertEvent(docRef.current, measureIndex, event, atBeat));
    setSelectedId(event.id);
  }

  function addTabNote(measureIndex: number, guitarString: number, atBeat: number) {
    if (mode === "rest") {
      insertRest(measureIndex, atBeat);
      return;
    }
    const pitch = tabToPitch(guitarString, fret);
    if (!pitch) return;
    if (chordMode && selectedId && findEvent(docRef.current, selectedId)) {
      commit(addPitchToEvent(docRef.current, selectedId, pitch, { string: guitarString, fret }));
      return;
    }
    const event: ScoreEvent = {
      id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      notes: [{ pitch, tab: { string: guitarString, fret } }],
      value,
      dotted,
    };
    commit(insertEvent(docRef.current, measureIndex, event, atBeat));
    setSelectedId(event.id);
  }

  function changeValue(next: NoteValue) {
    setValue(next);
    if (selectedId) commit(patchEvent(docRef.current, selectedId, { value: next }));
  }

  function toggleDotted() {
    const next = !dotted;
    setDotted(next);
    if (selectedId) commit(patchEvent(docRef.current, selectedId, { dotted: next }));
  }

  function changeAccidental(next: Accidental) {
    setAccidental(next);
    if (!selectedId) return;
    const found = findEvent(docRef.current, selectedId);
    if (!found || found.event.notes.length === 0) return;
    const notes = found.event.notes.map((note) => ({
      pitch: withAccidental(note.pitch, next),
    }));
    commit(patchEvent(docRef.current, selectedId, { notes }));
  }

  function deleteSelected() {
    if (!selectedId) return;
    commit(removeEvent(docRef.current, selectedId));
    setSelectedId(null);
  }

  function addNewMeasure() {
    if (docRef.current.measures.length >= MAX_MEASURES) return;
    commit(addMeasure(docRef.current));
  }

  function removeFinalMeasure() {
    const current = docRef.current;
    if (current.measures.length <= 1) return;
    const last = current.measures[current.measures.length - 1];
    if (last && last.events.length > 0) {
      toast.error(s.lastMeasureNotEmpty);
      return;
    }
    commit(removeLastMeasure(current));
  }

  function changeTempo() {
    const parsed = Number(tempoDraft);
    if (!Number.isFinite(parsed)) {
      setTempoDraft(String(docRef.current.tempo));
      return;
    }
    const tempo = Math.min(300, Math.max(20, Math.round(parsed)));
    setTempoDraft(String(tempo));
    if (tempo !== docRef.current.tempo) commit({ ...docRef.current, tempo });
  }

  function stopPlayback() {
    playHandleRef.current?.stop();
    playHandleRef.current = null;
    if (playStopTimerRef.current) {
      window.clearTimeout(playStopTimerRef.current);
      playStopTimerRef.current = null;
    }
    setPlaying(false);
    setActiveId(null);
  }

  function togglePlayback() {
    if (playing) {
      stopPlayback();
      return;
    }
    if (!hasEvents) return;
    if (!isPlaybackSupported()) {
      toast.error(s.playbackUnavailable);
      return;
    }
    const handle = playScore(docRef.current, instrument, setActiveId);
    if (!handle) {
      toast.error(s.playbackUnavailable);
      return;
    }
    playHandleRef.current = handle;
    setPlaying(true);
    const total = scoreDurationSeconds(docRef.current);
    playStopTimerRef.current = window.setTimeout(() => stopPlayback(), total * 1000 + 700);
  }

  // Keyboard shortcuts: save, undo/redo, delete the selected note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirtyRef.current) void save(docRef.current);
        return;
      }
      if (modifier && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (modifier && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (!typing && (event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const hasEvents = useMemo(
    () => doc.measures.some((measure) => measure.events.length > 0),
    [doc.measures],
  );
  const overfull = useMemo(
    () => doc.measures.some((_measure, index) => isOverfull(doc, index)),
    [doc],
  );

  if (query.isLoading) {
    return <ScoreMessage title={s.loading} />;
  }
  if (!query.data) {
    return (
      <ScoreMessage title={s.notFound} hint={s.notFoundHint}>
        <Link
          to="/dashboard"
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          {s.backToProjects}
        </Link>
      </ScoreMessage>
    );
  }
  if (!loaded) return <ScoreMessage title={s.loading} />;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Link to="/" className="font-display text-lg font-bold">
              Bot<span className="text-primary">Forge</span>
            </Link>
            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" />
              {s.back}
            </Link>
            {renaming ? (
              <form onSubmit={submitRename} className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={nameValue}
                  onChange={(e) => setNameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(false);
                  }}
                  maxLength={80}
                  aria-label={s.rename}
                  className="w-52 rounded-lg border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={rename.isPending || !nameValue.trim()}
                  title={s.renameSave}
                  aria-label={s.renameSave}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-primary hover:bg-secondary disabled:opacity-40"
                >
                  <Check className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  title={s.renameCancel}
                  aria-label={s.renameCancel}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <div className="flex min-w-0 items-center gap-1.5">
                <h1 className="truncate text-lg font-semibold">{name}</h1>
                <button
                  type="button"
                  onClick={startRename}
                  title={s.rename}
                  aria-label={s.rename}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${
                    instrument === "guitar"
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {instrument === "guitar" ? t.scores.guitar : t.scores.piano}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {saving ? s.saving : dirty ? s.unsaved : savedOnce ? s.saved : ""}
            </span>
            <button
              type="button"
              onClick={() => void save(docRef.current)}
              disabled={!dirty || saving}
              className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold hover:bg-secondary disabled:opacity-40"
            >
              <Save className="h-4 w-4" />
              {s.save}
            </button>
            <button
              type="button"
              onClick={togglePlayback}
              disabled={!hasEvents}
              className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {playing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? s.stop : s.play}
            </button>
            <ThemeToggle />
            <MailButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
        <div className="rounded-2xl border bg-card p-3">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <ToolGroup label={s.mode}>
              <ToolButton active={mode === "note"} onClick={() => setMode("note")}>
                {s.noteMode}
              </ToolButton>
              <ToolButton active={mode === "rest"} onClick={() => setMode("rest")}>
                {s.restMode}
              </ToolButton>
            </ToolGroup>

            <ToolGroup label={s.duration}>
              {(["whole", "half", "quarter", "eighth", "sixteenth"] as const).map((option) => (
                <ToolButton
                  key={option}
                  active={value === option}
                  title={s.durations[option]}
                  onClick={() => changeValue(option)}
                  mono
                >
                  {VALUE_SYMBOLS[option]}
                </ToolButton>
              ))}
              <ToolButton active={dotted} title={s.dot} onClick={toggleDotted}>
                ·
              </ToolButton>
            </ToolGroup>

            <ToolGroup label={s.accidental}>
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
                  title={s.accidentals[option.id]}
                  onClick={() => changeAccidental(option.id)}
                  mono
                  disabled={mode === "rest"}
                >
                  {option.glyph}
                </ToolButton>
              ))}
            </ToolGroup>

            <ToolGroup label={s.chordMode}>
              <ToolButton
                active={chordMode}
                title={s.chordModeHint}
                onClick={() => setChordMode((current) => !current)}
                disabled={mode === "rest"}
              >
                +
              </ToolButton>
              <ToolButton title={s.deleteEvent} onClick={deleteSelected} disabled={!selectedId}>
                <Trash2 className="h-4 w-4" />
              </ToolButton>
              <ToolButton title={s.undo} onClick={undo} disabled={!historyState.canUndo}>
                <Undo2 className="h-4 w-4" />
              </ToolButton>
              <ToolButton title={s.redo} onClick={redo} disabled={!historyState.canRedo}>
                <Redo2 className="h-4 w-4" />
              </ToolButton>
            </ToolGroup>

            <ToolGroup label={s.key}>
              <select
                value={doc.key}
                onChange={(e) =>
                  commit({ ...docRef.current, key: e.target.value as ScoreDocument["key"] })
                }
                className="rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
              >
                {KEY_OPTIONS.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </ToolGroup>

            <ToolGroup label={s.time}>
              <select
                value={`${doc.time.beats}/${doc.time.unit}`}
                onChange={(e) => {
                  const [beats, unit] = e.target.value.split("/").map(Number);
                  commit({
                    ...docRef.current,
                    time: { beats: beats ?? 4, unit: unit ?? 4 },
                  });
                }}
                className="rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
              >
                {TIME_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </ToolGroup>

            <ToolGroup label={s.tempo}>
              <input
                type="number"
                min={20}
                max={300}
                value={tempoDraft}
                onChange={(e) => setTempoDraft(e.target.value)}
                onBlur={changeTempo}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.currentTarget.blur();
                  }
                }}
                className="w-20 rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
              />
            </ToolGroup>

            {instrument === "guitar" && (
              <ToolGroup label={s.fret}>
                <ToolButton
                  title={s.fret}
                  onClick={() => setFret((current) => Math.max(0, current - 1))}
                  disabled={fret <= 0}
                >
                  <Minus className="h-4 w-4" />
                </ToolButton>
                <span className="flex h-9 min-w-9 items-center justify-center rounded-lg border bg-background px-2 text-sm font-semibold">
                  {fret}
                </span>
                <ToolButton
                  title={s.fret}
                  onClick={() => setFret((current) => Math.min(MAX_FRET, current + 1))}
                  disabled={fret >= MAX_FRET}
                >
                  <Plus className="h-4 w-4" />
                </ToolButton>
              </ToolGroup>
            )}

            <ToolGroup label={s.measureCount(doc.measures.length)}>
              <ToolButton
                title={s.addMeasure}
                onClick={addNewMeasure}
                disabled={doc.measures.length >= MAX_MEASURES}
              >
                <Plus className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                title={s.removeMeasure}
                onClick={removeFinalMeasure}
                disabled={doc.measures.length <= 1}
              >
                <Minus className="h-4 w-4" />
              </ToolButton>
              <span className="text-xs text-muted-foreground">{s.measureLimit(MAX_MEASURES)}</span>
            </ToolGroup>
          </div>
        </div>

        {!hasEvents && (
          <p className="rounded-xl border border-dashed bg-secondary/40 px-4 py-3 text-sm text-muted-foreground">
            {s.emptyHint}
          </p>
        )}

        <ScoreSheet
          document={doc}
          instrument={instrument}
          selectedEventId={selectedId}
          activeEventId={activeId}
          onSelect={selectEvent}
          onStaffClick={addStaffNote}
          onTabClick={addTabNote}
        />

        <div className="space-y-1 px-1 text-xs text-muted-foreground">
          <p>{instrument === "guitar" ? s.guitarHint : s.hint}</p>
          {overfull && (
            <p className="font-medium text-amber-600 dark:text-amber-400">{s.overfull}</p>
          )}
        </div>
      </main>
    </div>
  );
}

function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}

function ToolButton({
  active = false,
  title,
  onClick,
  disabled = false,
  mono = false,
  children,
}: {
  active?: boolean;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      style={mono ? { fontFamily: MUSIC_FONT } : undefined}
      className={`flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-semibold transition-colors disabled:opacity-35 ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background text-foreground hover:bg-secondary"
      }`}
    >
      {children}
    </button>
  );
}

function ScoreMessage({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        {children}
      </div>
    </div>
  );
}
