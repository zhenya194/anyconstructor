import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import { getSessionUser } from "@/lib/auth";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — BotForge" },
      {
        name: "description",
        content:
          "How BotForge collects, uses and protects your data. We do not sell personal data to third parties.",
      },
      { property: "og:title", content: "Privacy Policy — BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Resolve the session before the first render: otherwise the header briefly
  // shows «Sign in» to a signed-in visitor before a client effect flips it.
  beforeLoad: async () => ({ user: await getSessionUser().catch(() => null) }),
  component: Privacy,
});

function Privacy() {
  const { user } = Route.useRouteContext();
  return <LegalPage document="privacy" signedIn={!!user} />;
}
