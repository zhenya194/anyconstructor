import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { WidgetChat } from "@/components/widget/WidgetChat";
import { useTranslation } from "@/lib/i18n";
import { widgetCopy } from "@/lib/i18n/widget-copy";
import { getWidgetPreview, type WidgetBot } from "@/lib/widget";

export const Route = createFileRoute("/preview/$id")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "AnyConstructor" },
    ],
  }),
  component: PreviewPage,
});

function PreviewPage() {
  const { id } = Route.useParams();
  const { locale } = useTranslation();
  const copy = widgetCopy(locale);
  const bot = useQuery({
    queryKey: ["widget-preview", id],
    queryFn: () => getWidgetPreview({ data: { id } }),
    retry: false,
  });
  const data = bot.data as WidgetBot | null | undefined;

  if (bot.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4 text-sm text-muted-foreground">
        {copy.loading}
      </div>
    );
  }
  if (!data) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="max-w-md space-y-3 text-center">
          <Lock className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="text-xl font-semibold">{copy.noAccessTitle}</h1>
          <p className="text-sm text-muted-foreground">{copy.noAccessBody}</p>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
          >
            {copy.backHome}
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="flex min-h-dvh flex-col items-center gap-4 bg-muted/30 p-4">
      <h1 className="text-sm font-semibold text-muted-foreground">
        {copy.previewTitle(data.name)}
      </h1>
      <div className="h-[640px] max-h-[calc(100dvh-5rem)] w-full max-w-[400px] overflow-hidden rounded-2xl border bg-background shadow-lg">
        <WidgetChat botId={data.id} name={data.name} platform={data.platform} flow={data.flow} />
      </div>
    </main>
  );
}
