import { createFileRoute, Link } from "@tanstack/react-router";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useEffect, useState } from "react";
import { getSessionUser } from "@/lib/auth";
import { useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const features = [
  [
    "Визуальные сценарии",
    "Перетаскивайте блоки сообщений, кнопок и условий — логика бота видна как схема.",
  ],
  [
    "Telegram и Discord",
    "Один редактор для двух платформ: соберите сценарий и выберите, где он будет жить.",
  ],
  ["Команды и роли", "Слэш-команды, кнопки и реакции — для чатов Telegram и серверов Discord."],
  ["Проекты в кабинете", "Все боты в одном месте: создавайте, редактируйте и храните черновики."],
  ["Шаблоны", "Готовые сценарии для магазина, записи и поддержки — запуск за пару кликов."],
  ["Предпросмотр", "Смотрите, как бот будет выглядеть в чате, ещё до запуска."],
];

const steps = [
  ["01", "Создайте проект", "Выберите платформу — Telegram или Discord — и дайте боту имя."],
  ["02", "Соберите сценарий", "Выберите шаблон или начните с чистого холста."],
  ["03", "Доработайте", "Меняйте тексты, кнопки и логику, пока бот не станет таким, как нужно."],
];

type ChatLine =
  | { kind: "bot"; text: string }
  | { kind: "user"; text: string }
  | { kind: "buttons"; items: string[] };

type MiniBot = {
  name: string;
  avatar: string;
  subtitle: string;
  chat: ChatLine[];
};

const miniBots: MiniBot[] = [
  {
    name: "Shop Bot",
    avatar: "B",
    subtitle: "бот",
    chat: [
      { kind: "bot", text: "Привет! 👋 Что хотите заказать?" },
      { kind: "buttons", items: ["☕ Кофе", "🥐 Выпечка", "🎁 Наборы", "📦 Мой заказ"] },
      { kind: "user", text: "☕ Кофе" },
      { kind: "bot", text: "Отлично! Капучино 250 ₽ — добавить в заказ?" },
    ],
  },
  {
    name: "Support Bot",
    avatar: "S",
    subtitle: "поддержка",
    chat: [
      { kind: "bot", text: "Здравствуйте! С чем вам помочь?" },
      {
        kind: "buttons",
        items: ["🔌 Не работает бот", "💳 Оплата", "👤 Мой аккаунт", "💬 Живой человек"],
      },
      { kind: "user", text: "🔌 Не работает бот" },
      { kind: "bot", text: "Опишите проблему — отвечу в течение 5 минут." },
    ],
  },
  {
    name: "Quiz Bot",
    avatar: "Q",
    subtitle: "мини-игра",
    chat: [
      { kind: "bot", text: "Раунд 1 из 5 🧠 Сколько будет 7 × 8?" },
      { kind: "buttons", items: ["48", "54", "56", "64"] },
      { kind: "user", text: "56" },
      { kind: "bot", text: "Верно! 🎉 +1 очко. Следующий вопрос через секунду." },
    ],
  },
  {
    name: "Delivery Bot",
    avatar: "D",
    subtitle: "доставка",
    chat: [
      { kind: "bot", text: "Ваш заказ №1042 уже в пути 🚚" },
      { kind: "buttons", items: ["📍 Где курьер", "📞 Позвонить", "🔁 Перенести", "❌ Отменить"] },
      { kind: "user", text: "📍 Где курьер" },
      { kind: "bot", text: "Курьер будет у вас сегодня до 18:00." },
    ],
  },
  {
    name: "Clinic Bot",
    avatar: "C",
    subtitle: "запись",
    chat: [
      { kind: "bot", text: "Добро пожаловать! Запись к врачу 🩺" },
      {
        kind: "buttons",
        items: ["🩺 Терапевт", "🦷 Стоматолог", "👁 Окулист", "📅 Мои записи"],
      },
      { kind: "user", text: "🦷 Стоматолог" },
      { kind: "bot", text: "Завтра есть свободно в 11:30 — записать?" },
    ],
  },
];

const BOT_ROTATE_MS = 8000;

function MiniBotCard({ bot }: { bot: MiniBot }) {
  return (
    <div className="rounded-3xl border bg-card p-5 shadow-2xl animate-in fade-in-0 duration-500">
      <div className="flex items-center gap-3 border-b pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
          {bot.avatar}
        </div>
        <div>
          <p className="font-semibold">{bot.name}</p>
          <p className="text-xs text-muted-foreground">{bot.subtitle}</p>
        </div>
      </div>
      <div className="space-y-3 py-5 text-sm">
        {bot.chat.map((line, i) => {
          if (line.kind === "buttons") {
            return (
              <div key={i} className="grid grid-cols-2 gap-2">
                {line.items.map((b) => (
                  <span key={b} className="rounded-xl bg-secondary py-2 text-center text-primary">
                    {b}
                  </span>
                ))}
              </div>
            );
          }
          if (line.kind === "user") {
            return (
              <p
                key={i}
                className="ml-auto max-w-[60%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-primary-foreground"
              >
                {line.text}
              </p>
            );
          }
          return (
            <p key={i} className="max-w-[80%] rounded-2xl rounded-tl-sm bg-bubble px-4 py-2.5">
              {line.text}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function Index() {
  const [signedIn, setSignedIn] = useState(false);
  const [botIndex, setBotIndex] = useState(0);
  const { t } = useTranslation();
  useEffect(() => {
    getSessionUser().then((user) => setSignedIn(!!user));
  }, []);
  useEffect(() => {
    // Стартуем с рандомного бота и меняем их по порядку каждые 8 секунд.
    setBotIndex(Math.floor(Math.random() * miniBots.length));
    const id = setInterval(() => setBotIndex((i) => (i + 1) % miniBots.length), BOT_ROTATE_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="font-display text-xl font-bold">
          Bot<span className="text-primary">Forge</span>
        </span>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link
            to={signedIn ? "/dashboard" : "/auth"}
            className="rounded-full bg-secondary px-5 py-2 text-sm font-semibold hover:bg-muted"
          >
            {signedIn ? t.landing.dashboard : t.landing.signIn}
          </Link>
        </div>
      </header>

      <section className="bg-glow">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 md:grid-cols-2 md:py-28">
          <div>
            <span className="inline-block rounded-full border px-3 py-1 text-xs text-muted-foreground">
              {t.landing.badge}
            </span>
            <h1 className="mt-6 text-4xl font-bold leading-tight md:text-6xl">
              {t.landing.heroTitle1}
              <br />
              {t.landing.heroTitle2}
            </h1>
            <p className="mt-6 max-w-md text-lg text-muted-foreground">{t.landing.heroSubtitle}</p>
            <div id="start" className="mt-10 flex flex-wrap gap-4">
              <Link
                to="/dashboard"
                className="rounded-full bg-primary px-7 py-3.5 font-semibold text-primary-foreground transition hover:opacity-90"
              >
                {t.landing.createFree}
              </Link>
              <a
                href="#how"
                className="rounded-full border px-7 py-3.5 font-semibold hover:bg-secondary"
              >
                {t.landing.howItWorks}
              </a>
            </div>
          </div>

          <MiniBotCard key={botIndex} bot={miniBots[botIndex]} />
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-6 py-24">
        <h2 className="text-3xl font-bold md:text-4xl">{t.landing.featuresTitle}</h2>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(([title, d]) => (
            <div
              key={title}
              className="rounded-2xl border bg-card p-6 transition hover:border-primary"
            >
              <h3 className="text-lg font-semibold">{title}</h3>
              <p className="mt-3 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 pb-24">
        <h2 className="text-3xl font-bold md:text-4xl">{t.landing.stepsTitle}</h2>
        <div className="mt-12 grid gap-8 md:grid-cols-3">
          {steps.map(([n, title, d]) => (
            <div key={n}>
              <span className="font-display text-5xl font-bold text-accent">{n}</span>
              <h3 className="mt-4 text-xl font-semibold">{title}</h3>
              <p className="mt-2 text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        © 2026 BotForge
      </footer>
    </div>
  );
}
