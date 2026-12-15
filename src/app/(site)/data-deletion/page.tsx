import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "User Data Deletion | YAGA GROUP · YAGA'S MART",
  description:
    "How to request deletion of your WhatsApp chat logs, enquiries, and customer data from YAGA GROUP / YAGA'S MART.",
};

export default function DataDeletionPage() {
  return (
    <main>
      <section className="pagehero">
        <div className="container">
          <div className="eyebrow">YAGA GROUP · YAGA&apos;S MART</div>
          <h1>User Data Deletion Instructions</h1>
          <p className="muted">
            How to request removal of your personal details, enquiries, and WhatsApp
            conversation logs stored by Yaga Traders / YAGA&apos;S MART.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container" style={{ maxWidth: 820, display: "grid", gap: 22, lineHeight: 1.7 }}>
          <div>
            <h2>How to Request Data Deletion</h2>
            <p className="muted">
              If you interacted with our website (<code>https://yagagroup.vercel.app</code>)
              or messaged our official WhatsApp Business account (<code>+91 97876 08569</code>),
              you can request permanent deletion of your data using either method below:
            </p>
            <ol style={{ paddingLeft: 20, display: "grid", gap: 8, marginTop: 10 }}>
              <li>
                <strong>Email Request:</strong> Send an email to{" "}
                <strong>stephen.prakhasham@gmail.com</strong> with the subject{" "}
                <code>Data Deletion Request — YAGA&apos;S MART</code> and include your name
                and the phone / WhatsApp number you used.
              </li>
              <li>
                <strong>WhatsApp Request:</strong> Message{" "}
                <strong>+91 97876 08569</strong> with{" "}
                <code>DELETE MY DATA</code> from the number you wish to remove.
              </li>
            </ol>
          </div>

          <div>
            <h2>What We Remove &amp; Timeline</h2>
            <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>WhatsApp chat history, profile metadata, and enquiry/lead records linked to your phone number.</li>
              <li>Requests are verified and completed within <strong>7 business days</strong>, with confirmation sent to your email or WhatsApp.</li>
              <li>Order invoices required for statutory tax compliance under Indian law may be retained in minimal accounting records where legally required.</li>
            </ul>
          </div>

          <div>
            <p className="muted">
              For full details on how we handle information, see our{" "}
              <Link href="/privacy" style={{ textDecoration: "underline", fontWeight: 600 }}>
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
