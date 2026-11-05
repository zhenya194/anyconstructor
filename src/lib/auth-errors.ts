const MESSAGES: [string, string][] = [
  ["invalid login credentials", "Неверный email или пароль"],
  ["email not confirmed", "Email не подтверждён — проверьте почту"],
  ["user already registered", "Такой email уже зарегистрирован — войдите или сбросьте пароль"],
  ["already been registered", "Такой email уже зарегистрирован — войдите или сбросьте пароль"],
  ["password should be at least 6 characters", "Пароль должен быть не короче 6 символов"],
  ["new password should be different", "Новый пароль должен отличаться от старого"],
  ["signup requires a valid password", "Укажите пароль"],
  ["email address is invalid", "Некорректный email"],
  ["user not found", "Пользователь не найден"],
  ["rate limit exceeded", "Слишком много попыток — попробуйте позже"],
  ["weak password", "Слишком простой пароль"],
];

/** Maps Supabase auth errors to human-readable Russian messages. */
export function authErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const low = raw.toLowerCase();
  for (const [needle, message] of MESSAGES) {
    if (low.includes(needle)) return message;
  }
  return raw;
}
