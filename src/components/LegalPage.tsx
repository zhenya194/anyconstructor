import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getSessionUser } from "@/lib/auth";
import { getLegalContent } from "@/lib/legal";
import { useTranslation } from "@/lib/i18n";

export function LegalPage({ document }: { document: "privacy" | "terms" }) {
  const { locale } = useTranslation();
  const [signedIn, setSignedIn] = useState(false);
  const content = getLegalContent(locale);
  const doc = content[document];
  const other = document === "privacy" ? "terms" : "privacy";

  useEffect(() => {
    getSessionUser().then((user) => setSignedIn(!!user));
  }, []);

  return (
    <div className="min-h-screen">
      <SiteHeader signedIn={signedIn} />

      <main className="mx-auto max-w-3xl px-6 py-12">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link to="/" className="font-semibold text-muted-foreground hover:text-primary">
            ← {content.backHome}
          </Link>
          <Link
            to={other === "privacy" ? "/privacy" : "/terms"}
            className="font-semibold text-primary hover:underline"
          >
            {content.otherDocument}
          </Link>
        </div>

        <h1 className="mt-8 text-3xl font-bold md:text-4xl">{doc.title}</h1>
        <p className="mt-2 text-xs text-muted-foreground">{content.lastUpdated}</p>
        <p className="mt-6 text-muted-foreground">{doc.intro}</p>

        <div className="mt-10 space-y-10">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-xl font-semibold">{section.heading}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
