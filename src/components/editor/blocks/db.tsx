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
        placeholder="Таблица, напр. users"
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_insert") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.values}
        colPlaceholder="Столбец"
        valuePlaceholder="Значение, можно {переменную}"
        addLabel="+ Значение"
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
      <p className="text-xs text-muted-foreground">
        Добавит строку в таблицу. Таблица создаётся блоком «База данных» в Инициализации.
      </p>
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
          placeholder="Таблица"
          className={dbFieldFlex}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "db_get") x.table = normalizeDbName(e.target.value);
            })
          }
        />
        <input
          value={b.column}
          placeholder="Столбец (пусто = первый)"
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
        placeholder="Сохранить в переменную, напр. user_name"
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_get") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.conditions}
        colPlaceholder="Столбец условия"
        valuePlaceholder="Значение"
        addLabel="+ Условие"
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
      <p className="text-xs text-muted-foreground">
        Найдёт первую подходящую строку и запишет значение в переменную. Без условий — первая строка
        таблицы.
      </p>
    </div>
  );
}

export function DbUpdateEditor({ b, upd, cid }: BlockEditorProps<DbUpdateBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.table}
        placeholder="Таблица"
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_update") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-yellow-600 dark:text-yellow-400">
        Новые значения
      </p>
      <DbPairs
        pairs={b.values}
        colPlaceholder="Столбец"
        valuePlaceholder="Значение, можно {переменную}"
        addLabel="+ Значение"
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
        Условия
      </p>
      <DbPairs
        pairs={b.conditions}
        colPlaceholder="Столбец условия"
        valuePlaceholder="Значение"
        addLabel="+ Условие"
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
      <p className="text-xs text-muted-foreground">
        Изменит строки, подходящие под условия. Без условий — все строки таблицы.
      </p>
    </div>
  );
}

export function DbDeleteEditor({ b, upd, cid }: BlockEditorProps<DbDeleteBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.table}
        placeholder="Таблица"
        className={dbField}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "db_delete") x.table = normalizeDbName(e.target.value);
          })
        }
      />
      <DbPairs
        pairs={b.conditions}
        colPlaceholder="Столбец условия"
        valuePlaceholder="Значение"
        addLabel="+ Условие"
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
      <p className="text-xs text-muted-foreground">
        Удалит строки по условиям. Без условий — удалит все записи таблицы.
      </p>
    </div>
  );
}
