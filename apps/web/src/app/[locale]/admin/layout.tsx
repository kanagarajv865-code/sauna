import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ADMIN_APPROVALS_READ_ROLES,
  ADMIN_AUDIT_ROLES,
  ADMIN_FINANCE_ROLES,
  ADMIN_MODERATION_ROLES,
  ADMIN_PLATFORM_ROLES,
  hasAdminPermission,
  type PlatformRole,
} from "@privesauna/shared";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PortalNav } from "@/components/portal-nav";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }

  const [brand, nav, admin, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("admin"),
    getServerAuthPrincipal(),
  ]);

  const allNavLinks: Array<{
    href: string;
    label: string;
    exact?: boolean;
    roles: readonly PlatformRole[];
  }> = [
    { href: "/admin", label: admin("navOverview"), exact: true, roles: ADMIN_PLATFORM_ROLES },
    { href: "/admin/goedkeuringen", label: admin("navApprovals"), roles: ADMIN_APPROVALS_READ_ROLES },
    { href: "/admin/integraties", label: admin("navIntegrations"), roles: ADMIN_MODERATION_ROLES },
    { href: "/admin/financien", label: admin("navPartners"), roles: ADMIN_FINANCE_ROLES },
    { href: "/admin/notificaties", label: admin("navNotifications"), roles: ADMIN_MODERATION_ROLES },
    { href: "/admin/audit", label: admin("navAudit"), roles: ADMIN_AUDIT_ROLES },
  ];

  const navLinks = allNavLinks
    .filter((item) => hasAdminPermission(principal, item.roles))
    .map(({ roles: _roles, ...link }) => link);

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="ps-dark-panel border-b border-border text-canvas md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between gap-2 border-b border-white/10 px-5">
          <Link href="/" className="min-w-0">
            <BrandMark name={brand("name")} tone="dark" size="sm" />
          </Link>
          <Badge tone="bronze">{admin("surfaceLabel")}</Badge>
        </div>
        <PortalNav items={navLinks} tone="dark" ariaLabel={admin("surfaceLabel")} />
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="ps-glass-header sticky top-0 z-30 flex h-20 items-center justify-between border-b border-border px-6">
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
