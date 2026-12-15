import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy | YAGA GROUP · YAGA'S MART",
  description:
    "Privacy Policy for YAGA GROUP, YAGA'S MART, and Yaga Traders covering website shopping, order fulfilment, and WhatsApp messaging.",
};

export default function PrivacyPolicyPage() {
  return (
    <main>
      <section className="pagehero">
        <div className="container">
          <div className="eyebrow">YAGA GROUP · YAGA&apos;S MART</div>
          <h1>Privacy Policy</h1>
          <p className="muted">
            Last updated: December 12, 2026 · Yaga Traders (SMK Complex, Sendurai,
            Natham Taluk, Dindigul, Tamil Nadu – 624403)
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container" style={{ maxWidth: 820, display: "grid", gap: 22, lineHeight: 1.7 }}>
          <div>
            <h2>1. Who We Are</h2>
            <p className="muted">
              This Privacy Policy describes how <strong>Yaga Traders</strong>, operating{" "}
              <strong>YAGA GROUP</strong>, <strong>YAGA&apos;S MART</strong>, and{" "}
              <strong>Yaga Mobiles</strong> (<code>https://yagagroup.vercel.app</code>),
              collects, uses, and protects information you share when browsing our store,
              submitting enquiries, placing orders, or messaging us on WhatsApp.
            </p>
          </div>

          <div>
            <h2>2. Information We Collect</h2>
            <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>Contact details such as your name, mobile/WhatsApp number, and email address.</li>
              <li>Delivery information including shipping address, shop name (for wholesale enquiries), district, and PIN code.</li>
              <li>Order and cart details such as requested products, quantities, order IDs, and payment method preference (e.g., Cash on Delivery).</li>
              <li>Messages sent to our official WhatsApp Business number (<code>+91 97876 08569</code>) via the Meta WhatsApp Cloud API so our automated catalog assistant and staff can reply to your requests.</li>
              <li>Basic website analytics and conversion events (such as PageView, ViewContent, AddToCart, and Lead) via Meta Pixel and Conversions API.</li>
            </ul>
          </div>

          <div>
            <h2>3. How We Use Your Information</h2>
            <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>To respond to product, wholesale, and pricing enquiries on our website and WhatsApp.</li>
              <li>To process, confirm, dispatch, and provide status updates for your orders.</li>
              <li>To measure ad performance and prevent spam or duplicate automated replies.</li>
            </ul>
            <p className="muted" style={{ marginTop: 8 }}>
              We do not sell or rent customer personal data to third parties.
            </p>
          </div>

          <div>
            <h2>4. Data Retention &amp; Security</h2>
            <p className="muted">
              Enquiry, order, and WhatsApp support logs are stored securely using Google
              Firebase and Supabase infrastructure and retained only as long as needed to
              fulfil orders, handle customer support, or comply with applicable tax and
              accounting requirements in India.
            </p>
          </div>

          <div>
            <h2>5. Your Rights &amp; Data Deletion</h2>
            <p className="muted">
              You may request access to, correction of, or deletion of your personal data
              at any time by following our{" "}
              <Link href="/data-deletion" style={{ textDecoration: "underline", fontWeight: 600 }}>
                User Data Deletion Instructions
              </Link>
              .
            </p>
          </div>

          <div>
            <h2>6. Contact Us</h2>
            <p className="muted">
              <strong>Yaga Traders / YAGA&apos;S MART</strong>
              <br />
              SMK Complex, Sendurai, Natham Taluk, Dindigul, Tamil Nadu – 624403, India
              <br />
              Phone / WhatsApp: <strong>+91 97876 08569</strong>
              <br />
              Email: <strong>stephen.prakhasham@gmail.com</strong>
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
