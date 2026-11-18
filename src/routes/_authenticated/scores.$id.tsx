import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, Check, Download, FileDown, Pencil, Play, Save, Square, X } from "lucide-react";
import { getScore, renameScore, saveScoreDocument } from "@/lib/scores";
import {
  durationBeats,
  midiToPitch,
  parsePitch,
  tabToPitch,
  transposePitch,
  pitchToTab,
  withAccidental,
} from "@/lib/music/theory";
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
  removePitchFromEvent,
  scoreDurationSeconds,
} from "@/lib/music/score";
import {
  advanceCursor,
  clampCursor,
  cursorForEvent,
  eventStartBeat,
  retreatCursor,
  type ScoreCursor,
} from "@/lib/music/cursor";
import type {
  Accidental,
  Instrument,
  NoteValue,
  ScoreDocument,
  ScoreEvent,
} from "@/lib/music/types";
import { isPlaybackSupported, playScore, type PlaybackHandle } from "@/lib/music/playback";
import { scoreToMidi } from "@/lib/music/midi";
import { exportScorePdf } from "@/lib/music/pdf";
import { downloadBlob, downloadFileName } from "@/lib/download";
import { ScoreSheet } from "@/components/score/ScoreSheet";
import { EditorToolbar, type EditorMode } from "@/components/score/EditorToolbar";
import { PianoKeyboard } from "@/components/score/PianoKeyboard";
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

/** Computer-keyboard keys mapped to semitone offsets from the keyboard's C. */
const NOTE_KEY_OFFSETS: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
};

const DURATION_KEYS: Record<string, NoteValue> = {
  "1": "whole",
  "2": "half",
  "3": "quarter",
  "4": "eighth",
  "5": "sixteenth",
};

