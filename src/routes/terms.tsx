import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use — BotForge" },
      {
        name: "description",
        content:
          "The rules for using BotForge, your responsibilities and the limits of our liability.",
      },
      { property: "og:title", content: "Terms of Use — BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Terms,
});

function Terms() {
  return <LegalPage document="terms" />;
}
