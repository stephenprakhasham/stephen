"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

const CARDS = [
  {
    href: "/yaga-hot-deals",
    tag: "D2C · RETAIL STOREFRONT",
    title: "YAGA HOT DEALS",
    hook: "Curated electronics, mobile accessories, and lifestyle essentials with transparent pricing and pan-India Cash on Delivery.",
    cta: "Explore Retail Store",
    grad: "linear-gradient(135deg,#FF8A4C,#FF5B2B)",
  },
  {
    href: "/yagawholesale",
    tag: "B2B · WHOLESALE PORTAL",
    title: "YAGA WHOLESALE",
    hook: "OTP-verified trade pricing, tiered MOQ slab discounts, and priority dispatch built for mobile retailers and resellers.",
    cta: "Access Trade Portal",
    grad: "linear-gradient(135deg,#E6B37A,#DC9750)",
  },
  {
    href: "/digital-marketing",
    tag: "AGENCY · AI GROWTH",
    title: "YagaDigiNexus",
    hook: "Full-stack AI video production, Official Meta WhatsApp Cloud API sales bots, performance ads, and custom commerce platforms.",
    cta: "Explore Digital Solutions",
    grad: "linear-gradient(135deg,#7A5BD6,#5B3FC4)",
  },
];

export default function HomeHub() {
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const handlers: Array<{ el: HTMLDivElement; move: (e: MouseEvent) => void; leave: () => void }> = [];
    cardRefs.current.forEach((el) => {
      if (!el) return;
      const move = (e: MouseEvent) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        el.style.transform = `perspective(900px) rotateX(${(0.5 - py) * 10}deg) rotateY(${(px - 0.5) * 10}deg) translateY(-6px)`;
      };
      const leave = () => {
        el.style.transform = "";
      };
      el.addEventListener("mousemove", move);
      el.addEventListener("mouseleave", leave);
      handlers.push({ el, move, leave });
    });
    return () => handlers.forEach(({ el, move, leave }) => {
      el.removeEventListener("mousemove", move);
      el.removeEventListener("mouseleave", leave);
    });
  }, []);

  return (
    <main style={{ background: "#0d1221", color: "#faf5eb", minHeight: "100vh", fontFamily: "var(--font-sans, system-ui, sans-serif)" }}>
      <style>{`
        .yh-wrap{max-width:1180px;margin:0 auto;padding:0 20px}
        .yh-nav{position:sticky;top:0;z-index:50;background:rgba(13,18,33,.72);backdrop-filter:blur(12px);border-bottom:1px solid rgba(250,245,235,.14)}
        .yh-nav .yh-wrap{display:flex;align-items:center;justify-content:space-between;height:64px}
        .yh-brand{font-weight:900;letter-spacing:.06em;color:#E6B37A;font-size:1.2rem}
        .yh-hero{position:relative;overflow:hidden;padding:70px 0 50px;text-align:center}
        .yh-orbs{position:absolute;inset:0;z-index:0;pointer-events:none}
        .yh-orb{position:absolute;width:420px;height:420px;border-radius:50%;filter:blur(80px);opacity:.4}
        .yh-orb.a{background:#DC9750;top:-12%;left:-8%;animation:yhFloat 12s ease-in-out infinite}
        .yh-orb.b{background:#7A5BD6;bottom:-18%;right:-8%;animation:yhFloat 15s ease-in-out infinite reverse}
        @keyframes yhFloat{0%,100%{transform:translate(0,0)}50%{transform:translate(30px,40px)}}
        .yh-grad{background:linear-gradient(90deg,#E6B37A,#FFE6B0,#DC9750,#E6B37A);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:yhShift 6s linear infinite}
        @keyframes yhShift{0%{background-position:0% 50%}100%{background-position:300% 50%}}
        .yh-chip{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:rgba(255,91,43,.14);border:1px solid rgba(255,91,43,.35);color:#FFB3B3;font-weight:800;font-size:13px}
        .yh-cards{display:grid;grid-template-columns:1fr;gap:20px;margin-top:40px}
        @media(min-width:820px){.yh-cards{grid-template-columns:repeat(3,1fr)}}
        .yh-card{background:#171c2b;border:1px solid rgba(250,245,235,.14);border-radius:20px;padding:26px;display:flex;flex-direction:column;justify-content:space-between;transition:transform .12s linear,border-color .3s,box-shadow .3s;will-change:transform;position:relative;overflow:hidden}
        .yh-card:hover{border-color:rgba(220,151,80,.7);box-shadow:0 24px 50px rgba(220,151,80,.2)}
        .yh-cta{display:inline-flex;align-items:center;justify-content:center;padding:12px 18px;border-radius:12px;color:#fff;font-weight:800;text-decoration:none;font-size:14px;margin-top:20px;align-self:flex-start}
        .yh-strip{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:36px 0 0}
        .yh-pill{padding:8px 14px;border-radius:999px;background:rgba(250,245,235,.06);border:1px solid rgba(230,179,122,.28);font-size:13px;font-weight:600;color:#e6b37a}
        @media(prefers-reduced-motion:reduce){.yh-grad,.yh-orb{animation:none!important}.yh-card{transition:none!important}}
      `}</style>

      <section className="yh-hero">
        <div className="yh-orbs">
          <div className="yh-orb a" />
          <div className="yh-orb b" />
        </div>
        <div className="yh-wrap" style={{ position: "relative", zIndex: 2 }}>
          <div className="yh-chip">MULTI-DIVISION COMMERCE &amp; AI GROWTH GROUP</div>
          <h1 style={{ fontSize: "clamp(34px,6vw,64px)", lineHeight: 1.05, fontWeight: 900, letterSpacing: "-.03em", margin: "18px 0 14px" }}>
            <span className="yh-grad">YAGA GROUP</span>
          </h1>
          <p style={{ maxWidth: 660, margin: "0 auto", color: "#CFC6B4", fontSize: "clamp(15px,1.5vw,18px)", lineHeight: 1.7 }}>
            Integrated consumer retail, <b style={{ color: "#faf5eb" }}>B2B wholesale supply, and AI-powered digital growth engineering</b> — built for speed, transparency, and scale across India.
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginTop: 24 }}>
            <a href="/yaga-hot-deals" target="_top" className="btn" style={{ background: "linear-gradient(110deg,#FF8A4C,#FF5B2B)", color: "#fff", fontWeight: 800, padding: "13px 22px", borderRadius: 12, textDecoration: "none" }}>Shop Retail Deals</a>
            <a href="/digital-marketing" target="_top" className="btn" style={{ background: "transparent", border: "1px solid rgba(250,245,235,.35)", color: "#fff", fontWeight: 800, padding: "13px 22px", borderRadius: 12, textDecoration: "none" }}>Explore YagaDigiNexus</a>
          </div>
        </div>
      </section>

      <section className="section" style={{ padding: "20px 0 50px" }}>
        <div className="yh-wrap">
          <div className="yh-cards">
            {CARDS.map((c, i) => (
              <div
                key={c.href}
                ref={(el) => { cardRefs.current[i] = el; }}
                className="yh-card"
              >
                <div>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".14em", color: "#e6b37a", textTransform: "uppercase" }}>{c.tag}</div>
                  <h3 style={{ margin: "8px 0 10px", fontSize: 22, fontWeight: 800, color: "#faf5eb" }}>{c.title}</h3>
                  <p style={{ margin: 0, color: "#cfc6b4", fontSize: 14, lineHeight: 1.65 }}>{c.hook}</p>
                </div>
                <Link
                  href={c.href}
                  className="yh-cta"
                  style={{ background: c.grad }}
                >
                  {c.cta} →
                </Link>
              </div>
            ))}
          </div>

          <div className="yh-strip">
            <span className="yh-pill">2,340+ Orders Fulfilled</span>
            <span className="yh-pill">100% Cash on Delivery Available</span>
            <span className="yh-pill">Official Meta Cloud API Stack</span>
            <span className="yh-pill">3-Day Easy Replacement Policy</span>
          </div>
        </div>
      </section>
    </main>
  );
}