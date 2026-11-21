import { ChevronDown, Plus } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ADMIN_IF_FOOTER_H,
  blockPixelSize,
  blockSupportedOn,
  isContainerBlock,
  type ContainerBlock,
  type Block,
  type InitBlock,
} from "@/lib/flow";
import type { DragEvent } from "react";
import { useEditor } from "../EditorContext";
import { BlockBody } from "../BlockBody";
import { BlockCard } from "../BlockCard";
import { TileGrid } from "../TileGrid";
import { getBlockGroupLabels, getBlockMeta, getInitMeta, type BlockGroup } from "../meta";
import { nestedOptions, type NestedOptions } from "./nested-options";

/**
 * «Добавить блок» controls of a container node. Rendered inside the node card
 * (above the connector gap) so the node stays one card and its children sit
 * outside it, linked by lines.
 */
export function NestedFooter({
  cid,
  b,
  opts,
}: {
  cid: string | null;
  b: ContainerBlock;
  opts: NestedOptions;
}) {
  const { bot, addBlock } = useEditor();
  const { t } = useTranslation();
  const BLOCK_META = getBlockMeta(t);
  const BLOCK_GROUP_LABELS = getBlockGroupLabels(t);

  const accentBtn =
    opts.accent === "orange"
      ? "border-orange-500/50 text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
      : "border-green-800/50 text-green-800 hover:bg-green-800/10 dark:text-green-500";

  return (
    <div
      className="mb-2 mt-2 flex items-center gap-2 px-3"
      style={{ height: ADMIN_IF_FOOTER_H - 16 }}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${accentBtn}`}
          >
            <Plus className="h-4 w-4" /> {t.editor.addBlock}{" "}
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
          {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[])
            .filter((g) =>
              BLOCK_META.some((m) => m.group === g && blockSupportedOn(m.type, bot.platform)),
            )
            .map((g, gi) => {
              const items = BLOCK_META.filter(
                (m) => m.group === g && blockSupportedOn(m.type, bot.platform),
              );
              // Dialog (FSM) blocks render ungrouped; their green icons keep them recognizable.
              if (g === "dialog") {
                return (
                  <div key={g}>
                    {items.map((m) => (
                      <DropdownMenuItem
                        key={m.type}
                        onClick={() => addBlock(m.type, { cid, parentId: b.id })}
                      >
                        <span className="text-green-800 dark:text-green-500">{m.icon}</span>
                        {m.label}
                      </DropdownMenuItem>
                    ))}
                  </div>
                );
              }
              return (
                <div key={g}>
                  {gi > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                  {items.map((m) => (
                    <DropdownMenuItem
                      key={m.type}
                      onClick={() => addBlock(m.type, { cid, parentId: b.id })}
                    >
                      {m.icon}
                      {m.label}
                    </DropdownMenuItem>
                  ))}
                </div>
              );
            })}
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="text-[10px] text-muted-foreground">{opts.footerNote}</p>
    </div>
  );
}

/** Shared nested-block grid used by the container blocks («Если админ», «Если шаг», «Любое сообщение»). */
export function NestedBlocks({
  cid,
  b,
  opts,
}: {
  cid: string | null;
  b: ContainerBlock;
  opts: NestedOptions;
}) {
  const { flow, onDropToGrid, updateBlock, updateInit } = useEditor();
  const { t } = useTranslation();
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const blockMeta = (x: Block | InitBlock) =>
    BLOCK_META.find((m) => m.type === x.type) ?? INIT_META.find((m) => m.type === x.type)!;
  const upd = (fn: (x: Block | InitBlock) => void) => {
    if (cid) updateBlock(cid, b.id, fn);
    else updateInit(b.id, fn);
  };

  const drop = (e: DragEvent, gridEl: HTMLElement | null, parentId: string | null) => {
    if (cid) onDropToGrid(e, gridEl, { kind: "cmd", cid, parentId });
    else onDropToGrid(e, gridEl, { kind: "init" });
  };

  const accentBorder = opts.accent === "orange" ? "border-orange-500/40" : "border-green-800/40";

  return (
    <TileGrid
      items={b.blocks}
      layout={flow.layout}
      stack
      connectors
      target={cid ? { kind: "cmd", cid, parentId: b.id } : { kind: "init" }}
      onDropCell={(e, el) => drop(e, el, b.id)}
      renderTile={(inner, bi) => {
        const size = blockPixelSize(inner, flow.layout);
        const meta = blockMeta(inner);
        return (
          <BlockCard
            b={inner}
            label={meta.label}
            icon={meta.icon}
            order={bi + 1}
            onDelete={() =>
              upd((x) => {
                if (isContainerBlock(x)) x.blocks = x.blocks.filter((y) => y.id !== inner.id);
              })
            }
            width={size.w}
            height={size.h}
            body={<BlockBody cid={cid} b={inner} />}
            footer={
              isContainerBlock(inner) ? (
                <NestedFooter cid={cid} b={inner} opts={nestedOptions(t, inner)} />
              ) : undefined
            }
            nested={
              isContainerBlock(inner) ? (
                <NestedBlocks cid={cid} b={inner} opts={nestedOptions(t, inner)} />
              ) : undefined
            }
          />
        );
      }}
      empty={
        <div
          className={`absolute inset-0 flex items-center justify-center rounded-xl border border-dashed ${accentBorder} p-3 text-center text-xs text-muted-foreground`}
        >
          {opts.emptyText}
        </div>
      }
    />
  );
}
