import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { WidgetChat } from "@/components/widget/WidgetChat";
import { LocaleProvider, useTranslation } from "@/lib/i18n";
import { parseWidgetLocale, widgetCopy } from "@/lib/i18n/widget-copy";
import { getPublicWidget, type WidgetBot } from "@/lib/widget";

export const Route = createFileRoute("/embed/$id")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "AnyConstructor" },
    ],
  }),
  component: EmbedPage,
});

function EmbedPage() {
  const { id } = Route.useParams();
  const search = useSearch({ strict: false }) as { locale?: string };
  const forced = parseWidgetLocale(search.locale);
  const content = <EmbedContent id={id} />;
  return forced ? (
    <LocaleProvider key={forced} initialLocale={forced}>
      {content}
    </LocaleProvider>
  ) : (
    content
  );
}

function EmbedContent({ id }: { id: string }) {
  const { locale } = useTranslation();
  const copy = widgetCopy(locale);
  const bot = useQuery({
    queryKey: ["public-widget", id],
    queryFn: () => getPublicWidget({ data: { id } }),
    retry: false,
  });
  const data = bot.data as WidgetBot | null | undefined;

  if (bot.isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background px-4 text-sm text-muted-foreground">
        {copy.loading}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background px-4 text-center text-sm text-muted-foreground">
        {copy.notFoundTitle}
      </div>
    );
  }
  return (
    <div className="h-dvh w-full overflow-hidden bg-background">
      <WidgetChat botId={data.id} name={data.name} platform={data.platform} flow={data.flow} />
    </div>
  );
}
