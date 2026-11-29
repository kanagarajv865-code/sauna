import type { Metadata } from "next";
import { GiftVoucherClient } from "@/components/storefront/gift-voucher-client";

export const metadata: Metadata = {
  title: "EigenSauna Cadeaubon — Geef een privé sauna cadeau",
  description:
    "Koop een digitale EigenSauna cadeaubon, 2 jaar geldig bij alle privé sauna suites in Nederland.",
};

export default function GiftVoucherPage() {
  return <GiftVoucherClient />;
}
