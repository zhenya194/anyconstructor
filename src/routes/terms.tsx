import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import { getSessionUser } from "@/lib/auth";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use — AnyConstructor" },
      {
        name: "description",
        content:
          "The rules for using AnyConstructor, your responsibilities and the limits of our liability.",
      },
      { property: "og:title", content: "Terms of Use — AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Resolve the session before the first render: otherwise the header briefly
  // shows «Sign in» to a signed-in visitor before a client effect flips it.
  beforeLoad: async () => ({ user: await getSessionUser().catch(() => null) }),
  component: Terms,
});

function Terms() {
  const { user } = Route.useRouteContext();
  return <LegalPage document="terms" signedIn={!!user} />;
}
