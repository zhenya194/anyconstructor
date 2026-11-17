import { useTranslation } from "@/lib/i18n";
import {
  MAX_STEP_NAME,
  normalizeStepName,
  normalizeVariableName,
  type FsmSetBlock,
  type FsmResetBlock,
  type FsmIfBlock,
  type FsmListenBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { NestedBlocks } from "./NestedBlocks";

export function FsmSetEditor({ b, upd, cid }: BlockEditorProps<FsmSetBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.step}
        placeholder={t.blocks.fsm.stepPlaceholder}
        maxLength={MAX_STEP_NAME}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "fsm_set") x.step = normalizeStepName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.fsm.setHint}</p>
    </div>
  );
}

export function FsmResetEditor({ b, upd, cid }: BlockEditorProps<FsmResetBlock>) {
  const { t } = useTranslation();
  return <p className="text-xs text-muted-foreground">{t.blocks.fsm.resetHint}</p>;
}

export function FsmIfEditor({ b, upd, cid }: BlockEditorProps<FsmIfBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.step}
        placeholder={t.blocks.fsm.stepPlaceholder}
        maxLength={MAX_STEP_NAME}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "fsm_if") x.step = normalizeStepName(e.target.value);
          })
        }
      />
      <NestedBlocks
        cid={cid}
        b={b}
        upd={upd}
        opts={{
          accent: "green",
          emptyText: t.blocks.fsm.ifEmptyText,
          footerNote: t.blocks.fsm.ifFooterNote,
        }}
      />
    </div>
  );
}

export function FsmListenEditor({ b, upd, cid }: BlockEditorProps<FsmListenBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.step}
        placeholder={t.blocks.fsm.stepPlaceholder}
        maxLength={MAX_STEP_NAME}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "fsm_listen") x.step = normalizeStepName(e.target.value);
          })
        }
      />
      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">
          {t.blocks.fsm.variableLabel}
        </span>
        <input
          value={b.variable}
          placeholder={t.blocks.fsm.variablePlaceholder}
          maxLength={32}
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "fsm_listen") x.variable = normalizeVariableName(e.target.value);
            })
          }
        />
      </label>
      <NestedBlocks
        cid={cid}
        b={b}
        upd={upd}
        opts={{
          accent: "green",
          emptyText: t.blocks.fsm.listenEmptyText,
          footerNote: t.blocks.fsm.listenFooterNote,
        }}
      />
    </div>
  );
}
