import { createServerFn } from "@tanstack/react-start";

export type DemoSignupInput = { email: string; password: string; name: string };
export type DemoAuthResult = { ok: true } | { ok: false; error: string };

/**
 * Temporary demo sign-up: creates a Supabase user with a pre-confirmed email so
 * fictional data works without any inbox access. If the address is already taken,
 * the account is re-confirmed and re-passworded to the submitted values.
 */
export const demoSignUp = createServerFn({ method: "POST" })
  .validator((input: unknown): DemoSignupInput => {
    const i = input as Partial<DemoSignupInput> | null;
    const email = typeof i?.email === "string" ? i.email.trim() : "";
    const password = typeof i?.password === "string" ? i.password : "";
    if (!email.includes("@")) throw new Error("Некорректный email");
    if (password.length < 6) throw new Error("Пароль должен быть не короче 6 символов");
    return { email, password, name: typeof i?.name === "string" ? i.name.trim() : "" };
  })
  .handler(async ({ data }): Promise<DemoAuthResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const attributes = {
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: data.name ? { display_name: data.name } : {},
    };
    try {
      const { error } = await supabaseAdmin.auth.admin.createUser(attributes);
      if (!error) return { ok: true };
      if (!/already.*registered|already exists/i.test(error.message))
        return { ok: false, error: error.message };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }

    // The address is taken (possibly by an unconfirmed user from the old flow):
    // confirm it and force the submitted password so the sign-in always works.
    try {
      const existing = await findUserByEmail(data.email);
      if (!existing) return { ok: false, error: "Такой email уже зарегистрирован" };
      const { error } = await supabaseAdmin.auth.admin.updateUserById(existing, {
        password: data.password,
        email_confirm: true,
        user_metadata: data.name ? { display_name: data.name } : {},
      });
      return error ? { ok: false, error: error.message } : { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

/**
 * Confirms an existing user's email without touching the password — lets the sign-in
 * form bypass the confirmation letter for accounts that are still unconfirmed.
 */
export const demoConfirmEmail = createServerFn({ method: "POST" })
  .validator((input: unknown): { email: string } => {
    const i = input as Partial<DemoSignupInput> | null;
    const email = typeof i?.email === "string" ? i.email.trim() : "";
    if (!email.includes("@")) throw new Error("Некорректный email");
    return { email };
  })
  .handler(async ({ data }): Promise<DemoAuthResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      const existing = await findUserByEmail(data.email);
      if (!existing) return { ok: false, error: "Пользователь не найден" };
      const { error } = await supabaseAdmin.auth.admin.updateUserById(existing, {
        email_confirm: true,
      });
      return error ? { ok: false, error: error.message } : { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

async function findUserByEmail(email: string): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const target = email.toLowerCase();
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(error.message);
    const match = data.users.find((u) => (u.email ?? "").toLowerCase() === target);
    if (match) return match.id;
    if (data.users.length < 100) break;
  }
  return null;
}
