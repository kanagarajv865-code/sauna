import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { getPublicLocationBySlug } from "@/lib/storefront";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return runApiHandler(async () => {
    const { slug } = await context.params;
    const location = await getPublicLocationBySlug(slug);
    if (!location) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }
    return { location };
  });
}
