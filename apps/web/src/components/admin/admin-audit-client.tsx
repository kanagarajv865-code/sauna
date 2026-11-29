"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@privesauna/ui";

interface AuditEntry {
  id: string;
  action: string;
  actorRole: string;
  actorEmail: string | null;
  partnerName: string | null;
  targetType: string;
  targetId: string | null;
  createdAt: string;
}

export function AdminAuditClient() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (query?: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (query?.trim()) params.set("action", query.trim());
      const res = await fetch(`/api/v1/admin/audit?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Kon auditlog niet laden.");
      setLogs(Array.isArray(json.logs) ? json.logs : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Auditlogboek</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Onveranderlijk spoor van alle gevoelige beheerder-, partner- en betalingacties.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(actionFilter);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            placeholder="Filter op actie (bv. admin.location)..."
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-border bg-white px-3 py-2 text-sm"
          />
          <Button type="submit" size="sm" variant="outline">
            Filter
          </Button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Gebeurtenissen ({logs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-ink-muted">Laden...</p>
          ) : logs.length === 0 ? (
            <p className="text-sm text-ink-muted">Geen auditregels gevonden voor dit filter.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {logs.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <span className="font-medium text-charcoal">{entry.action}</span>
                    <span className="ml-2 text-xs text-ink-muted">
                      ({entry.targetType}
                      {entry.targetId ? `:${entry.targetId}` : ""})
                    </span>
                    <div className="text-xs text-ink-muted">
                      Door: {entry.actorEmail ?? "systeem"}
                      {entry.partnerName ? ` · Partner: ${entry.partnerName}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <Badge tone="sand">{entry.actorRole}</Badge>
                    <span>{entry.createdAt}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
