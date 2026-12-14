/**
 * UI copy for the hosting reliability features (delivery mode, health checks,
 * alerts, admin monitoring). Russian and English are provided; other locales
 * fall back to English so a new operational string never breaks a locale build.
 */
import type { Locale } from "./types";

export type HostingCopy = {
  modeLabel: string;
  modePolling: string;
  modeWebhook: string;
  pollingHint: string;
  webhookHint: string;
  healthLabel: string;
  healthOk: string;
  healthFailed: string;
  healthUnknown: string;
  restarts: (count: number) => string;
  alertsTitle: string;
  noAlerts: string;
  alertKinds: Record<string, string>;
  admin: {
    settingsTitle: string;
    settingsHint: string;
    save: string;
    saved: string;
    loading: string;
    memoryTelegram: string;
    memoryDiscord: string;
    cpuPercent: string;
    resourcePoll: string;
    stable: string;
    maxRestarts: string;
    healthCheck: string;
    healthThreshold: string;
    logKeep: string;
    logRotate: string;
    logRotateFiles: string;
    webhookEnabled: string;
    pythonPath: string;
    pythonHint: string;
    aiTitle: string;
    aiHint: string;
    aiProvider: string;
    aiModel: string;
    aiModelDefault: string;
    aiModelHint: string;
    aiFree: string;
    aiPaid: string;
    monitorTitle: string;
    monitorHint: string;
    empty: string;
    bot: string;
    owner: string;
    status: string;
    mode: string;
    health: string;
    restartsColumn: string;
    logs: string;
    alertsTitle: string;
    noAlerts: string;
  };
};

const EN: HostingCopy = {
  modeLabel: "Update delivery",
  modePolling: "Long polling",
  modeWebhook: "Webhook",
  pollingHint: "The bot keeps a long-polling connection. Works everywhere, no public URL needed.",
  webhookHint:
    "Telegram posts updates to this app, which forwards them to the bot. Requires APP_BASE_URL (public HTTPS) and a restart. Discord always uses the gateway.",
  healthLabel: "Health",
  healthOk: "OK",
  healthFailed: "Not responding",
  healthUnknown: "Not checked yet",
  restarts: (count) => `Restarts: ${count}`,
  alertsTitle: "Recent alerts",
  noAlerts: "No alerts",
  alertKinds: {
    down: "Stopped",
    unhealthy: "Unhealthy",
    recovered: "Recovered",
    restart_gave_up: "Restart gave up",
    resource_limit: "Resource limit",
  },
  admin: {
    settingsTitle: "Hosting & monitoring",
    settingsHint:
      "Operational settings are stored in the database and apply to newly started bots. Credentials stay in .env.",
    save: "Save settings",
    saved: "Settings saved",
    loading: "Loading…",
    memoryTelegram: "Telegram memory limit, MiB",
    memoryDiscord: "Discord memory limit, MiB",
    cpuPercent: "CPU limit, % of one core",
    resourcePoll: "Resource check interval, ms",
    stable: "Stable uptime before resetting retries, ms",
    maxRestarts: "Max consecutive restarts",
    healthCheck: "Health-check interval, ms",
    healthThreshold: "Failed health checks before restart",
    logKeep: "Log lines kept per bot",
    logRotate: "Rotate log after, bytes",
    logRotateFiles: "Rotated log files kept",
    webhookEnabled: "Allow Telegram webhook mode",
    pythonPath: "Python interpreter",
    pythonHint: "Empty = auto-detect (python3 / python).",
    aiTitle: "AI assistant",
    aiHint: "Provider and model for the in-editor assistant. API keys are set in .env only.",
    aiProvider: "Provider",
    aiModel: "Model",
    aiModelDefault: "Provider default",
    aiModelHint: "Free OpenRouter models are listed first.",
    aiFree: "Free",
    aiPaid: "Paid",
    monitorTitle: "Hosted bots",
    monitorHint: "Live status, health checks, restarts and log volume per bot.",
    empty: "No bots have been hosted yet.",
    bot: "Bot",
    owner: "Owner",
    status: "Status",
    mode: "Mode",
    health: "Health",
    restartsColumn: "Restarts",
    logs: "Log lines",
    alertsTitle: "Hosting alerts",
    noAlerts: "No alerts",
  },
};

const RU: HostingCopy = {
  modeLabel: "Доставка обновлений",
  modePolling: "Long polling",
  modeWebhook: "Webhook",
  pollingHint: "Бот держит постоянное соединение. Работает везде, публичный URL не нужен.",
  webhookHint:
    "Telegram присылает обновления в приложение, а оно передаёт их боту. Нужен APP_BASE_URL (публичный HTTPS) и перезапуск. Discord всегда работает через шлюз.",
  healthLabel: "Проверка",
  healthOk: "В норме",
  healthFailed: "Не отвечает",
  healthUnknown: "Ещё не проверялся",
  restarts: (count) => `Перезапусков: ${count}`,
  alertsTitle: "Последние алерты",
  noAlerts: "Алертов нет",
  alertKinds: {
    down: "Остановлен",
    unhealthy: "Не отвечает",
    recovered: "Восстановлен",
    restart_gave_up: "Перезапуск сдался",
    resource_limit: "Лимит ресурсов",
  },
  admin: {
    settingsTitle: "Хостинг и мониторинг",
    settingsHint:
      "Рабочие настройки хранятся в базе и применяются к новым запускам ботов. Секреты остаются в .env.",
    save: "Сохранить настройки",
    saved: "Настройки сохранены",
    loading: "Загрузка…",
    memoryTelegram: "Лимит памяти Telegram, МиБ",
    memoryDiscord: "Лимит памяти Discord, МиБ",
    cpuPercent: "Лимит CPU, % одного ядра",
    resourcePoll: "Интервал проверки ресурсов, мс",
    stable: "Стабильная работа до сброса попыток, мс",
    maxRestarts: "Максимум перезапусков подряд",
    healthCheck: "Интервал health-check, мс",
    healthThreshold: "Ошибок health-check до перезапуска",
    logKeep: "Строк логов на бота",
    logRotate: "Ротация лога после, байт",
    logRotateFiles: "Ротированных файлов лога",
    webhookEnabled: "Разрешить webhook для Telegram",
    pythonPath: "Интерпретатор Python",
    pythonHint: "Пусто — автоопределение (python3 / python).",
    aiTitle: "ИИ-ассистент",
    aiHint: "Провайдер и модель для ассистента в редакторе. API-ключи задаются только в .env.",
    aiProvider: "Провайдер",
    aiModel: "Модель",
    aiModelDefault: "Модель провайдера по умолчанию",
    aiModelHint: "Бесплатные модели OpenRouter идут первыми.",
    aiFree: "Бесплатно",
    aiPaid: "Платно",
    monitorTitle: "Боты на хостинге",
    monitorHint: "Статус, health-check, перезапуски и объём логов по каждому боту.",
    empty: "Пока никто не запускал ботов на хостинге.",
    bot: "Бот",
    owner: "Владелец",
    status: "Статус",
    mode: "Режим",
    health: "Проверка",
    restartsColumn: "Перезапуски",
    logs: "Строк логов",
    alertsTitle: "Алерты хостинга",
    noAlerts: "Алертов нет",
  },
};

export function hostingCopy(locale: Locale | string | null | undefined): HostingCopy {
  return locale === "ru" ? RU : EN;
}
