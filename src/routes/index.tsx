import { createFileRoute, Link } from "@tanstack/react-router";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useEffect, useState } from "react";
import { getSessionUser } from "@/lib/auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BotForge — конструктор ботов для Telegram и Discord" },
      {
        name: "description",
        content:
          "Собирайте ботов для Telegram и Discord в визуальном редакторе — без программирования.",
      },
      { property: "og:title", content: "BotForge — конструктор ботов для Telegram и Discord" },
      {
        property: "og:description",
        content: "Визуальный конструктор ботов для Telegram и Discord.",
      },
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

function Index() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    getSessionUser().then((user) => setSignedIn(!!user));
  }, []);
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="font-display text-xl font-bold">
          Bot<span className="text-primary">Forge</span>
        </span>
        <nav className="hidden gap-8 text-sm text-muted-foreground md:flex">
          <a href="#features" className="hover:text-foreground">
            Возможности
          </a>
          <a href="#how" className="hover:text-foreground">
            Как это работает
          </a>
        </nav>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link
            to={signedIn ? "/dashboard" : "/auth"}
            className="rounded-full bg-secondary px-5 py-2 text-sm font-semibold hover:bg-muted"
          >
            {signedIn ? "Личный кабинет" : "Войти"}
          </Link>
        </div>
      </header>

      <section className="bg-glow">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 md:grid-cols-2 md:py-28">
          <div>
            <span className="inline-block rounded-full border px-3 py-1 text-xs text-muted-foreground">
              Telegram · Discord · Без кода
            </span>
            <h1 className="mt-6 text-4xl font-bold leading-tight md:text-6xl">
              Боты для Telegram
              <br />и <span className="text-accent">Discord</span>
            </h1>
            <p className="mt-6 max-w-md text-lg text-muted-foreground">
              Собирайте ботов для сообществ, поддержки и продаж в одном визуальном редакторе.
            </p>
            <div id="start" className="mt-10 flex flex-wrap gap-4">
              <Link
                to="/dashboard"
                className="rounded-full bg-primary px-7 py-3.5 font-semibold text-primary-foreground transition hover:opacity-90"
              >
                Создать бота бесплатно
              </Link>
              <a
                href="#how"
                className="rounded-full border px-7 py-3.5 font-semibold hover:bg-secondary"
              >
                Как это работает
              </a>
            </div>
          </div>

          <div className="rounded-3xl border bg-card p-5 shadow-2xl">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                B
              </div>
              <div>
                <p className="font-semibold">Shop Bot</p>
                <p className="text-xs text-muted-foreground">бот</p>
              </div>
            </div>
            <div className="space-y-3 py-5 text-sm">
              <p className="max-w-[80%] rounded-2xl rounded-tl-sm bg-bubble px-4 py-2.5">
                Привет! 👋 Что хотите заказать?
              </p>
              <div className="grid grid-cols-2 gap-2">
                {["☕ Кофе", "🥐 Выпечка", "🎁 Наборы", "📦 Мой заказ"].map((b) => (
                  <span key={b} className="rounded-xl bg-secondary py-2 text-center text-primary">
                    {b}
                  </span>
                ))}
              </div>
              <p className="ml-auto max-w-[60%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-primary-foreground">
                ☕ Кофе
              </p>
              <p className="max-w-[80%] rounded-2xl rounded-tl-sm bg-bubble px-4 py-2.5">
                Отлично! Капучино 250 ₽ — добавить в заказ?
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-6 py-24">
        <h2 className="text-3xl font-bold md:text-4xl">Всё для создания бота</h2>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(([t, d]) => (
            <div key={t} className="rounded-2xl border bg-card p-6 transition hover:border-primary">
              <h3 className="text-lg font-semibold">{t}</h3>
              <p className="mt-3 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 pb-24">
        <h2 className="text-3xl font-bold md:text-4xl">Три шага до готового бота</h2>
        <div className="mt-12 grid gap-8 md:grid-cols-3">
          {steps.map(([n, t, d]) => (
            <div key={n}>
              <span className="font-display text-5xl font-bold text-accent">{n}</span>
              <h3 className="mt-4 text-xl font-semibold">{t}</h3>
              <p className="mt-2 text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="rounded-3xl bg-primary px-8 py-16 text-center text-primary-foreground">
          <h2 className="text-3xl font-bold md:text-4xl">Соберите первого бота сегодня</h2>
          <p className="mt-4 opacity-80">Регистрация бесплатная.</p>
          <Link
            to="/dashboard"
            className="mt-8 inline-block rounded-full bg-background px-8 py-3.5 font-semibold text-foreground hover:opacity-90"
          >
            Начать
          </Link>
        </div>
      </section>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        © 2026 BotForge
      </footer>
    </div>
  );
}
