import type { Metadata } from "next";
import Link from "next/link";
import ThreeHero from "@/components/ThreeHero";
import "@/components/yaga3d.css";

export const metadata: Metadata = {
  title: "YAGA GROUP | One Group. Many Possibilities.",
  description: "Explore YAGA GROUP — Hot Deals, Wholesale and Digital Growth.",
  keywords: ["YAGA GROUP", "yaga hot deals", "yaga wholesale", "YagaDigiNexus", "digital marketing"],
};

const divisions = [
  { id: "01", title: "YAGA HOT DEALS", type: "RETAIL & COMMERCE", copy: "A curated destination for everyday essentials, exciting products and value-led shopping.", href: "/yaga-hot-deals", accent: "Retail" },
  { id: "02", title: "YAGA WHOLESALE", type: "B2B & DISTRIBUTION", copy: "Connecting retailers with product variety, dependable supply and opportunities to grow.", href: "/yagawholesale", accent: "Wholesale" },
  { id: "03", title: "YAGA DIGI NEXUS", type: "DIGITAL & GROWTH", copy: "Creative and performance-led digital solutions that help businesses move forward.", href: "/digital-marketing", accent: "Digital" },
];

export default function Home() {
  return (
    <div className="yaga3d">
      <main>
        <section className="hero">
          <div className="hero-grid" />
          <div className="hero-copy">
            <div className="eyebrow"><span /> AN INTEGRATED BUSINESS GROUP</div>
            <h1>One vision.<br /><em>Many possibilities.</em></h1>
            <p className="hero-lead">A connected group of businesses across retail, wholesale and digital growth — built around opportunity, service and progress.</p>
            <div className="hero-actions">
              <Link className="button button-gold" href="#businesses">Explore the group <span>↗</span></Link>
              <Link className="text-link" href="/digital-marketing">Discover Digi Nexus</Link>
            </div>
            <div className="hero-meta"><span>01 — 03</span><i /> RETAIL&nbsp;&nbsp; / &nbsp;&nbsp;WHOLESALE&nbsp;&nbsp; / &nbsp;&nbsp;DIGITAL</div>
          </div>
          <div className="hero-stage"><ThreeHero /><div className="stage-caption"><span className="status-dot" /> DRAG TO EXPLORE <b>THREE INTERACTIVE WORLDS</b></div></div>
          <div className="hero-bottom"><span>SCROLL TO DISCOVER</span><span className="scroll-rule" /></div>
        </section>

        <section className="intro-band">
          <div className="eyebrow"><span /> WHO WE ARE</div>
          <p>Different capabilities.<br /><strong>One shared ambition.</strong></p>
          <div className="intro-copy">YAGA GROUP brings complementary business divisions together under one clear identity — creating value for customers, retailers and growing brands.</div>
        </section>

        <section className="business-section" id="businesses">
          <div className="section-heading">
            <div><div className="eyebrow"><span /> OUR BUSINESS PORTFOLIO</div><h2>Three divisions.<br /><em>One direction.</em></h2></div>
            <p>Explore the specialist businesses that make up the YAGA GROUP ecosystem.</p>
          </div>
          <div className="division-grid">
            {divisions.map((d) => (
              <Link href={d.href} className="division-card" key={d.id}>
                <div className="division-card-top"><span>{d.id} / DIVISION</span><span className="card-arrow">↗</span></div>
                <div className="division-card-main"><span className="division-type">{d.type}</span><h3>{d.title}</h3><p>{d.copy}</p></div>
                <div className="division-card-bottom"><span>EXPLORE {d.accent.toUpperCase()}</span><span>↗</span></div>
              </Link>
            ))}
          </div>
        </section>

        <section className="statement">
          <div className="statement-mark">Y</div>
          <div><div className="eyebrow"><span /> THE YAGA APPROACH</div><h2>Built on relationships.<br /><em>Driven by possibility.</em></h2><p>We believe strong businesses are built through trust, practical innovation and a commitment to creating meaningful value.</p></div>
        </section>

        <section className="closing-cta">
          <div><div className="eyebrow"><span /> CONNECT WITH YAGA GROUP</div><h2>Let’s build what’s next.</h2></div>
          <Link className="button button-dark" href="/digital-marketing">Explore our capabilities <span>↗</span></Link>
        </section>
      </main>
    </div>
  );
}