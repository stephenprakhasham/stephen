import { requireAuth } from "@/lib/admin-auth";
import { WhatsAppAdminTabs } from "@/components/admin/WhatsAppAdminTabs";

export const dynamic = "force-dynamic";

export default async function AdminWhatsAppPage() {
  await requireAuth();

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Customer Messaging &amp; Social</p>
          <h1>WhatsApp Bot, Inbox &amp; 6AM Reels</h1>
        </div>
      </div>
      <WhatsAppAdminTabs />
    </div>
  );
}
