import type { Metadata } from "next";
import HotDealsFrame from "@/components/HotDealsFrame";

export const metadata: Metadata = {
  title: "YAGA MOBILES WHOLESALE | Bulk Prices for Retailers & Dealers",
  description:
    "Wholesale mobile accessories and phones for retailers and dealers. Tier pricing, low MOQ, fast stock. Enquire on WhatsApp +91 97876 08569.",
  keywords: [
    "yaga wholesale",
    "mobile accessories wholesale",
    "bulk mobile accessories",
    "wholesale charger",
    "wholesale neckband",
    "retailer dealer prices",
  ],
};

export default async function YagaWholesalePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const params = await searchParams;
  const category = params.category;
  const v = "20261202j";
  const base = `/yaga-hot-deals-v2.html?v=${v}&shop=wholesale`;
  const src = category ? `${base}&category=${encodeURIComponent(category)}` : base;

  return <HotDealsFrame src={src} />;
}