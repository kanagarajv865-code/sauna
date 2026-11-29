import { getTranslations } from "next-intl/server";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PortalNav } from "@/components/portal-nav";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [brand, nav, admin, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("admin"),
    getServerAuthPrincipal(),
  ]);

  const navLinks = [
    { href: "/admin", label: admin("navOverview"), exact: true },
    { href: "/admin/goedkeuringen", label: admin("navApprovals") },
    { href: "/admin/integraties", label: admin("navIntegrations") },
    { href: "/admin/financien", label: admin("navPartners") },
    { href: "/admin/notificaties", label: admin("navNotifications") },
    { href: "/admin/audit", label: admin("navAudit") },
  ];

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="border-b border-border bg-charcoal text-canvas md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between gap-2 border-b border-white/10 px-5">
          <Link href="/" className="min-w-0">
            <BrandMark name={brand("name")} tone="dark" size="sm" />
          </Link>
          <Badge tone="bronze">{admin("surfaceLabel")}</Badge>
        </div>
        <PortalNav items={navLinks} tone="dark" ariaLabel={admin("surfaceLabel")} />
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-border bg-canvas/95 px-6 backdrop-blur">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-charcoal"
          >
            <span aria-hidden="true">←</span>
            <span>{nav("storefront")}</span>
          </Link>
          <div className="flex items-center gap-3">
            <LocaleSwitcher ariaLabel={nav("languageLabel")} />
            <Button asChild variant="outline" size="sm">
              <Link href={principal ? "/account" : "/inloggen"}>
                {principal ? principal.email : nav("signIn")}
              </Link>
            </Button>
          </div>
        </header>
        <main id="main-content" className="flex-1 p-6 md:p-10">
          {children}
        </main>
      </div>
    </div>
  );
}
