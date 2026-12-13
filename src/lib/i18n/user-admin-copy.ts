/**
 * UI copy for the administrator user directory. Russian and English are
 * provided; other locales fall back to English so the panel never breaks.
 */
import type { Locale } from "./types";

export type UserAdminCopy = {
  title: string;
  hint: string;
  searchPlaceholder: string;
  loading: string;
  empty: string;
  noMatches: string;
  total: (count: number) => string;
  user: string;
  created: string;
  bots: string;
  hosted: string;
  quota: string;
  status: string;
  actions: string;
  statusActive: string;
  statusBanned: string;
  statusAdmin: string;
  open: string;
  close: string;
  previous: string;
  next: string;
  page: (page: number, total: number) => string;
  detailTitle: string;
  detailHint: string;
  ownedBots: (count: number) => string;
  sharedBots: (count: number) => string;
  templates: (count: number) => string;
  noBots: string;
  bot: string;
  platform: string;
  botCreated: string;
  hosting: string;
  notHosted: string;
  quotaTitle: string;
  quotaHint: (fallback: number) => string;
  quotaLabel: string;
  quotaPlaceholder: (fallback: number) => string;
  quotaDefault: (fallback: number) => string;
  saveQuota: string;
  quotaSaved: string;
  quotaNow: (quota: number) => string;
  /** Hosted-bot allowance from .env; zero means unlimited. */
  hostedLimit: (limit: number) => string;
  banTitle: string;
  banHint: string;
  banReasonPlaceholder: string;
  banAction: string;
  unbanAction: string;
  bannedToast: string;
  unbannedToast: string;
  bannedAt: (date: string) => string;
  banReason: string;
  adminProtected: string;
  self: string;
};

const EN: UserAdminCopy = {
  title: "Users",
  hint: "Search accounts, block abusive users, inspect their bots and adjust bot quotas.",
  searchPlaceholder: "Search by email or name",
  loading: "Loading users…",
  empty: "No users yet.",
  noMatches: "No users match this search.",
  total: (count) => `Users: ${count}`,
  user: "User",
  created: "Created",
  bots: "Bots",
  hosted: "Hosted",
  quota: "Quota",
  status: "Status",
  actions: "Actions",
  statusActive: "Active",
  statusBanned: "Blocked",
  statusAdmin: "Admin",
  open: "Manage",
  close: "Close",
  previous: "Previous",
  next: "Next",
  page: (page, total) => `Page ${page} of ${total}`,
  detailTitle: "Account details",
  detailHint: "Owned bots, allowance and moderation actions for this account.",
  ownedBots: (count) => `Owned bots: ${count}`,
  sharedBots: (count) => `Shared with this user: ${count}`,
  templates: (count) => `Templates: ${count}`,
  noBots: "This user has no bots.",
  bot: "Bot",
  platform: "Platform",
  botCreated: "Created",
  hosting: "Hosting",
  notHosted: "Not hosted",
  quotaTitle: "Bot quota",
  quotaHint: (fallback) =>
    `Maximum number of bots this account may own. Empty restores the default (${fallback}).`,
  quotaLabel: "Bot limit",
  quotaPlaceholder: (fallback) => `Default (${fallback})`,
  quotaDefault: (fallback) => `Default: ${fallback}`,
  saveQuota: "Save quota",
  quotaSaved: "Bot quota saved",
  quotaNow: (quota) => `Current limit: ${quota}`,
  hostedLimit: (limit) => (limit === 0 ? "Hosting: unlimited" : `Hosting: up to ${limit} at once`),
  banTitle: "Block account",
  banHint:
    "Blocking signs the user out everywhere and stops their hosted bots. They cannot sign in until unblocked.",
  banReasonPlaceholder: "Reason (optional, visible only to administrators)",
  banAction: "Block account",
  unbanAction: "Unblock account",
  bannedToast: "Account blocked",
  unbannedToast: "Account unblocked",
  bannedAt: (date) => `Blocked at ${date}`,
  banReason: "Reason",
  adminProtected: "Administrator accounts cannot be blocked.",
  self: "This is your account.",
};

const RU: UserAdminCopy = {
  title: "Пользователи",
  hint: "Поиск аккаунтов, блокировка нарушителей, их боты и настройка квот на ботов.",
  searchPlaceholder: "Поиск по email или имени",
  loading: "Загрузка пользователей…",
  empty: "Пользователей пока нет.",
  noMatches: "По этому запросу пользователи не найдены.",
  total: (count) => `Пользователей: ${count}`,
  user: "Пользователь",
  created: "Регистрация",
  bots: "Боты",
  hosted: "На хостинге",
  quota: "Квота",
  status: "Статус",
  actions: "Действия",
  statusActive: "Активен",
  statusBanned: "Заблокирован",
  statusAdmin: "Админ",
  open: "Управлять",
  close: "Закрыть",
  previous: "Назад",
  next: "Вперёд",
  page: (page, total) => `Страница ${page} из ${total}`,
  detailTitle: "Данные аккаунта",
  detailHint: "Боты пользователя, лимиты и действия модерации для этого аккаунта.",
  ownedBots: (count) => `Своих ботов: ${count}`,
  sharedBots: (count) => `Доступ к чужим ботам: ${count}`,
  templates: (count) => `Шаблонов: ${count}`,
  noBots: "У этого пользователя нет ботов.",
  bot: "Бот",
  platform: "Платформа",
  botCreated: "Создан",
  hosting: "Хостинг",
  notHosted: "Не на хостинге",
  quotaTitle: "Квота ботов",
  quotaHint: (fallback) =>
    `Сколько ботов может создать этот аккаунт. Пустое поле — значение по умолчанию (${fallback}).`,
  quotaLabel: "Лимит ботов",
  quotaPlaceholder: (fallback) => `По умолчанию (${fallback})`,
  quotaDefault: (fallback) => `По умолчанию: ${fallback}`,
  saveQuota: "Сохранить квоту",
  quotaSaved: "Квота ботов сохранена",
  quotaNow: (quota) => `Текущий лимит: ${quota}`,
  hostedLimit: (limit) =>
    limit === 0 ? "Хостинг: без ограничений" : `Хостинг: не более ${limit} одновременно`,
  banTitle: "Блокировка аккаунта",
  banHint:
    "Блокировка завершает все сессии и останавливает ботов на хостинге. Вход будет недоступен до разблокировки.",
  banReasonPlaceholder: "Причина (необязательно, видна только администраторам)",
  banAction: "Заблокировать",
  unbanAction: "Разблокировать",
  bannedToast: "Аккаунт заблокирован",
  unbannedToast: "Аккаунт разблокирован",
  bannedAt: (date) => `Заблокирован ${date}`,
  banReason: "Причина",
  adminProtected: "Аккаунты администраторов нельзя заблокировать.",
  self: "Это ваш аккаунт.",
};

export function userAdminCopy(locale: Locale | string | null | undefined): UserAdminCopy {
  return locale === "ru" ? RU : EN;
}