const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db"]);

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

  const [mode, setMode] = useState<EditorMode>("note");
  const [value, setValue] = useState<NoteValue>("quarter");
  const [dotted, setDotted] = useState(false);
  const [accidental, setAccidental] = useState<Accidental>("natural");
  const [chordMode, setChordMode] = useState(false);
  const [fret, setFret] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<ScoreCursor>({ measureIndex: 0, beat: 0 });
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const [previewPitch, setPreviewPitch] = useState<string | null>(null);
  const [keyboardOctave, setKeyboardOctave] = useState(2);
  const [helpOpen, setHelpOpen] = useState(false);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [tempoDraft, setTempoDraft] = useState("100");
  const [exportingPdf, setExportingPdf] = useState(false);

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
  const printRef = useRef<HTMLDivElement | null>(null);

  // Seed the editor once per score id; background refetches must not wipe edits.
  useEffect(() => {
    const score = query.data;
    if (!score || loadedIdRef.current === score.id) return;
    loadedIdRef.current = score.id;
    setDoc(score.document);
    setName(score.name);
    setInstrument(score.instrument);
    setTempoDraft(String(score.document.tempo));
    setCursor({ measureIndex: 0, beat: 0 });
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
    setCursor((current) => clampCursor(previous, current));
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
    setCursor((current) => clampCursor(next, current));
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
    const nextCursor = cursorForEvent(docRef.current, eventId);
    if (nextCursor) setCursor(nextCursor);
  }

  /** Moves the cursor behind the event that was just inserted. */
  function placeCursorAfter(next: ScoreDocument, eventId: string) {
    const found = findEvent(next, eventId);
    if (!found) return;
    const measure = next.measures[found.measureIndex];
    const eventIndex = measure?.events.findIndex((event) => event.id === eventId) ?? -1;
    if (!measure || eventIndex === -1) return;
    const start = eventStartBeat(measure, eventIndex);
    setCursor({
      measureIndex: found.measureIndex,
      beat: start + durationBeats(found.event.value, found.event.dotted),
    });
  }

  function insertRest(measureIndex: number, atBeat: number) {
    const event = emptyEvent(value);
    event.dotted = dotted;
    const next = insertEvent(docRef.current, measureIndex, event, atBeat);
    commit(next);
    setSelectedId(event.id);
    placeCursorAfter(next, event.id);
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
    const next = insertEvent(docRef.current, measureIndex, event, atBeat);
    commit(next);
    setSelectedId(event.id);
    placeCursorAfter(next, event.id);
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
    const next = insertEvent(docRef.current, measureIndex, event, atBeat);
    commit(next);
    setSelectedId(event.id);
    placeCursorAfter(next, event.id);
  }

  /** Piano key press: insert at the cursor (or join the selected chord). */
  function addKeyboardNote(pitch: string) {
    if (mode === "rest") return;
    const current = cursorRef.current;
    addStaffNote(current.measureIndex, pitch, current.beat);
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
      ...note,
      pitch: withAccidental(note.pitch, next),
    }));
    commit(patchEvent(docRef.current, selectedId, { notes }));
  }

  function applyAccidentalToSelected(next: Accidental) {
    changeAccidental(next);
  }

  function transposeSelected(steps: number) {
    if (!selectedId) return;
    const found = findEvent(docRef.current, selectedId);
    if (!found) return;
    const notes = found.event.notes.map((note) => {
      const moved = transposePitch(note.pitch, steps);
      if (!moved) return note;
      if (instrument === "guitar") {
        const tab = pitchToTab(moved);
        return tab ? { pitch: moved, tab } : { pitch: moved };
      }
      return { pitch: moved };
    });
    commit(patchEvent(docRef.current, selectedId, { notes }));
  }

  function removePitch(pitch: string) {
    if (!selectedId) return;
    commit(removePitchFromEvent(docRef.current, selectedId, pitch));
  }

  function deleteSelected() {
    if (!selectedId) return;
    const next = removeEvent(docRef.current, selectedId);
    commit(next);
    setSelectedId(null);
    setCursor((current) => clampCursor(next, current));
  }

  function clearMeasure() {
    const current = docRef.current;
    const measureIndex = cursorRef.current.measureIndex;
    const measure = current.measures[measureIndex];
    if (!measure || measure.events.length === 0) return;
    const next: ScoreDocument = {
      ...current,
      measures: current.measures.map((item, index) =>
        index === measureIndex ? { ...item, events: [] } : item,
      ),
    };
    commit(next);
    setSelectedId(null);
    setCursor((cursorNow) => clampCursor(next, { ...cursorNow, beat: 0 }));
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
    const next = removeLastMeasure(current);
    commit(next);
    setCursor((currentCursor) => clampCursor(next, currentCursor));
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

  function shiftKeyboardOctave(delta: number) {
    setKeyboardOctave((current) => Math.min(6, Math.max(-1, current + delta)));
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

  function downloadMidi() {
    const bytes = scoreToMidi(docRef.current, instrument);
    downloadBlob(bytes, downloadFileName(name || "score", "mid"), "audio/midi");
  }

  async function downloadPdf() {
    if (!printRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      const blob = await exportScorePdf(printRef.current, { title: name || "Score" });
      downloadBlob(blob, downloadFileName(name || "score", "pdf"), "application/pdf");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setExportingPdf(false);
    }
  }

  // Keyboard shortcuts: save, undo/redo, delete, cursor, piano keys, note length.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (typing) return;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (modifier && key === "s") {
        event.preventDefault();
        if (dirtyRef.current) void save(docRef.current);
        return;
      }
      if (modifier && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (modifier && key === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (modifier) return;

      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedId) {
          event.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        setHelpOpen(false);
        return;
      }
      if (event.key === " " && target?.tagName !== "BUTTON") {
        event.preventDefault();
        togglePlayback();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setCursor((current) => retreatCursor(docRef.current, current));
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setCursor((current) => advanceCursor(docRef.current, current));
        return;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (!selectedId) return;
        event.preventDefault();
        const direction = event.key === "ArrowUp" ? 1 : -1;
        transposeSelected(direction * (event.shiftKey ? 7 : 1));
        return;
      }
      if (DURATION_KEYS[key]) {
        event.preventDefault();
        changeValue(DURATION_KEYS[key]!);
        return;
      }
      if (key === ".") {
        event.preventDefault();
        toggleDotted();
        return;
      }
      if (key === "n") {
        setMode("note");
        return;
      }
      if (key === "r") {
        setMode("rest");
        return;
      }
      if (instrument === "piano" && (key === "z" || key === "x")) {
        event.preventDefault();
        shiftKeyboardOctave(key === "z" ? -1 : 1);
        return;
      }
      if (instrument === "piano" && mode === "note" && NOTE_KEY_OFFSETS[key] !== undefined) {
        event.preventDefault();
        const semitone = NOTE_KEY_OFFSETS[key]!;
        const midi = (keyboardOctave + 1) * 12 + semitone;
        addKeyboardNote(midiToPitch(midi, FLAT_KEYS.has(docRef.current.key) ? "flat" : "sharp"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // The handler intentionally re-registers on every change so closures stay fresh.
  });

  const hasEvents = useMemo(
    () => doc.measures.some((measure) => measure.events.length > 0),
    [doc.measures],
  );
  const overfull = useMemo(
    () => doc.measures.some((_measure, index) => isOverfull(doc, index)),
    [doc],
  );
  const selectedEvent = useMemo(
    () => (selectedId ? (findEvent(doc, selectedId)?.event ?? null) : null),
    [doc, selectedId],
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

  const preferFlat = FLAT_KEYS.has(doc.key);
  const rangeFrom = `C${keyboardOctave}`;
  const rangeTo = `C${keyboardOctave + 4}`;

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
            <button
              type="button"
              onClick={downloadMidi}
              disabled={!hasEvents}
              title={s.downloadMidi}
              aria-label={s.downloadMidi}
              className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void downloadPdf()}
              disabled={!hasEvents || exportingPdf}
              title={s.downloadPdf}
              aria-label={s.downloadPdf}
              className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary disabled:opacity-40"
            >
              <FileDown className="h-4 w-4" />
            </button>
            <ThemeToggle />
            <MailButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
        <EditorToolbar
          labels={s}
          doc={doc}
          instrument={instrument}
          mode={mode}
          value={value}
          dotted={dotted}
          accidental={accidental}
          chordMode={chordMode}
          fret={fret}
          tempoDraft={tempoDraft}
          selected={selectedEvent}
          cursor={cursor}
          canUndo={historyState.canUndo}
          canRedo={historyState.canRedo}
          helpOpen={helpOpen}
          onModeChange={setMode}
          onValueChange={changeValue}
          onToggleDot={toggleDotted}
          onAccidentalChange={changeAccidental}
          onToggleChord={() => setChordMode((current) => !current)}
          onFretChange={setFret}
          onUndo={undo}
          onRedo={redo}
          onDelete={deleteSelected}
          onClearMeasure={clearMeasure}
          onKeyChange={(key) => commit({ ...docRef.current, key })}
          onTimeChange={(time) => commit({ ...docRef.current, time })}
          onTempoDraft={setTempoDraft}
          onTempoCommit={changeTempo}
          onAddMeasure={addNewMeasure}
          onRemoveMeasure={removeFinalMeasure}
          onRemovePitch={removePitch}
          onTranspose={transposeSelected}
          onApplyAccidental={applyAccidentalToSelected}
          onToggleHelp={() => setHelpOpen((current) => !current)}
        />

        {!hasEvents && (
          <p className="rounded-xl border border-dashed bg-secondary/40 px-4 py-3 text-sm text-muted-foreground">
            {s.emptyHint}
          </p>
        )}

        <div ref={printRef}>
          <ScoreSheet
            document={doc}
            instrument={instrument}
            selectedEventId={selectedId}
            activeEventId={activeId}
            cursor={cursor}
            previewPitch={previewPitch}
            onSelect={selectEvent}
            onStaffClick={addStaffNote}
            onTabClick={addTabNote}
          />
        </div>

        {instrument === "piano" && (
          <PianoKeyboard
            startOctave={keyboardOctave}
            octaves={4}
            activePitches={selectedEvent?.notes.map((note) => note.pitch) ?? []}
            previewPitch={previewPitch}
            preferFlat={preferFlat}
            disabled={mode === "rest"}
            label={s.keyboard.label}
            hint={s.keyboard.hint}
            rangeLabel={s.keyboard.range(rangeFrom, rangeTo)}
            octaveDownLabel={s.keyboard.octaveDown}
            octaveUpLabel={s.keyboard.octaveUp}
            canShiftDown={keyboardOctave > -1}
            canShiftUp={keyboardOctave < 6}
            onPitch={addKeyboardNote}
            onHover={setPreviewPitch}
            onShiftOctave={shiftKeyboardOctave}
          />
        )}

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
