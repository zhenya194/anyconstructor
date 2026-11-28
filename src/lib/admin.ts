import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import type { TemplateReview } from "./db.server";
import type { TemplateStatus } from "./templates";

export type { TemplateReview };

/** Resolves the signed-in administrator or throws a localized error code. */
async function requireAdmin() {
  const db = await import("./db.server");
  const user = db.currentSessionUser();
  if (!user) throw appError("unauthorized");
  if (!user.is_admin) throw appError("adminOnly");
  return { db, user };
}

/** Every submitted public template, pending ones first. */
export const listTemplateReviews = createServerFn({ method: "POST" }).handler(
  async (): Promise<TemplateReview[]> => {
    const { db } = await requireAdmin();
    return db.listTemplatesForReview();
  },
);

/** Approves or rejects one submitted template. */
export const reviewTemplate = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; decision: "approve" | "reject" } => {
    const i = input as { id?: unknown; decision?: unknown } | null;
    const id = typeof i?.id === "string" ? i.id.trim() : "";
    if (!id) throw appError("invalidTemplateId");
    if (i?.decision !== "approve" && i?.decision !== "reject") {
      throw appError("invalidTemplateId");
    }
    return { id, decision: i.decision };
  })
  .handler(async ({ data }): Promise<{ ok: true; status: TemplateStatus }> => {
    const { db } = await requireAdmin();
    const status: TemplateStatus = data.decision === "approve" ? "approved" : "rejected";
    if (!db.setTemplateStatus(data.id, status)) throw appError("templateNotFound");
    return { ok: true, status };
  });
