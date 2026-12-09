import type { Metadata } from "next";
import HotDealsFrame from "@/components/HotDealsFrame";

export const metadata: Metadata = {
  title: "YAGA'S MART | Special Offers",
  description:
    "Explore the latest special offers at YAGA'S MART. Hand-picked products with exciting prices. Order on WhatsApp +91 9787608569.",
  keywords: [
    "YAGA'S MART",
    "special offers",
    "mobile accessories offers",
    "order on whatsapp",
  ],
  openGraph: {
    title: "YAGA'S MART | Special Offers",
    description: "Big excitement. Brilliant prices. Explore our hand-picked collection of must-have gadgets.",
    type: "website",
    url: "https://yagagroup.vercel.app/yaga-hot-deals",
    siteName: "YAGA GROUP",
  },
  alternates: {
    canonical: "https://yagagroup.vercel.app/yaga-hot-deals",
  },
};

export default async function YagaHotDealsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const params = await searchParams;
  const category = params.category;
  const v = "20261202j";
  const src = category
    ? `/yaga-hot-deals-v2.html?v=${v}&category=${encodeURIComponent(category)}`
    : `/yaga-hot-deals-v2.html?v=${v}`;

  return <HotDealsFrame src={src} />;
}