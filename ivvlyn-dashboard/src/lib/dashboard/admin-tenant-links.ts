import type { PipelineBucket } from "@/lib/dashboard/pipeline-buckets";
import type { LiveDashboardOverview } from "@/lib/dashboard/live-overview";

export function adminTenantQuery(clientId: string, extra?: Record<string, string>) {
  const params = new URLSearchParams({ clientId });
  if (extra) {
    for (const [k, v] of Object.entries(extra)) params.set(k, v);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function adminTenantDashboardHref(clientId: string) {
  return `/admin/tenant/${encodeURIComponent(clientId)}`;
}

export function adminLeadsHref(clientId: string, extra?: Record<string, string>) {
  return `/admin/leads${adminTenantQuery(clientId, extra)}`;
}

export function adminConversationsHref(clientId: string, extra?: Record<string, string>) {
  return `/admin/conversations${adminTenantQuery(clientId, extra)}`;
}

export function adminVisitsHref(clientId: string) {
  return `/admin/visits${adminTenantQuery(clientId)}`;
}

export function adminPipelineBucketHref(clientId: string, bucket: PipelineBucket) {
  return adminLeadsHref(clientId, { bucket });
}

function rewriteDashboardHref(href: string | undefined, clientId: string): string | undefined {
  if (!href) return href;
  if (href.startsWith("/dashboard/leads")) {
    const u = new URL(href, "http://local");
    const extra: Record<string, string> = {};
    u.searchParams.forEach((v, k) => {
      if (k === "filter" || k === "bucket") extra[k] = v;
    });
    return adminLeadsHref(clientId, extra);
  }
  if (href.startsWith("/dashboard/conversations")) {
    const u = new URL(href, "http://local");
    const extra: Record<string, string> = {};
    u.searchParams.forEach((v, k) => {
      extra[k] = v;
    });
    return adminConversationsHref(clientId, extra);
  }
  if (href.startsWith("/dashboard/visits")) return adminVisitsHref(clientId);
  return href;
}

export function rewriteLiveOverviewForAdmin(
  live: LiveDashboardOverview,
  clientId: string,
): LiveDashboardOverview {
  return {
    ...live,
    stats: live.stats.map((s) => ({
      ...s,
      href: rewriteDashboardHref(s.href, clientId),
    })),
    briefingItems: live.briefingItems.map((item) => ({
      ...item,
      href: rewriteDashboardHref(item.href, clientId),
    })),
  };
}
