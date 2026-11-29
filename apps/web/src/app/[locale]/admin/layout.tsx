import { getTranslations } from "next-intl/server";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "@/components/locale-switcher";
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
    { href: "/admin", label: admin("navOverview") },
    { href: "/admin/goedkeuringen", label: admin("navApprovals") },
    { href: "/admin/integraties", label: admin("navIntegrations") },
    { href: "/admin/financien", label: admin("navPartners") },
    { href: "/admin/notificaties", label: admin("navNotifications") },
    { href: "/admin/audit", label: admin("navAudit") },
  ];

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="border-b border-border bg-charcoal text-canvas md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
          <Link href="/" className="font-serif text-xl text-canvas">
            {brand("name")}
          </Link>
          <Badge tone="bronze">{admin("surfaceLabel")}</Badge>
        </div>
        <nav className="space-y-1 p-4 text-sm">
          {navLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-lg px-3.5 py-2.5 font-medium text-canvas/85 transition hover:bg-white/10 hover:text-canvas"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="flex h-20 items-center justify-between border-b border-border bg-canvas px-6">
          <Link href="/" className="text-xs font-medium text-ink-muted hover:text-charcoal">
            ← {nav("storefront")}
          </Link>
          <div className="flex items-center gap-3">
            <LocaleSwitcher />
            <Button asChild variant="outline" size="sm">
              <Link href="/inloggen">
                {principal ? principal.email : nav("signIn")}
              </Link>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-6 md:p-10">{children}</main>
      </div>
    </div>
  );
}
