import { getTranslations } from "next-intl/server";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "@privesauna/ui";

export default async function StorefrontHomePage() {
  const [brand, home] = await Promise.all([
    getTranslations("brand"),
    getTranslations("home"),
  ]);

  return (
    <div>
      <section className="border-b border-border bg-gradient-to-b from-surface/85 via-canvas to-canvas">
        <div className="mx-auto max-w-6xl px-6 py-20 md:py-28">
          <div className="max-w-3xl space-y-6">
            <Badge tone="bronze">{home("eyebrow")}</Badge>
            <h1 className="font-serif text-4xl font-normal leading-tight tracking-tight text-charcoal md:text-6xl">
              {home("heroTitle")}
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-ink-muted md:text-lg">
              {home("heroSubtitle")}
            </p>
          </div>

          <Card className="mt-12 border-border-strong/70 bg-surface-elevated">
            <CardContent className="p-6">
              <div className="grid gap-4 md:grid-cols-4 md:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="hero-place">{home("searchPlaceLabel")}</Label>
                  <Input
                    id="hero-place"
                    disabled
                    placeholder={home("searchPlacePlaceholder")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hero-date">{home("searchDateLabel")}</Label>
                  <Input
                    id="hero-date"
                    disabled
                    placeholder={home("searchDatePlaceholder")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hero-guests">{home("searchGuestsLabel")}</Label>
                  <Input
                    id="hero-guests"
                    disabled
                    placeholder={home("searchGuestsPlaceholder")}
                  />
                </div>
                <Button type="button" size="lg" disabled className="w-full">
                  {brand("mainCta")}
                </Button>
              </div>
              <p className="mt-4 text-xs text-ink-muted">{home("searchShellNote")}</p>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="mb-10 max-w-xl">
          <h2 className="font-serif text-3xl text-charcoal">{home("pillarsHeading")}</h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <Badge tone="sand" className="w-fit">01</Badge>
              <CardTitle className="pt-2">{home("pillar1Title")}</CardTitle>
              <CardDescription>{home("pillar1Body")}</CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <Badge tone="sand" className="w-fit">02</Badge>
              <CardTitle className="pt-2">{home("pillar2Title")}</CardTitle>
              <CardDescription>{home("pillar2Body")}</CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <Badge tone="sand" className="w-fit">03</Badge>
              <CardTitle className="pt-2">{home("pillar3Title")}</CardTitle>
              <CardDescription>{home("pillar3Body")}</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>
    </div>
  );
}
