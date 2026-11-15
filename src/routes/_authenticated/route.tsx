import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useEffect } from "react";
import { getSessionUser } from "@/lib/auth";
import { useTranslation, type Locale } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const user = await getSessionUser();
    if (!user) throw redirect({ to: "/auth" });
    return { user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  const { locale, setLocale } = useTranslation();

  useEffect(() => {
    if (user.locale && user.locale !== locale) {
      setLocale(user.locale as Locale);
    }
  }, [user.locale, locale, setLocale]);

  return <Outlet />;
}
