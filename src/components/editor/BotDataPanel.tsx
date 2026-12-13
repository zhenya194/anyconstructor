import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  addBotDbRow,
  BOT_DB_PAGE_SIZE,
  deleteBotDbRow,
  exportBotDbCsv,
  getBotDbRows,
  getBotDbUsers,
  listBotDbTables,
  saveBotDbCell,
  type BotDbColumn,
  type BotDbRow,
} from "@/lib/bot-data";
import { downloadBlob } from "@/lib/download";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { botDataCopy } from "@/lib/i18n/bot-data-copy";
import type { Flow } from "@/lib/flow";
import type { BotRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

type Props = {
  botId: string;
  /** The editor flow: tables declared by «Database» init blocks show up before the first run. */
  flow: Flow;
  role: BotRole;
  /** The tab is visible; turning it on refetches so numbers are fresh. */
  active: boolean;
};

type View = "tables" | "users";

/**
 * «Данные» sidebar tab: the SQLite tables of the hosted bot.
 *
 * The generated bot keeps its tables in `bot.db` next to `bot.py`; this panel
 * lists them, shows rows and lets owners/editors edit a cell, add a row or
 * delete one. The «Пользователи» view collects the user-like tables in one
 * place. When the bot has never run, the tables declared by the flow are shown
 * as empty placeholders with a hint.
 */
export function BotDataPanel({ botId, flow, role, active }: Props) {
  const { t, locale } = useTranslation();
  const c = botDataCopy(locale);
  const qc = useQueryClient();
  const canEdit = role !== "viewer";

  const [view, setView] = useState<View>("tables");
  const [picked, setPicked] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<{ rowId: number; column: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [newValues, setNewValues] = useState<Record<string, string>>({});
  const skipBlur = useRef(false);

  const declaredTables = useMemo(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const block of flow.init) {
      if (block.type !== "db_init") continue;
      for (const table of block.tables) {
        const name = table.name.trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        names.push(name);
      }
    }
    return names;
  }, [flow]);

  const declaredColumns = useMemo(() => {
    const map: Record<string, BotDbColumn[]> = {};
    for (const block of flow.init) {
      if (block.type !== "db_init") continue;
      for (const table of block.tables) {
        const name = table.name.trim();
        if (!name || map[name]) continue;
        map[name] = [
          ...(table.columns.some((col) => col.name.trim() === "id")
            ? []
            : [{ name: "id", type: "integer", primaryKey: true }]),
          ...table.columns
            .filter((col) => col.name.trim().length > 0)
            .map((col) => ({ name: col.name.trim(), type: col.type, primaryKey: false })),
        ];
      }
    }
    return map;
  }, [flow]);

  const tablesQuery = useQuery({
    queryKey: ["bot-db-tables", botId],
    queryFn: () => listBotDbTables({ data: { botId } }),
    refetchInterval: active ? 15_000 : false,
  });

  const serverTables = tablesQuery.data?.tables;
  const names = useMemo(() => {
    const all: string[] = [];
    for (const name of declaredTables) all.push(name);
    for (const table of serverTables ?? []) if (!all.includes(table.name)) all.push(table.name);
    return all;
  }, [declaredTables, serverTables]);

  const table = picked && names.includes(picked) ? picked : (names[0] ?? null);

  const rowsQuery = useQuery({
    queryKey: ["bot-db-rows", botId, table, offset],
    queryFn: () =>
      getBotDbRows({ data: { botId, table: table as string, limit: BOT_DB_PAGE_SIZE, offset } }),
    enabled: Boolean(table) && view === "tables",
    placeholderData: (prev) => prev,
  });

  const usersQuery = useQuery({
    queryKey: ["bot-db-users", botId],
    queryFn: () => getBotDbUsers({ data: { botId } }),
    enabled: view === "users",
  });

  const refetchAll = useRef<() => void>(() => {});
  refetchAll.current = () => {
    qc.invalidateQueries({ queryKey: ["bot-db-tables", botId] });
    qc.invalidateQueries({ queryKey: ["bot-db-rows", botId] });
    qc.invalidateQueries({ queryKey: ["bot-db-users", botId] });
  };

  // Opening the tab should show fresh data even if the pane mounted long ago.
  useEffect(() => {
    if (active) refetchAll.current();
  }, [active]);

  const saveCell = useMutation({
    mutationFn: (input: { rowId: number; column: string; value: string }) =>
      saveBotDbCell({
        data: {
          botId,
          table: table as string,
          rowId: input.rowId,
          column: input.column,
          value: input.value,
        },
      }),
    onSuccess: (result) => {
      if (!result.ok) toast.error(c.saveFailed);
      else toast.success(c.saved);
      refetchAll.current();
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  const removeRow = useMutation({
    mutationFn: (rowId: number) =>
      deleteBotDbRow({ data: { botId, table: table as string, rowId } }),
    onSuccess: (result) => {
      if (!result.ok) toast.error(c.saveFailed);
      refetchAll.current();
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  const exportTable = useMutation({
    mutationFn: () => exportBotDbCsv({ data: { botId, table: table as string } }),
    onSuccess: (result) => {
      if (!result.ok) {
        toast.error(c.exportEmpty);
        return;
      }
      downloadBlob(new Blob([result.csv], { type: "text/csv;charset=utf-8" }), result.filename);
      toast.success(c.exported(result.rowCount));
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  const addRow = useMutation({
    mutationFn: (values: Record<string, string>) =>
      addBotDbRow({ data: { botId, table: table as string, values } }),
    onSuccess: (result) => {
      if (!result.ok) {
        toast.error(c.saveFailed);
        return;
      }
      setAdding(false);
      setNewValues({});
      setOffset(0);
      refetchAll.current();
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  const columns: BotDbColumn[] = rowsQuery.data?.columns?.length
    ? rowsQuery.data.columns
    : (declaredColumns[table ?? ""] ?? []);
  const rows: BotDbRow[] = rowsQuery.data?.rows ?? [];
  const total = rowsQuery.data?.total ?? 0;
  const exists = tablesQuery.data?.exists ?? false;
  const rowCountOf = (name: string) => serverTables?.find((x) => x.name === name)?.rowCount;
  const busy = tablesQuery.isLoading;

  function pickTable(name: string) {
    setPicked(name);
    setOffset(0);
    setEditing(null);
    setAdding(false);
    setNewValues({});
  }

  function startEdit(row: BotDbRow, column: string) {
    if (!canEdit) return;
    skipBlur.current = false;
    setEditing({ rowId: row.rowId, column });
    const value = row.values[column];
    setDraft(value === null || value === undefined ? "" : String(value));
  }

  function commitEdit() {
    if (!editing) return;
    const target = editing;
    setEditing(null);
    const row = rows.find((r) => r.rowId === target.rowId);
    const current = row?.values[target.column];
    if ((current === null || current === undefined ? "" : String(current)) === draft) return;
    saveCell.mutate({ rowId: target.rowId, column: target.column, value: draft });
  }

  const pageFrom = total === 0 ? 0 : offset + 1;
  const pageTo = Math.min(offset + BOT_DB_PAGE_SIZE, total);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Database className="h-4 w-4 shrink-0 text-primary" />
            {c.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{c.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void refetchAll.current()}
          title={c.refresh}
          aria-label={c.refresh}
          className="shrink-0 rounded-lg border p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <RefreshCw className={cn("h-4 w-4", tablesQuery.isFetching && "animate-spin")} />
        </button>
      </div>

      <div className="flex gap-1 border-b px-3 py-2">
        {(
          [
            { id: "tables" as const, label: c.tabTables, icon: Database },
            { id: "users" as const, label: c.tabUsers, icon: Users },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            aria-pressed={view === id}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
              view === id
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
        {!canEdit && (
          <span className="ml-auto self-center text-[10px] text-muted-foreground">
            {c.readOnly}
          </span>
        )}
      </div>

      {busy ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{c.loading}</p>
      ) : view === "users" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {usersQuery.isLoading ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{c.loading}</p>
          ) : (usersQuery.data?.users.length ?? 0) === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              <p>{c.usersEmpty}</p>
              <p className="mt-1 text-xs">{c.usersHint}</p>
            </div>
          ) : (
            usersQuery.data?.users.map((group) => (
              <section key={group.table} className="border-b last:border-b-0">
                <header className="flex items-center justify-between gap-2 bg-secondary/40 px-4 py-2">
                  <span className="truncate font-mono text-xs font-semibold">{group.table}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {c.rowCount(group.rows.length)}
                  </span>
                </header>
                {group.rows.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-muted-foreground">{c.emptyRows}</p>
                ) : (
                  group.rows.map((row) => (
                    <div key={row.rowId} className="border-t px-4 py-2">
                      {group.columns.map((column) => (
                        <div key={column.name} className="flex gap-2 text-xs">
                          <span className="w-24 shrink-0 truncate text-muted-foreground">
                            {column.name}
                          </span>
                          <span className="min-w-0 flex-1 break-words">
                            {row.values[column.name] === null
                              ? "—"
                              : String(row.values[column.name])}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </section>
            ))
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1 border-b px-3 py-2">
            {names.length === 0 ? (
              <span className="text-xs text-muted-foreground">{c.emptyTables}</span>
            ) : (
              names.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => pickTable(name)}
                  aria-pressed={table === name}
                  className={cn(
                    "flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] transition-colors",
                    table === name
                      ? "border-primary/60 bg-primary/10 text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="max-w-[10rem] truncate">{name}</span>
                  {rowCountOf(name) !== undefined && (
                    <span className="text-[10px] text-muted-foreground">{rowCountOf(name)}</span>
                  )}
                </button>
              ))
            )}
          </div>

          {!exists && (
            <div className="border-b bg-secondary/40 px-4 py-2 text-[11px] leading-snug text-muted-foreground">
              <p className="font-semibold text-foreground">{c.notHosted}</p>
              <p className="mt-0.5">{c.notHostedHint}</p>
            </div>
          )}

          {table === null ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{c.emptyTables}</p>
          ) : rowsQuery.isLoading ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{c.loading}</p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{c.emptyRows}</p>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-secondary">
                  <tr>
                    {columns.map((column) => (
                      <th
                        key={column.name}
                        className="border-b px-2 py-1.5 text-left font-mono font-semibold whitespace-nowrap"
                      >
                        {column.name}
                        <span className="ml-1 font-sans text-[9px] font-normal text-muted-foreground">
                          {column.type}
                        </span>
                      </th>
                    ))}
                    {canEdit && <th className="border-b px-2 py-1.5" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.rowId} className="border-b last:border-b-0 hover:bg-secondary/40">
                      {columns.map((column) => {
                        const value = row.values[column.name];
                        const isEditing =
                          editing?.rowId === row.rowId && editing.column === column.name;
                        return (
                          <td key={column.name} className="max-w-[12rem] px-1 py-1 align-top">
                            {isEditing ? (
                              <input
                                autoFocus
                                value={draft}
                                aria-label={column.name}
                                onChange={(e) => setDraft(e.target.value)}
                                onBlur={() => {
                                  if (skipBlur.current) {
                                    skipBlur.current = false;
                                    return;
                                  }
                                  commitEdit();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  } else if (e.key === "Escape") {
                                    skipBlur.current = true;
                                    setEditing(null);
                                  }
                                }}
                                className="w-full min-w-[6rem] rounded border bg-background px-1 py-0.5 outline-none focus:border-primary"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEdit(row, column.name)}
                                disabled={!canEdit}
                                title={value === null ? "" : String(value)}
                                className={cn(
                                  "block w-full truncate rounded px-1 py-0.5 text-left",
                                  canEdit && "hover:bg-secondary",
                                  value === null && "text-muted-foreground",
                                )}
                              >
                                {value === null ? "—" : String(value)}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      {canEdit && (
                        <td className="px-1 py-1 align-top">
                          <button
                            type="button"
                            title={c.deleteRow}
                            aria-label={c.deleteRow}
                            disabled={removeRow.isPending}
                            onClick={() => {
                              if (window.confirm(c.deleteConfirm)) removeRow.mutate(row.rowId);
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded text-destructive hover:bg-secondary disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
            <span>{total === 0 ? c.rowCount(0) : c.page(pageFrom, pageTo, total)}</span>
            <div className="flex items-center gap-2">
              {table !== null && (
                <button
                  type="button"
                  onClick={() => exportTable.mutate()}
                  disabled={exportTable.isPending}
                  title={c.exportCsv}
                  className="flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-secondary disabled:opacity-40"
                >
                  <Download
                    className={cn("h-3.5 w-3.5", exportTable.isPending && "animate-pulse")}
                  />
                  {c.exportCsv}
                </button>
              )}
              {canEdit && exists && table !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setAdding((v) => !v);
                    setNewValues({});
                  }}
                  className="flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-secondary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {c.addRow}
                </button>
              )}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={c.prev}
                  aria-label={c.prev}
                  disabled={offset === 0}
                  onClick={() => setOffset((v) => Math.max(v - BOT_DB_PAGE_SIZE, 0))}
                  className="rounded p-1 hover:bg-secondary disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title={c.next}
                  aria-label={c.next}
                  disabled={offset + BOT_DB_PAGE_SIZE >= total}
                  onClick={() => setOffset((v) => v + BOT_DB_PAGE_SIZE)}
                  className="rounded p-1 hover:bg-secondary disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {adding && table !== null && (
            <div className="border-t bg-secondary/30 px-3 py-2">
              <div className="grid grid-cols-2 gap-1.5">
                {columns.map((column) => (
                  <label key={column.name} className="min-w-0">
                    <span className="block truncate font-mono text-[10px] text-muted-foreground">
                      {column.name}
                    </span>
                    <input
                      value={newValues[column.name] ?? ""}
                      aria-label={`new-${column.name}`}
                      placeholder={c.valuePlaceholder}
                      onChange={(e) =>
                        setNewValues((prev) => ({ ...prev, [column.name]: e.target.value }))
                      }
                      className="w-full min-w-0 rounded border bg-background px-1.5 py-1 text-xs outline-none focus:border-primary"
                    />
                  </label>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={addRow.isPending}
                  onClick={() => {
                    const values: Record<string, string> = {};
                    for (const [key, value] of Object.entries(newValues)) {
                      if (value.trim().length > 0) values[key] = value;
                    }
                    addRow.mutate(values);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {c.add}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setNewValues({});
                  }}
                  className="flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                  {c.cancel}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
