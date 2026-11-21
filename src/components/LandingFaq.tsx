import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useTranslation } from "@/lib/i18n";

/** Collapsible FAQ near the bottom of the landing page. */
export function LandingFaq() {
  const { t } = useTranslation();
  return (
    <section id="faq" className="mx-auto max-w-3xl px-6 pb-24">
      <h2 className="text-3xl font-bold md:text-4xl">{t.landing.faq.title}</h2>
      <p className="mt-3 text-muted-foreground">{t.landing.faq.subtitle}</p>
      <Accordion type="single" collapsible className="mt-8 rounded-2xl border bg-card px-6">
        {t.landing.faq.items.map((item, index) => (
          <AccordionItem key={item.title} value={`faq-${index}`}>
            <AccordionTrigger className="py-5 text-base font-semibold hover:no-underline">
              {item.title}
            </AccordionTrigger>
            <AccordionContent className="pb-5 text-sm leading-relaxed text-muted-foreground">
              {item.desc}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
