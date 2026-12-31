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
import type { Locale } from "@/lib/i18n/types";
import { createLogger } from "@/lib/logger";

const log = createLogger({ component: "app" });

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

const EN_ERROR_STRINGS: ErrorStrings = {
  notFoundTitle: "Page not found",
  notFoundBody: "This page does not exist or you do not have access.",
  notFoundAction: "Go home",
  errorTitle: "Something went wrong",
  errorBody: "An unexpected error occurred. Try reloading.",
  errorAction: "Try again",
};

const ERROR_STRINGS: Record<Locale, ErrorStrings> = {
  en: EN_ERROR_STRINGS,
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
  be: {
    notFoundTitle: "Старонка не знойдзена",
    notFoundBody: "Такой старонкі няма або ў вас няма доступу.",
    notFoundAction: "На галоўную",
    errorTitle: "Нешта пайшло не так",
    errorBody: "Адбылася нечаканая памылка. Паспрабуйце перазагрузіць.",
    errorAction: "Паспрабаваць яшчэ раз",
  },
  fr: {
    notFoundTitle: "Page introuvable",
    notFoundBody: "Cette page n'existe pas ou vous n'y avez pas accès.",
    notFoundAction: "Retour à l'accueil",
    errorTitle: "Un problème est survenu",
    errorBody: "Une erreur inattendue s'est produite. Essayez de recharger la page.",
    errorAction: "Réessayer",
  },
  it: {
    notFoundTitle: "Pagina non trovata",
    notFoundBody: "Questa pagina non esiste o non hai accesso.",
    notFoundAction: "Torna alla home",
    errorTitle: "Qualcosa è andato storto",
    errorBody: "Si è verificato un errore imprevisto. Prova a ricaricare.",
    errorAction: "Riprova",
  },
  zh: {
    notFoundTitle: "页面未找到",
    notFoundBody: "此页面不存在，或您没有访问权限。",
    notFoundAction: "返回首页",
    errorTitle: "出错了",
    errorBody: "发生了意外错误。请尝试刷新。",
    errorAction: "重试",
  },
  ja: {
    notFoundTitle: "ページが見つかりません",
    notFoundBody: "このページは存在しないか、アクセス権がありません。",
    notFoundAction: "ホームへ",
    errorTitle: "問題が発生しました",
    errorBody: "予期しないエラーが発生しました。再読み込みしてください。",
    errorAction: "再試行",
  },
  ko: {
    notFoundTitle: "페이지를 찾을 수 없습니다",
    notFoundBody: "이 페이지는 존재하지 않거나 접근 권한이 없습니다.",
    notFoundAction: "홈으로",
    errorTitle: "문제가 발생했습니다",
    errorBody: "예기치 않은 오류가 발생했습니다. 새로고침해 보세요.",
    errorAction: "다시 시도",
  },
  pt: {
    notFoundTitle: "Página não encontrada",
    notFoundBody: "Esta página não existe ou você não tem acesso.",
    notFoundAction: "Ir para o início",
    errorTitle: "Algo deu errado",
    errorBody: "Ocorreu um erro inesperado. Tente recarregar.",
    errorAction: "Tentar novamente",
  },
  hi: {
    notFoundTitle: "पेज नहीं मिला",
    notFoundBody: "यह पेज मौजूद नहीं है या आपको इसका एक्सेस नहीं है।",
    notFoundAction: "होम पर जाएं",
    errorTitle: "कुछ गलत हो गया",
    errorBody: "एक अनपेक्षित त्रुटि हुई। रीलोड करके देखें।",
    errorAction: "फिर से कोशिश करें",
  },
  tr: {
    notFoundTitle: "Sayfa bulunamadı",
    notFoundBody: "Bu sayfa mevcut değil veya erişim yetkiniz yok.",
    notFoundAction: "Ana sayfaya git",
    errorTitle: "Bir şeyler ters gitti",
    errorBody: "Beklenmeyen bir hata oluştu. Yeniden yüklemeyi deneyin.",
    errorAction: "Tekrar dene",
  },
  pl: {
    notFoundTitle: "Nie znaleziono strony",
    notFoundBody: "Ta strona nie istnieje lub nie masz do niej dostępu.",
    notFoundAction: "Wróć na stronę główną",
    errorTitle: "Coś poszło nie tak",
    errorBody: "Wystąpił nieoczekiwany błąd. Spróbuj odświeżyć stronę.",
    errorAction: "Spróbuj ponownie",
  },
};

function errorStrings(): ErrorStrings {
  try {
    const stored = typeof localStorage === "undefined" ? null : localStorage.getItem("locale");
    // `Object.hasOwn` keeps prototype keys like "constructor" from matching a copy.
    return stored && Object.hasOwn(ERROR_STRINGS, stored)
      ? ERROR_STRINGS[stored as Locale]
      : EN_ERROR_STRINGS;
  } catch {
    // localStorage unavailable (SSR, privacy mode) — fall back to English.
    return EN_ERROR_STRINGS;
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
  log.error("Route error boundary caught an error", { err: error });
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
      { title: "AnyConstructor" },
      {
        name: "description",
        content: "Visual constructor for Telegram and Discord bots",
      },
      { property: "og:title", content: "AnyConstructor" },
      {
        property: "og:description",
        content: "Visual constructor for Telegram and Discord bots",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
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
            __html: `try{if(localStorage.getItem("theme")==="light")document.documentElement.classList.remove("dark");var l=localStorage.getItem("locale");if(l)document.documentElement.lang=l;}catch(e){}`,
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
