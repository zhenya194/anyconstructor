import { useTranslation } from "@/lib/i18n";
import {
  MAX_DB_PAIRS,
  normalizeDbName,
  normalizeVariableName,
  type DbInsertBlock,
  type DbGetBlock,
  type DbUpdateBlock,
  type DbDeleteBlock,
} from "@/lib/flow";
import { dbField, dbFieldFlex } from "../constants";
import { field, type BlockEditorProps } from "./common";
import { DbPairs } from "../DbPairs";

export function DbInsertEditor({ b, upd, cid }: BlockEditorProps<DbInsertBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.table}
        placeholder={t.blocks.db.tablePlaceholder}
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_insert") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.values}
        colPlaceholder={t.blocks.db.columnPlaceholder}
        valuePlaceholder={t.blocks.db.valuePlaceholder}
        addLabel={t.blocks.db.addValue}
        max={MAX_DB_PAIRS}
        onPatch={(i, patch) =>
          upd((x) => {
            if (x.type === "db_insert") Object.assign(x.values[i] ?? {}, patch);
          })
        }
        onAdd={() =>
          upd((x) => {
            if (x.type === "db_insert") x.values.push({ column: "", value: "" });
          })
        }
        onRemove={(i) =>
          upd((x) => {
            if (x.type === "db_insert") x.values.splice(i, 1);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.db.insertHint}</p>
    </div>
  );
}

export function DbGetEditor({ b, upd, cid }: BlockEditorProps<DbGetBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          value={b.table}
          placeholder={t.blocks.db.tableShortPlaceholder}
          className={dbFieldFlex}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "db_get") x.table = normalizeDbName(e.target.value);
            })
          }
        />
        <input
          value={b.column}
          placeholder={t.blocks.db.columnOptionalPlaceholder}
          className={dbFieldFlex}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "db_get") x.column = normalizeDbName(e.target.value);
            })
          }
        />
      </div>
      <input
        value={b.variable}
        placeholder={t.blocks.db.saveToVariablePlaceholder}
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_get") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.conditions}
        colPlaceholder={t.blocks.db.conditionColumnPlaceholder}
        valuePlaceholder={t.blocks.db.conditionValuePlaceholder}
        addLabel={t.blocks.db.addCondition}
        max={MAX_DB_PAIRS}
        onPatch={(i, patch) =>
          upd((x) => {
            if (x.type === "db_get") Object.assign(x.conditions[i] ?? {}, patch);
          })
        }
        onAdd={() =>
          upd((x) => {
            if (x.type === "db_get") x.conditions.push({ column: "", value: "" });
          })
        }
        onRemove={(i) =>
          upd((x) => {
            if (x.type === "db_get") x.conditions.splice(i, 1);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.db.getHint}</p>
    </div>
  );
}

export function DbUpdateEditor({ b, upd, cid }: BlockEditorProps<DbUpdateBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.table}
        placeholder={t.blocks.db.tableShortPlaceholder}
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_update") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-yellow-600 dark:text-yellow-400">
        {t.blocks.db.newValues}
      </p>
      <DbPairs
        pairs={b.values}
        colPlaceholder={t.blocks.db.columnPlaceholder}
        valuePlaceholder={t.blocks.db.valuePlaceholder}
        addLabel={t.blocks.db.addValue}
        max={MAX_DB_PAIRS}
        onPatch={(i, patch) =>
          upd((x) => {
            if (x.type === "db_update") Object.assign(x.values[i] ?? {}, patch);
          })
        }
        onAdd={() =>
          upd((x) => {
            if (x.type === "db_update") x.values.push({ column: "", value: "" });
          })
        }
        onRemove={(i) =>
          upd((x) => {
            if (x.type === "db_update") x.values.splice(i, 1);
          })
        }
      />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-yellow-600 dark:text-yellow-400">
        {t.blocks.db.conditions}
      </p>
      <DbPairs
        pairs={b.conditions}
        colPlaceholder={t.blocks.db.conditionColumnPlaceholder}
        valuePlaceholder={t.blocks.db.conditionValuePlaceholder}
        addLabel={t.blocks.db.addCondition}
        max={MAX_DB_PAIRS}
        onPatch={(i, patch) =>
          upd((x) => {
            if (x.type === "db_update") Object.assign(x.conditions[i] ?? {}, patch);
          })
        }
        onAdd={() =>
          upd((x) => {
            if (x.type === "db_update") x.conditions.push({ column: "", value: "" });
          })
        }
        onRemove={(i) =>
          upd((x) => {
            if (x.type === "db_update") x.conditions.splice(i, 1);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.db.updateHint}</p>
    </div>
  );
}

export function DbDeleteEditor({ b, upd, cid }: BlockEditorProps<DbDeleteBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.table}
        placeholder={t.blocks.db.tableShortPlaceholder}
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_delete") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.conditions}
        colPlaceholder={t.blocks.db.conditionColumnPlaceholder}
        valuePlaceholder={t.blocks.db.conditionValuePlaceholder}
        addLabel={t.blocks.db.addCondition}
        max={MAX_DB_PAIRS}
        onPatch={(i, patch) =>
          upd((x) => {
            if (x.type === "db_delete") Object.assign(x.conditions[i] ?? {}, patch);
          })
        }
        onAdd={() =>
          upd((x) => {
            if (x.type === "db_delete") x.conditions.push({ column: "", value: "" });
          })
        }
        onRemove={(i) =>
          upd((x) => {
            if (x.type === "db_delete") x.conditions.splice(i, 1);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.db.deleteHint}</p>
    </div>
  );
}
