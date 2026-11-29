import { BookingStatusView } from "@/components/storefront/booking-status-view";

export const dynamic = "force-dynamic";

export default async function BookingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const stubPayment = typeof sp.stubPayment === "string" ? sp.stubPayment : null;

  return <BookingStatusView bookingId={id} stubPaymentParam={stubPayment} />;
}
