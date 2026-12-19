import { useTranslation } from "@/lib/i18n";
import { X } from "lucide-react";
import { toast } from "sonner";
import {
  clampPollOptionCount,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  type PollBlock,
  type QuizBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";

export function PollEditor({ b, upd }: BlockEditorProps<PollBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.question}
        placeholder={t.blocks.poll.questionPlaceholder}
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
            className="flex min-w-0 items-center rounded-lg border bg-card pr-1 focus-within:border-primary"
          >
            <input
              value={opt}
              placeholder={t.blocks.poll.optionPlaceholder(i + 1)}
              className="w-full min-w-0 bg-transparent px-3 py-1.5 text-sm outline-none"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "poll") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > MIN_POLL_OPTIONS && (
              <IconBtn
                label={t.blocks.poll.removeOption}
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
                  x.options.push(
                    t.blocks.poll.optionPlaceholder(clampPollOptionCount(x.options.length + 1)),
                  );
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            {t.blocks.poll.addOption}
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t.blocks.poll.hint(MIN_POLL_OPTIONS, MAX_POLL_OPTIONS)}
      </p>
    </div>
  );
}

export function QuizEditor({ b, upd }: BlockEditorProps<QuizBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.question}
        placeholder={t.blocks.quiz.questionPlaceholder}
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
            className="flex min-w-0 items-center gap-1 rounded-lg border bg-card pr-1 focus-within:border-primary"
          >
            <input
              type="radio"
              name={`quiz-correct-${b.id}`}
              checked={b.correct === i}
              className="ml-2 accent-primary"
              title={t.blocks.quiz.correctAnswer}
              onChange={() =>
                upd((x) => {
                  if (x.type === "quiz") x.correct = i;
                })
              }
            />
            <input
              value={opt}
              placeholder={t.blocks.poll.optionPlaceholder(i + 1)}
              className="w-full min-w-0 bg-transparent px-2 py-1.5 text-sm outline-none"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > MIN_POLL_OPTIONS && (
              <IconBtn
                label={t.blocks.poll.removeOption}
                onClick={() => {
                  if (b.options.length <= MIN_POLL_OPTIONS) {
                    // Defensive: never drop below the minimum number of options.
                    toast.error(t.blocks.poll.hint(MIN_POLL_OPTIONS, MAX_POLL_OPTIONS));
                    return;
                  }
                  upd((x) => {
                    if (x.type === "quiz") {
                      // Fix the answer index before the splice shifts the options:
                      // the option sliding into the removed slot becomes the answer.
                      if (x.correct === i) {
                        x.correct = Math.max(0, Math.min(x.options.length - 2, i));
                      } else if (x.correct > i) {
                        x.correct -= 1;
                      }
                      x.options.splice(i, 1);
                    }
                  });
                }}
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
                  x.options.push(
                    t.blocks.poll.optionPlaceholder(clampPollOptionCount(x.options.length + 1)),
                  );
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            {t.blocks.poll.addOption}
          </button>
        )}
      </div>
      <input
        value={b.explanation}
        placeholder={t.blocks.quiz.explanationPlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "quiz") x.explanation = e.target.value;
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.quiz.hint}</p>
    </div>
  );
}
