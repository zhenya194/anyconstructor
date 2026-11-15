import { useTranslation } from "@/lib/i18n";
import { X } from "lucide-react";
import {
  clampPollOptionCount,
  clampQuizCorrect,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  type PollBlock,
  type QuizBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";

export function PollEditor({ b, upd, cid }: BlockEditorProps<PollBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.question}
        placeholder="Вопрос опроса"
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "poll") x.question = e.target.value;
          })
        }
      />
      <div className="space-y-2">
        {b.options.map((opt, i) => (
          <div
            key={i}
            className="flex items-center rounded-lg border bg-card pr-1 focus-within:border-primary"
          >
            <input
              value={opt}
              placeholder={`Вариант ${i + 1}`}
              className="w-full bg-transparent px-3 py-1.5 text-sm outline-none"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "poll") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > MIN_POLL_OPTIONS && (
              <IconBtn
                label="Убрать вариант"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "poll") x.options.splice(i, 1);
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            )}
          </div>
        ))}
        {b.options.length < MAX_POLL_OPTIONS && (
          <button
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "poll")
                  x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            + Вариант
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Telegram: от {MIN_POLL_OPTIONS} до {MAX_POLL_OPTIONS} вариантов ответа.
      </p>
    </div>
  );
}

export function QuizEditor({ b, upd, cid }: BlockEditorProps<QuizBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.question}
        placeholder="Вопрос викторины"
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "quiz") x.question = e.target.value;
          })
        }
      />
      <div className="space-y-2">
        {b.options.map((opt, i) => (
          <div
            key={i}
            className="flex items-center gap-1 rounded-lg border bg-card pr-1 focus-within:border-primary"
          >
            <input
              type="radio"
              name={`quiz-correct-${b.id}`}
              checked={b.correct === i}
              className="ml-2 accent-primary"
              title="Верный ответ"
              onChange={() =>
                upd((x) => {
                  if (x.type === "quiz") x.correct = i;
                })
              }
            />
            <input
              value={opt}
              placeholder={`Вариант ${i + 1}`}
              className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > MIN_POLL_OPTIONS && (
              <IconBtn
                label="Убрать вариант"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "quiz") {
                      x.options.splice(i, 1);
                      x.correct = clampQuizCorrect(x.correct, x.options.length);
                    }
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            )}
          </div>
        ))}
        {b.options.length < MAX_POLL_OPTIONS && (
          <button
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "quiz")
                  x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            + Вариант
          </button>
        )}
      </div>
      <input
        value={b.explanation}
        placeholder="Пояснение после ответа (необязательно)"
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "quiz") x.explanation = e.target.value;
          })
        }
      />
      <p className="text-xs text-muted-foreground">
        Викторина Telegram: один верный вариант, отмечен точкой слева.
      </p>
    </div>
  );
}
