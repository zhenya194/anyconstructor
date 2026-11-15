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
        placeholder="напр. contact_phone"
        maxLength={MAX_STEP_NAME}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "fsm_set") x.step = normalizeStepName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">
        Запоминает, на каком шаге диалога остановился пользователь.
      </p>
    </div>
  );
}

export function FsmResetEditor({ b, upd, cid }: BlockEditorProps<FsmResetBlock>) {
  const { t } = useTranslation();
  return (
    <p className="text-xs text-muted-foreground">
      Стирает текущий шаг пользователя — следующие сообщения больше не будут обрабатываться как
      часть этого диалога.
    </p>
  );
}

export function FsmIfEditor({ b, upd, cid }: BlockEditorProps<FsmIfBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.step}
        placeholder="напр. contact_phone"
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
          emptyText: "Перетащите сюда блоки для этого шага",
          footerNote: "Выполняется, только если пользователь на этом шаге",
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
        placeholder="напр. contact_phone"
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
          Переменная для текста сообщения
        </span>
        <input
          value={b.variable}
          placeholder="необязательно, напр. answer"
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
          emptyText: "Перетащите сюда блоки — они выполнятся на любое сообщение пользователя",
          footerNote: "Срабатывает на любое сообщение на этом шаге",
        }}
      />
    </div>
  );
}
