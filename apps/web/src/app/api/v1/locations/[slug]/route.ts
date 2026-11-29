import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getPublicLocationBySlug } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "locations-detail",
      limit: 90,
      windowMs: 60_000,
    });

    const { slug } = await context.params;
    const location = await getPublicLocationBySlug(slug);
    if (!location) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }
    return { location };
  });
}
