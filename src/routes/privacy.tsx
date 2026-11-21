import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";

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
  component: Privacy,
});

function Privacy() {
  return <LegalPage document="privacy" />;
}
