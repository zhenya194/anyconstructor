import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { toast } from "sonner";
import {
  downloadBotCode,
  getBot,
  renameBot,
  saveBotFlow,
  type Bot,
  type CodeStyle,
} from "@/lib/bots";
import { getBotHosting, startBotHosting, stopBotHosting, type HostingState } from "@/lib/hosting";
import { flowFileName, parseFlowFile, serializeFlowFile } from "@/lib/flow-io";
import { downloadBlob } from "@/lib/download";
import { saveBotAsTemplate, type TemplateVisibility } from "@/lib/user-templates";
import { templateOutline } from "@/lib/templates";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { reviewCopy } from "@/lib/i18n/review-copy";
import { hostingCopy } from "@/lib/i18n/hosting-copy";
import { widgetCopy } from "@/lib/i18n/widget-copy";
import { copyText, widgetEmbedSnippet } from "@/lib/widget";
import { parseAppError } from "@/lib/errors";
import { effectivePermissions, type BotPermissions, type BotRole } from "@/lib/roles";
import { hashString } from "@/lib/utils";
import { publishPresence, subscribeRealtime } from "@/lib/realtime/client";
import type { PresenceUser, RealtimeEvent } from "@/lib/realtime/protocol";
import { mergeFlows } from "@/lib/flow/merge";
import {
  filterFlowForPlatform,
  flowSecretRefs,
  gridBounds,
  gridPixelSize,
  parseFlow,
  type Flow,
  type Platform,
} from "@/lib/flow";
import { MAX_ZOOM, MIN_ZOOM } from "@/components/editor/constants";
import { flowProblem } from "@/components/editor/meta";
import {
  EditorContext,
  type EditorBot,
  type EditorContextValue,
} from "@/components/editor/EditorContext";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorPalette } from "@/components/editor/EditorPalette";
import { EditorSidebar } from "@/components/editor/EditorSidebar";
import { EditorHeader } from "@/components/editor/EditorHeader";
import { SelectionToolbar } from "@/components/editor/SelectionToolbar";
import { TemplateDialog } from "@/components/editor/TemplateDialog";
import { HostingDialog } from "@/components/editor/HostingDialog";
import { HostConfirmDialog } from "@/components/editor/HostConfirmDialog";
import { DownloadDialog } from "@/components/editor/DownloadDialog";
import {
  blocksFocus,
  isFocusFarFromCamera,
  planeItems,
  viewCentredOn,
} from "@/components/editor/editor-geometry";
import { useEditorFlow } from "@/components/editor/useEditorFlow";
import type { VersionHostTarget } from "@/components/editor/VersionsPanel";

// Delay after the last edit before an autosave starts.
const AUTOSAVE_DEBOUNCE_MS = 600;

export const Route = createFileRoute("/_authenticated/bots/$id")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Editor,
});

