/**
 * Mail copy for hosting reliability alerts. Kept separate from the shared
 * translation bundle so adding an alert kind does not require touching all
 * locales; every locale missing here falls back to English.
 */
import type { Locale } from "./types";

export type HostingMailKind = "unhealthy" | "recovered";

type Copy = {
  subject: (bot: string) => string;
  body: (bot: string, detail: string, link: string, settingsLink: string) => string;
};

const EN: Record<HostingMailKind, Copy> = {
  unhealthy: {
    subject: (bot) => `Bot "${bot}" is not responding`,
    body: (bot, detail, link, settingsLink) =>
      `The health check for bot "${bot}" kept failing, so hosting is restarting it.\n\n` +
      `Last error:\n${detail}\n\nBot page: ${link}\n\n` +
      `If restarts do not help, open the bot page and check its logs.` +
      (settingsLink
        ? `\n\nYou can turn off these emails in your notification settings:\n${settingsLink}`
        : ""),
  },
  recovered: {
    subject: (bot) => `Bot "${bot}" is running again`,
    body: (bot, _detail, link, settingsLink) =>
      `The health check for bot "${bot}" is passing again — the bot is back online.\n\n` +
      `Bot page: ${link}` +
      (settingsLink
        ? `\n\nYou can turn off these emails in your notification settings:\n${settingsLink}`
        : ""),
  },
};

const RU: Record<HostingMailKind, Copy> = {
  unhealthy: {
    subject: (bot) => `Бот «${bot}» не отвечает`,
    body: (bot, detail, link, settingsLink) =>
      `Проверка работоспособности бота «${bot}» несколько раз подряд завершилась ошибкой — хостинг перезапускает его.\n\n` +
      `Последняя ошибка:\n${detail}\n\nСтраница бота: ${link}\n\n` +
      `Если перезапуски не помогают, откройте страницу бота и посмотрите логи.` +
      (settingsLink
        ? `\n\nОтключить такие письма можно в настройках уведомлений:\n${settingsLink}`
        : ""),
  },
  recovered: {
    subject: (bot) => `Бот «${bot}» снова работает`,
    body: (bot, _detail, link, settingsLink) =>
      `Проверка работоспособности бота «${bot}» снова проходит — бот онлайн.\n\nСтраница бота: ${link}` +
      (settingsLink
        ? `\n\nОтключить такие письма можно в настройках уведомлений:\n${settingsLink}`
        : ""),
  },
};

export function hostingMail(
  locale: Locale | string | null | undefined,
  kind: HostingMailKind,
  botName: string,
  detail: string,
  link: string,
  settingsLink = "",
): { subject: string; text: string } {
  const table = locale === "ru" ? RU : EN;
  const copy = table[kind];
  return {
    subject: copy.subject(botName),
    text: copy.body(botName, detail || "—", link, settingsLink),
  };
}
