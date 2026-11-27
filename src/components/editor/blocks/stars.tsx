import { useTranslation } from "@/lib/i18n";
import {
  clampStarsAmount,
  normalizeVariableName,
  MAX_STARS_DESCRIPTION,
  MAX_STARS_PAYLOAD,
  MAX_STARS_TITLE,
  MIN_STARS_AMOUNT,
  MAX_STARS_AMOUNT,
  type StarsInvoiceBlock,
  type StarsRefundBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";

/** Telegram Stars invoice: one product and its price in Stars (currency XTR). */
export function StarsInvoiceEditor({ b, upd }: BlockEditorProps<StarsInvoiceBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.title}
        maxLength={MAX_STARS_TITLE}
        placeholder={t.blocks.starsInvoice.titlePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "stars_invoice") x.title = e.target.value;
          })
        }
      />
      <textarea
        value={b.description}
        rows={2}
        maxLength={MAX_STARS_DESCRIPTION}
        placeholder={t.blocks.starsInvoice.descriptionPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "stars_invoice") x.description = e.target.value;
          })
        }
      />
      <input
        value={b.payload}
        maxLength={MAX_STARS_PAYLOAD}
        placeholder={t.blocks.starsInvoice.payloadPlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "stars_invoice") x.payload = e.target.value;
          })
        }
      />
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="shrink-0">{t.blocks.starsInvoice.amountLabel}</span>
        <input
          type="number"
          min={MIN_STARS_AMOUNT}
          max={MAX_STARS_AMOUNT}
          value={b.amount}
          className={`${field} w-28`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "stars_invoice") x.amount = clampStarsAmount(Number(e.target.value));
            })
          }
        />
        <span>⭐</span>
      </label>
      <p className="text-xs text-muted-foreground">{t.blocks.starsInvoice.hint}</p>
    </div>
  );
}

/** Refunds a paid Stars invoice using the values the «Оплата Stars» trigger saved. */
export function StarsRefundEditor({ b, upd }: BlockEditorProps<StarsRefundBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.chargeVariable}
        placeholder={t.blocks.starsRefund.chargePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "stars_refund") x.chargeVariable = normalizeVariableName(e.target.value);
          })
        }
      />
      <input
        value={b.payerVariable}
        placeholder={t.blocks.starsRefund.payerPlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "stars_refund") x.payerVariable = normalizeVariableName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.starsRefund.hint}</p>
    </div>
  );
}