function Editor() {
  const { id } = Route.useParams();
  const { user } = Route.useRouteContext() as {
    user: { id: string; display_name: string | null; email: string };
  };
  const qc = useQueryClient();
  const { t, locale } = useTranslation();
  const review = reviewCopy(locale);
  const hostingText = hostingCopy(locale);
  const widgetText = widgetCopy(locale);
  const bot = useQuery({
    queryKey: ["bot", id],
    queryFn: () => getBot({ data: { id } }),
  });
  // Viewers cannot edit, so they neither publish a cursor nor receive merges.
  const canEditNow = (bot.data as Bot | null | undefined)?.role !== "viewer";
  /** Other editors of this bot currently connected to the realtime room. */
  const [peers, setPeers] = useState<PresenceUser[]>([]);
  const [hostingOpen, setHostingOpen] = useState(false);
  const hosting = useQuery({
    queryKey: ["hosting", id],
    queryFn: () => getBotHosting({ data: { botId: id } }),
    enabled: !!bot.data,
    // Poll while the dialog is open or process is starting/running so logs/crashes surface fast.
    refetchInterval: (query) => {
      if (hostingOpen) return 2000;
      const status = query.state.data?.status;
      return status === "starting" || status === "running" ? 3000 : false;
    },
  });

  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadStyle, setDownloadStyle] = useState<CodeStyle>("single");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [hostingToken, setHostingToken] = useState("");
  /** Snapshot chosen in «Версии»; null/absent means the live editor flow. */
  const [hostTarget, setHostTarget] = useState<VersionHostTarget | null>(null);
  /** Pending «Бот уже захостен» confirmation for a version host request. */
  const [hostConfirm, setHostConfirm] = useState<VersionHostTarget | null>(null);
  // When a token is already stored the input stays hidden; this toggle lets the
  // owner replace it on purpose instead of being asked for it on every start.
  const [tokenEditing, setTokenEditing] = useState(false);
  const [hostingBusy, setHostingBusy] = useState(false);
  const [hostingMode, setHostingMode] = useState<"polling" | "webhook">("polling");

  /** Opens the dialog with the mode that was used last time. */
  function openHosting() {
    setHostingMode((hosting.data as HostingState | undefined)?.mode ?? "polling");
    setHostingOpen(true);
  }

  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDescription, setTemplateDescription] = useState("");
  const [templateFeatures, setTemplateFeatures] = useState("");
  const [templateVisibility, setTemplateVisibility] = useState<TemplateVisibility>("private");
  const [renaming, setRenaming] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [renamePending, setRenamePending] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  // What the editor has seeded from the server. Re-seeding happens only when the
  // snapshot is genuinely new/changed and there are no unsaved edits — otherwise a
  // background refetch (window focus, invalidation after save/rename) wipes them.
  const seededRef = useRef<{ id: string; signature: string } | null>(null);
  // Revision of the server snapshot the editor's local flow is based on.
  const revisionRef = useRef<string | null>(null);
  // Server flow the local edits are based on; the common ancestor of the
  // three-way merge applied when a collaborator saves concurrently.
  const baseFlowRef = useRef<Flow | null>(null);
  const autoSavingRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoErrorRef = useRef<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // Right sidebar width: draggable via the grip on the panel's left edge; remembered across sessions.
  const SIDE_W_MIN = 280;
  const SIDE_W_MAX = 720;
  const [sideW, setSideW] = useState<number>(() => {
    try {
      const raw = localStorage.getItem("editorSideW");
      const saved = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
      return Number.isFinite(saved) ? Math.min(SIDE_W_MAX, Math.max(SIDE_W_MIN, saved)) : 340;
    } catch {
      // Storage may be unavailable (private mode); fall back to the default width.
      return 340;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("editorSideW", String(sideW));
    } catch {
      // Persisting is best-effort: the panel still resizes for this session.
    }
  }, [sideW]);
  const startSideResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sideW;
    const move = (ev: PointerEvent) => {
      // The panel sits on the right: dragging the left-edge grip left widens it.
      setSideW(Math.min(SIDE_W_MAX, Math.max(SIDE_W_MIN, startW - (ev.clientX - startX))));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("select-none", "cursor-col-resize");
    };
    document.body.classList.add("select-none", "cursor-col-resize");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Canvas camera: wheel zooms toward the cursor, holding the wheel (middle-drag) pans.
  const viewportRef = useRef<HTMLElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ id: number; fromX: number; fromY: number; x: number; y: number } | null>(
    null,
  );
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  // Latest camera and pointer, read by the cursor publisher without re-subscribing.
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

  // Re-runs when the editor canvas mounts (it renders only after the bot loads).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const scale = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.00075)),
        );
        return {
          scale,
          x: mx - ((mx - v.x) / v.scale) * scale,
          y: my - ((my - v.y) / v.scale) * scale,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bot.data]);

  // The viewport rect is read during render, so paint once more after the canvas mounts.
  const [, setCanvasTick] = useState(0);
  useEffect(() => {
    if (viewportRef.current) setCanvasTick((n) => n + 1);
  }, [bot.data]);

  function startPan(e: ReactPointerEvent<HTMLElement>) {
    // Left button never moves the view; panning is done by holding the mouse wheel.
    if (e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: view.x, y: view.y };
  }

  function movePan(e: ReactPointerEvent<HTMLElement>) {
    const p = panRef.current;
    if (!p || p.id !== e.pointerId) return;
    setView((v) => ({ ...v, x: p.x + e.clientX - p.fromX, y: p.y + e.clientY - p.fromY }));
  }

  function endPan(e: ReactPointerEvent<HTMLElement>) {
    if (panRef.current?.id === e.pointerId) panRef.current = null;
  }

  /** Moves the camera back to the densest block cluster (or the init card as a fallback). */
  function returnToBlocks() {
    const rect = viewportRef.current?.getBoundingClientRect();
    const viewport = { w: rect?.width ?? 0, h: rect?.height ?? 0 };
    const focus = blocksFocus(flowRef.current);
    setView((v) => ({ ...v, ...viewCentredOn(focus, v.scale, viewport) }));
  }

  const platform: Platform =
    (bot.data as { platform?: string } | undefined)?.platform === "discord"
      ? "discord"
      : "telegram";

  const {
    flow,
    dirty,
    setDirty,
    flowRef,
    dirtyRef,
    update,
    updateCmd,
    updateBlock,
    updateInit,
    selectedIds,
    selRef,
    toggleSelect,
    replaceSelection,
    clearSelection,
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    addTrigger,
    addBlock,
    addInit,
    changeDbSchema,
    onDropToGrid,
    dropTarget,
    startBlockDrag,
    resetFlow,
    replaceFlow,
  } = useEditorFlow({
    t,
    platform,
    view,
    planeRef,
    viewportRef,
    selId,
    setSelId,
    setOverId,
  });

  // Stable handle for the seeding effect: `resetFlow` is re-created on every
  // render, so it must not be an effect dependency.
  const resetFlowRef = useRef(resetFlow);
  resetFlowRef.current = resetFlow;

  useEffect(() => {
    // `bot.data` degrades to {} at the type level (pre-existing server-fn
    // serialization quirk), so cast to the real shape here.
    const data = bot.data as Bot | null | undefined;
    if (!data) return;
    // The client Bot type carries no updatedAt, so use a cheap stable signature of the
    // server snapshot instead (id + creation time + content hash). A hash — not the
    // byte length — so an edit that keeps the size still re-seeds the editor.
    const signature = `${data.id}:${data.created_at}:${hashString(JSON.stringify(data.flow ?? null))}`;
    const seeded = seededRef.current;
    if (seeded && seeded.id === data.id) {
      // Same bot: keep the local flow when the snapshot is unchanged, or when the
      // user has unsaved edits (never re-seed over dirty state). The server
      // revision can still move (rename, hosting start) without a flow change, so
      // keep it current — otherwise every later save sends a stale baseUpdatedAt
      // and fails with flowConflict.
      revisionRef.current = data.updated_at;
      if (seeded.signature === signature || dirtyRef.current) return;
    }
    // A flow can carry blocks from the other platform (imported or legacy): drop them
    // so a Telegram bot never shows Discord-only blocks and vice versa.
    const botPlatform: Platform = data.platform === "discord" ? "discord" : "telegram";
    const seededFlow = filterFlowForPlatform(parseFlow(data.flow), botPlatform);
    resetFlowRef.current(seededFlow);
    baseFlowRef.current = seededFlow;
    seededRef.current = { id: data.id, signature };
    revisionRef.current = data.updated_at;
  }, [bot.data, dirtyRef]);

  // Keep selId pointing at an existing command: when the selected command was deleted
  // (or none is selected), fall back to the first remaining command (or null) so the
  // palette's addBlock path has a valid target instead of silently doing nothing.
  useEffect(() => {
    setSelId((s) => {
      if (s && flow.commands.some((c) => c.id === s)) return s;
      return flow.commands[0]?.id ?? null;
    });
  }, [flow.commands]);

  // Warn before closing/reloading the tab with unsaved changes. React-query refetches
  // don't unmount the page, so this only covers navigation away / refresh.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyRef]);

  // `auto` saves are silent (no toast on success) and skip invalid flows instead of nagging.
  async function persistFlow(auto: boolean) {
    const current = flowRef.current;
    const problem = flowProblem(current, t);
    if (problem) {
      if (!auto) toast.error(problem);
      return;
    }
    if (auto) {
      if (!dirtyRef.current) return;
      if (autoSavingRef.current) {
        // A save is already running; retry once it has had time to finish.
        scheduleAutoSave();
        return;
      }
      autoSavingRef.current = true;
    } else {
      setSaving(true);
    }
    try {
      const baseUpdatedAt = revisionRef.current;
      const result = await saveBotFlow({
        data: {
          id,
          flow: current,
          ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
        },
      });
      revisionRef.current = result.updatedAt;
      // What the server now holds is the common ancestor for the next merge.
      baseFlowRef.current = current;
      // Keep the dirty flag if the user edited while the save was in flight.
      if (flowRef.current === current) {
        dirtyRef.current = false;
        setDirty(false);
      }
      lastAutoErrorRef.current = null;
      if (!auto) {
        toast.success(t.editor.saved);
        qc.invalidateQueries({ queryKey: ["bot", id] });
      }
    } catch (err) {
      const msg = localizeServerError(err, t);
      // Another collaborator saved first: pull their revision so the user can
      // reapply their local edit on top of it instead of losing either change.
      if (parseAppError(err)?.code === "flowConflict")
        void qc.invalidateQueries({ queryKey: ["bot", id] });
      // Avoid spamming the same error toast every 15 seconds.
      if (!auto || lastAutoErrorRef.current !== msg) toast.error(msg);
      lastAutoErrorRef.current = msg;
    } finally {
      if (auto) autoSavingRef.current = false;
      else setSaving(false);
    }
  }

  async function save() {
    if (saving) return;
    await persistFlow(false);
  }

  /**
   * Applies the flow the AI assistant persisted server-side. Replaces the whole
   * flow as a single undoable step and marks the editor clean (the server already
   * has this exact state), updating the re-seed signature so the query refetch
   * does not wipe the undo entry.
   */
  function applyAiFlow(serverFlow: Flow, updatedAt: string) {
    const parsed = filterFlowForPlatform(parseFlow(serverFlow), platform);
    update((f) => {
      f.commands = parsed.commands;
      f.init = parsed.init;
      f.layout = parsed.layout;
      f.initPos = parsed.initPos;
      f.standaloneBlocks = parsed.standaloneBlocks ?? [];
      f.connections = parsed.connections ?? [];
    });
    dirtyRef.current = false;
    setDirty(false);
    baseFlowRef.current = parsed;
    // The AI save moved the server forward: the next save must build on that revision.
    revisionRef.current = updatedAt;
    const botData = bot.data as Bot | undefined;
    seededRef.current = {
      id,
      signature: `${id}:${botData?.created_at ?? ""}:${hashString(JSON.stringify(parsed))}`,
    };
    setSelId((s) =>
      s && parsed.commands.some((c) => c.id === s) ? s : (parsed.commands[0]?.id ?? null),
    );
  }

  /**
   * Restores a saved snapshot into the editor after the versions panel showed
   * its diff and the user confirmed. One undo step; nothing is saved until the
   * usual autosave / manual save picks the change up.
   */
  function restoreVersion(versionFlow: Flow) {
    const restored = filterFlowForPlatform(parseFlow(versionFlow), platform);
    update((f) => {
      f.commands = restored.commands;
      f.init = restored.init;
      f.layout = restored.layout;
      f.initPos = restored.initPos;
      f.standaloneBlocks = restored.standaloneBlocks ?? [];
      f.connections = restored.connections ?? [];
    });
    setSelId(restored.commands[0]?.id ?? null);
    clearSelection();
  }

  // Autosave after every edit (new block, changed value, move, undo, ...) and keep a
  // slow periodic retry while changes stay unsaved (for example after a failed save).
  const persistFlowRef = useRef(persistFlow);
  persistFlowRef.current = persistFlow;
  function scheduleAutoSave() {
    if (autoSaveTimerRef.current !== null) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistFlowRef.current(true);
    }, AUTOSAVE_DEBOUNCE_MS);
  }
  // Saves pending editor changes so the AI assistant starts from what is on screen.
  const flushPendingChanges = () => persistFlowRef.current(true);
  useEffect(() => {
    if (!dirty) return;
    scheduleAutoSave();
    return () => {
      if (autoSaveTimerRef.current !== null) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
    // Runs on every flow change so a burst of edits coalesces into one save.
  }, [flow, dirty]);
  useEffect(() => {
    const interval = setInterval(() => void persistFlowRef.current(true), 15_000);
    return () => clearInterval(interval);
  }, []);

  // -------------------------------------------------------------------------
  // Realtime collaboration: presence, remote cursors and live flow sync
  // -------------------------------------------------------------------------

  /** Applies a revision another collaborator just saved. */
  function applyRemoteFlow(event: Extract<RealtimeEvent, { type: "flow" }>) {
    // Our own save is echoed back into the room; local state is already at it.
    if (event.userId === user.id) return;
    const incoming = filterFlowForPlatform(parseFlow(event.flow), platform);
    const base = baseFlowRef.current ?? incoming;
    baseFlowRef.current = incoming;
    revisionRef.current = event.updatedAt;
    if (!dirtyRef.current) {
      // No local edits: adopt their flow live, without touching undo history.
      replaceFlow(incoming);
      seededRef.current = {
        id,
        signature: `${id}:${(bot.data as Bot | undefined)?.created_at ?? ""}:${hashString(JSON.stringify(incoming))}`,
      };
      return;
    }
    // Unsaved local edits: merge block-by-block over the common base, then push
    // the merged revision so both editors converge on the same flow.
    const { flow: merged, conflicts } = mergeFlows(base, flowRef.current, incoming);
    replaceFlow(merged);
    window.setTimeout(() => void persistFlowRef.current(true), 700);
    toast.success(
      conflicts > 0 ? t.realtime.merged(event.userName) : t.realtime.peerSaved(event.userName),
    );
  }

  // Latest handler, so the stream subscription is not recreated on every render.
  const realtimeHandlerRef = useRef<(event: RealtimeEvent) => void>(() => {});
  realtimeHandlerRef.current = (event) => {
    if (event.type === "hello" || event.type === "presence") {
      setPeers(event.peers.filter((p) => p.userId !== user.id));
      return;
    }
    if (event.type === "cursor") {
      if (event.peer.userId === user.id) return;
      setPeers((prev) => [...prev.filter((p) => p.id !== event.peer.id), event.peer]);
      return;
    }
    if (event.type === "flow") applyRemoteFlow(event);
  };

  useEffect(() => subscribeRealtime(id, (event) => realtimeHandlerRef.current(event)), [id]);

  // Publish this user's cursor and selection; the client throttles the requests.
  useEffect(() => {
    if (!canEditNow) return;
    let last = 0;
    const onMove = (e: PointerEvent) => {
      const plane = planeRef.current;
      if (!plane) return;
      const now = Date.now();
      if (now - last < 100) return;
      last = now;
      const rect = plane.getBoundingClientRect();
      const v = viewRef.current;
      pointerRef.current = {
        x: Math.round((e.clientX - rect.left) / v.scale),
        y: Math.round((e.clientY - rect.top) / v.scale),
      };
      publishPresence(id, { selection: [...selRef.current], pointer: pointerRef.current });
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [id, canEditNow, selRef]);

  useEffect(() => {
    if (!canEditNow) return;
    publishPresence(id, { selection: [...selectedIds], pointer: pointerRef.current });
  }, [id, canEditNow, selectedIds]);

  async function downloadCode() {
    const problem = flowProblem(flow, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setDownloading(true);
    try {
      const { filename, content } = await downloadBotCode({
        data: { id, flow, style: downloadStyle, includeSecrets },
      });
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      downloadBlob(new Blob([bytes], { type: "application/zip" }), filename);
      setDownloadOpen(false);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setDownloading(false);
    }
  }

  async function hostBot() {
    const target = hostTarget;
    // A saved snapshot was validated when it was created; only the live flow can be incomplete.
    if (!target?.versionId) {
      const problem = flowProblem(flow, t);
      if (problem) {
        toast.error(problem);
        return;
      }
    }
    setHostingBusy(true);
    try {
      await startBotHosting({
        data: {
          botId: id,
          flow: target?.versionId ? undefined : flow,
          versionId: target?.versionId ?? undefined,
          token: hostingToken.trim() || undefined,
          mode: hostingMode,
        },
      });
      toast.success(t.editor.hosting.started);
      if (!target?.versionId) {
        setDirty(false);
        qc.invalidateQueries({ queryKey: ["bot", id] });
      }
      setHostingToken("");
      setTokenEditing(false);
      setHostingOpen(false);
      setHostTarget(null);
      qc.invalidateQueries({ queryKey: ["hosting", id] });
      // The entered token is stored as a regular secret — show it in «Secrets» right away.
      qc.invalidateQueries({ queryKey: ["secrets", id] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setHostingBusy(false);
    }
  }

  /**
   * Host button of one version. When the bot is already hosted (running or
   * starting) the user must confirm replacing/restarting it first.
   */
  function requestHostVersion(target: VersionHostTarget) {
    const state = hosting.data as HostingState | undefined;
    const active = state?.status === "running" || state?.status === "starting";
    if (active) {
      setHostConfirm(target);
      return;
    }
    setHostTarget(target);
    openHosting();
  }

  function confirmHostVersion() {
    if (!hostConfirm) return;
    setHostTarget(hostConfirm);
    setHostConfirm(null);
    openHosting();
  }

  async function stopHostedBot() {
    setHostingBusy(true);
    try {
      await stopBotHosting({ data: { botId: id } });
      toast.success(t.editor.hosting.stoppedToast);
      qc.invalidateQueries({ queryKey: ["hosting", id] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setHostingBusy(false);
    }
  }

  async function submitRename(e: FormEvent) {
    e.preventDefault();
    const next = nameValue.trim();
    const current = bot.data?.name ?? "";
    if (!next || next === current) {
      setRenaming(false);
      return;
    }
    setRenamePending(true);
    try {
      await renameBot({ data: { id, name: next } });
      toast.success(t.dashboard.botRenamed);
      setRenaming(false);
      qc.invalidateQueries({ queryKey: ["bot", id] });
      qc.invalidateQueries({ queryKey: ["bots"] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setRenamePending(false);
    }
  }

  /** Bot name and platform from the loaded bot, for the exported file envelope. */
  function exportedMeta(): { name: string; platform: Platform } {
    const data = bot.data as { name?: string; platform?: string } | undefined;
    return {
      name: data?.name ?? "bot",
      platform: data?.platform === "discord" ? "discord" : "telegram",
    };
  }

  function exportFlow() {
    const meta = exportedMeta();
    const text = serializeFlowFile(flowRef.current, meta);
    downloadBlob(new Blob([text], { type: "application/json" }), flowFileName(meta.name));
  }

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

  async function importFlowFile(file: File) {
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        toast.error(t.editor.importErrors.tooLarge);
        return;
      }
      const result = parseFlowFile(await file.text(), {
        button: t.blocks.message.newButtonLabel,
        option: t.blocks.poll.optionPlaceholder,
      });
      if (!result.ok) {
        toast.error(t.editor.importErrors[result.error]);
        return;
      }
      if (!window.confirm(t.editor.importConfirm)) return;
      // Keep only what this bot's platform can run — imported flows may come from the other one.
      const imported = filterFlowForPlatform(result.flow, platform);
      // Replaces the whole flow; one undo snapshot brings the previous one back.
      update((f) => {
        f.commands = imported.commands;
        f.init = imported.init;
        f.layout = imported.layout;
        f.initPos = imported.initPos;
        f.standaloneBlocks = imported.standaloneBlocks ?? [];
        f.connections = imported.connections ?? [];
      });
      setSelId(imported.commands[0]?.id ?? null);
      clearSelection();
      toast.success(t.editor.importDone(result.flow.commands.length));
    } catch (err) {
      // Unreadable file / invalid JSON / parse crashes: collapse to a generic server error.
      toast.error(localizeServerError(err, t));
    }
  }

  function handleImportFile(file: File) {
    importFlowFile(file).catch((err: unknown) => toast.error(localizeServerError(err, t)));
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) return;
    const problem = flowProblem(flowRef.current, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSavingTemplate(true);
    try {
      const features = templateFeatures
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const saved = await saveBotAsTemplate({
        data: {
          botId: id,
          name,
          description: templateDescription.trim(),
          features,
          flow: flowRef.current,
          visibility: templateVisibility,
        },
      });
      toast.success(
        saved.visibility === "public" ? review.submittedForReview : t.editor.templateSaved,
      );
      setTemplateOpen(false);
      setTemplateName("");
      setTemplateDescription("");
      setTemplateFeatures("");
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingTemplate(false);
    }
  }

  function openTemplateDialog() {
    setTemplateName(exportedMeta().name);
    setTemplateDescription("");
    setTemplateFeatures("");
    setTemplateVisibility("private");
    setTemplateOpen(true);
  }

  if (bot.isLoading) return <p className="p-10 text-muted-foreground">{t.editor.loading}</p>;
  if (bot.error || !bot.data)
    return (
      <div className="p-10">
        <p>{t.editor.botNotFound}</p>
        <Link to="/dashboard" className="text-primary">
          {t.editor.backToBotsList}
        </Link>
      </div>
    );

  const preview = flow.commands.find((c) => c.id === selId) ?? flow.commands[0];
  const botData = bot.data as {
    name?: string;
    platform?: string;
    role?: BotRole;
    permissions?: BotPermissions;
  };
  const botView: EditorBot = {
    id,
    name: botData.name ?? "",
    platform: botData.platform === "discord" ? "discord" : "telegram",
    role: botData.role ?? "owner",
  };
  const isDiscord = botView.platform === "discord";
  const isOwner = botView.role === "owner";
  const permissions = effectivePermissions(botView.role, botData.permissions);
  const canEdit = botView.role !== "viewer";
  const canHost = isOwner || permissions.host;
  const canManageSecrets = isOwner || permissions.secrets;
  // The `publish` grant controls submitting a template to the marketplace.
  const canPublish = isOwner || permissions.publish;
  const flowSecretCount = flowSecretRefs(flow).length;
  const hostingState = hosting.data as HostingState | undefined;
  const hostingActive = hostingState?.status === "running" || hostingState?.status === "starting";
  // Ask for a token only when none is stored, or when the owner chose to replace it.
  const tokenInputVisible = !hostingState?.tokenConfigured || tokenEditing;
  const hostingStatusLabel = hostingState
    ? {
        stopped: t.editor.hosting.statusStopped,
        starting: t.editor.hosting.statusStarting,
        running: t.editor.hosting.statusRunning,
        error: t.editor.hosting.statusError,
      }[hostingState.status]
    : t.editor.hosting.statusStopped;

  // Grid geometry of the plane, straight from the flow (no DOM measuring).
  const planeBox = gridBounds(planeItems(flow));
  const planeSize = gridPixelSize(planeBox);
  const planeOrigin = { c: planeBox.minC, r: planeBox.minR };
  // The button shows once the blocks are far from the camera (out of the middle of the view).
  const focusPoint = blocksFocus(flow);
  const viewportRect = viewportRef.current?.getBoundingClientRect();
  const showReturnToBlocks = isFocusFarFromCamera(focusPoint, view, {
    w: viewportRect?.width ?? 0,
    h: viewportRect?.height ?? 0,
  });

  const templatePreview = templateOutline(flow);

  // One avatar per collaborator even with several tabs open.
  const onlinePeers = [...new Map(peers.map((p) => [p.userId, p])).values()];
  // Block id → color of the first collaborator who has it selected.
  const remoteSelections: Record<string, string> = {};
  for (const peer of peers) {
    for (const blockId of peer.selection) {
      if (!(blockId in remoteSelections)) remoteSelections[blockId] = peer.color;
    }
  }

  async function copyEmbedCode() {
    try {
      await copyText(widgetEmbedSnippet(window.location.origin, id, locale));
      toast.success(widgetText.copied);
    } catch {
      toast.error(widgetText.copyFailed);
    }
  }

  const editorContext: EditorContextValue = {
    flow,
    bot: botView,
    updateBlock,
    updateInit,
    addBlock,
    onDropToGrid,
    startBlockDrag,
    dropTarget,
    selectedIds,
    toggleSelect,
    replaceSelection,
    clearSelection,
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    remoteSelections,
  };

  return (
    <EditorContext.Provider value={editorContext}>
      <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
        <EditorHeader
          t={t}
          widget={widgetText}
          previewHref={`/preview/${encodeURIComponent(id)}`}
          onCopyEmbed={() => void copyEmbedCode()}
          botView={botView}
          canEdit={canEdit}
          canHost={canHost}
          isDiscord={isDiscord}
          hostingActive={hostingActive}
          hostingState={hostingState}
          hostingStatusLabel={hostingStatusLabel}
          hostingBusy={hostingBusy}
          renaming={renaming}
          nameValue={nameValue}
          setNameValue={setNameValue}
          setRenaming={setRenaming}
          submitRename={submitRename}
          renamePending={renamePending}
          onlinePeers={onlinePeers}
          importInputRef={importInputRef}
          onExport={exportFlow}
          onImportFile={handleImportFile}
          onOpenTemplate={openTemplateDialog}
          downloading={downloading}
          onOpenDownload={() => setDownloadOpen(true)}
          onToggleHost={() => {
            if (hostingActive) void stopHostedBot();
            else openHosting();
          }}
          onOpenHosting={openHosting}
          onShowHosting={() => setHostingOpen(true)}
          saving={saving}
          dirty={dirty}
          onSave={save}
        />

        <div
          className="grid flex-1 lg:min-h-0 lg:grid-cols-[240px_minmax(0,1fr)_var(--side-w)] lg:grid-rows-[minmax(0,1fr)]"
          style={{ "--side-w": `${sideW}px` } as CSSProperties}
        >
          <EditorPalette
            platform={botView.platform}
            addTrigger={addTrigger}
            addInit={addInit}
            addBlock={addBlock}
            readOnly={!canEdit}
          />

          <EditorCanvas
            flow={flow}
            previewId={preview?.id}
            view={view}
            viewportRef={viewportRef}
            planeRef={planeRef}
            startPan={startPan}
            movePan={movePan}
            endPan={endPan}
            onDropToGrid={onDropToGrid}
            update={update}
            updateCmd={updateCmd}
            addBlock={addBlock}
            addInit={addInit}
            setSelId={setSelId}
            overId={overId}
            setOverId={setOverId}
            platform={botView.platform}
            planeSize={planeSize}
            planeOrigin={planeOrigin}
            remotePeers={peers}
            readOnly={!canEdit}
            showReturnToBlocks={showReturnToBlocks}
            onReturnToBlocks={returnToBlocks}
          />

          <EditorSidebar
            flow={flow}
            previewId={preview?.id}
            onSelect={setSelId}
            botName={botView.name}
            platform={botView.platform}
            botId={id}
            role={botView.role}
            permissions={permissions}
            hosting={hostingState}
            onResizeStart={startSideResize}
            onAiFlowApplied={applyAiFlow}
            flushPendingChanges={flushPendingChanges}
            onHostVersion={requestHostVersion}
            onRestoreVersion={restoreVersion}
            onSchemaChange={changeDbSchema}
          />
        </div>

        {selectedIds.size > 0 && (
          <SelectionToolbar
            t={t}
            count={selectedIds.size}
            onCopy={copySelection}
            onDuplicate={() => duplicateBlocks()}
            onDelete={deleteSelection}
          />
        )}

        <TemplateDialog
          t={t}
          review={review}
          open={templateOpen}
          onOpenChange={setTemplateOpen}
          canPublish={canPublish}
          templateName={templateName}
          setTemplateName={setTemplateName}
          templateDescription={templateDescription}
          setTemplateDescription={setTemplateDescription}
          templateFeatures={templateFeatures}
          setTemplateFeatures={setTemplateFeatures}
          templateVisibility={templateVisibility}
          setTemplateVisibility={setTemplateVisibility}
          templatePreview={templatePreview}
          savingTemplate={savingTemplate}
          onSaveTemplate={saveTemplate}
        />

        <HostingDialog
          t={t}
          hostingText={hostingText}
          open={hostingOpen}
          onOpenChange={setHostingOpen}
          hostTarget={hostTarget}
          setHostTarget={setHostTarget}
          tokenInputVisible={tokenInputVisible}
          hostingToken={hostingToken}
          setHostingToken={setHostingToken}
          tokenEditing={tokenEditing}
          setTokenEditing={setTokenEditing}
          isDiscord={isDiscord}
          hostingMode={hostingMode}
          setHostingMode={setHostingMode}
          hostingState={hostingState}
          hostingStatusLabel={hostingStatusLabel}
          hostingActive={hostingActive}
          hostingBusy={hostingBusy}
          canHost={canHost}
          onStopHostedBot={() => void stopHostedBot()}
          onHostBot={() => void hostBot()}
        />

        <HostConfirmDialog
          t={t}
          hostConfirm={hostConfirm}
          hostingState={hostingState}
          onCancel={() => setHostConfirm(null)}
          onConfirm={confirmHostVersion}
        />

        <DownloadDialog
          t={t}
          open={downloadOpen}
          onOpenChange={setDownloadOpen}
          downloadStyle={downloadStyle}
          setDownloadStyle={setDownloadStyle}
          flowSecretCount={flowSecretCount}
          canManageSecrets={canManageSecrets}
          includeSecrets={includeSecrets}
          setIncludeSecrets={setIncludeSecrets}
          downloading={downloading}
          onDownloadCode={() => void downloadCode()}
        />
      </div>
    </EditorContext.Provider>
  );
}
