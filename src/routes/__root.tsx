import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { LocaleProvider } from "@/lib/i18n";

// ---------------------------------------------------------------------------
// Error-page strings. This module renders outside the router/i18n context, so
// the persisted locale is read straight from localStorage (the same key the
// LocaleProvider uses) with an English fallback.
// ---------------------------------------------------------------------------

type ErrorStrings = {
  notFoundTitle: string;
  notFoundBody: string;
  notFoundAction: string;
  errorTitle: string;
  errorBody: string;
  errorAction: string;
};

const ERROR_STRINGS: Record<string, ErrorStrings> = {
  en: {
    notFoundTitle: "Page not found",
    notFoundBody: "This page does not exist or you do not have access.",
    notFoundAction: "Go home",
    errorTitle: "Something went wrong",
    errorBody: "An unexpected error occurred. Try reloading.",
    errorAction: "Try again",
  },
  ru: {
    notFoundTitle: "Страница не найдена",
    notFoundBody: "Такой страницы нет или у вас нет доступа.",
    notFoundAction: "На главную",
    errorTitle: "Что-то пошло не так",
    errorBody: "Произошла непредвиденная ошибка. Попробуйте перезагрузить.",
    errorAction: "Повторить",
  },
  de: {
    notFoundTitle: "Seite nicht gefunden",
    notFoundBody: "Diese Seite existiert nicht oder Sie haben keinen Zugriff.",
    notFoundAction: "Zur Startseite",
    errorTitle: "Etwas ist schiefgelaufen",
    errorBody: "Ein unerwarteter Fehler ist aufgetreten. Bitte laden Sie die Seite neu.",
    errorAction: "Erneut versuchen",
  },
  es: {
    notFoundTitle: "Página no encontrada",
    notFoundBody: "Esta página no existe o no tienes acceso.",
    notFoundAction: "Ir al inicio",
    errorTitle: "Algo salió mal",
    errorBody: "Ocurrió un error inesperado. Intenta recargar.",
    errorAction: "Intentar de nuevo",
  },
  uk: {
    notFoundTitle: "Сторінку не знайдено",
    notFoundBody: "Такої сторінки немає або в вас немає доступу.",
    notFoundAction: "На головну",
    errorTitle: "Щось пішло не так",
    errorBody: "Сталася непередбачена помилка. Спробуйте перезавантажити.",
    errorAction: "Спробувати знову",
  },
};

function errorStrings(): ErrorStrings {
  try {
    const stored = typeof localStorage === "undefined" ? null : localStorage.getItem("locale");
    return (stored && ERROR_STRINGS[stored]) || ERROR_STRINGS.en;
  } catch {
    // localStorage unavailable (SSR, privacy mode) — fall back to English.
    return ERROR_STRINGS.en;
  }
}

function NotFoundComponent() {
  const t = errorStrings();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t.notFoundTitle}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t.notFoundBody}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t.notFoundAction}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const t = errorStrings();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t.errorTitle}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t.errorBody}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t.errorAction}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t.notFoundAction}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "BotForge" },
      {
        name: "description",
        content: "Visual constructor for Telegram/Discord bots and piano/guitar sheet music",
      },
      { property: "og:title", content: "BotForge" },
      {
        property: "og:description",
        content: "Visual constructor for Telegram/Discord bots and piano/guitar sheet music",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700&family=Unbounded:wght@600;700&family=Noto+Music&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("theme")==="light")document.documentElement.classList.remove("dark");var c=localStorage.getItem("theme-color");document.documentElement.dataset.themeColor=(c==="green"||c==="pink"||c==="none"||c==="blue")?c:"blue";var l=localStorage.getItem("locale");if(l)document.documentElement.lang=l;}catch(e){}`,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        <Toaster />
      </LocaleProvider>
    </QueryClientProvider>
  );
}
