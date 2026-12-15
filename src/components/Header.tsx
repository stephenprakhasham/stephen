"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MiniCart } from "@/components/cart/MiniCart";
import { GENERAL_GREETING } from "@/lib/whatsapp";

function MobilesHeader() {
  const wa = `https://wa.me/919787608569?text=${encodeURIComponent(GENERAL_GREETING)}`;
  return (
    <>
      <div className="topline">YAGA MOBILES · PREMIUM MOBILE ACCESSORIES · ORDER ON WHATSAPP</div>
      <header className="ym-header">
        <div className="container ym-nav">
          <Link className="ym-brand" href="/mobiles">
            <span className="ym-brand-barcode" aria-hidden="true" />
            <span className="ym-brand-text">YAGA <em>MOBILES</em></span>
          </Link>
          <nav className="ym-links">
            <Link href="/mobiles">Shop</Link>
            <Link href="/mobiles#catalogue">Categories</Link>
            <Link href="/yaga-hot-deals">🔥 Hot Deals</Link>
            <Link href="/mobiles#faq">FAQ</Link>
          </nav>
          <div className="ym-nav-cta">
            <a
              className="ym-wa-btn"
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="ym-wa-dot" />
              Order on WhatsApp
            </a>
            <MiniCart />
          </div>
        </div>
      </header>
    </>
  );
}

export default function Header() {
  const pathname = usePathname();
  if (pathname === "/mobiles") {
    return <MobilesHeader />;
  }
  return (
    <>
      <header className="header">
        <div className="container nav">
          <Link className="brand" href="/">YAGA <span>GROUP</span></Link>
          <nav className="navlinks">
            <Link href="/yaga-hot-deals">Yaga Hot Deals</Link>
            <Link href="/yagawholesale">Yaga Whole Sale</Link>
            <Link href="/digital-marketing">YagaDigiNexus</Link>
          </nav>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Link className="navcta" href="/contact-otp">Contact us</Link>
            <MiniCart />
          </div>
        </div>
      </header>
    </>
  );
}