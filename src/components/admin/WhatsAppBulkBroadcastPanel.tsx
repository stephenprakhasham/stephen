"use client";

import { useCallback, useEffect, useState } from "react";

type BroadcastBucket = "active_24h" | "ctwa_72h_fep" | "reengage_expired";
type CampaignIntent = "hot_deals" | "wholesale" | "digital" | "jewellery" | "mobiles";

interface RecipientRow {
  waId: string;
  name: string;
  phone: string;
  lang: "ta" | "hi" | "en";
  bucket: BroadcastBucket;
  isBuyer: boolean;
  isCtwa: boolean;
  adSourceId?: string;
  adHeadline?: string;
  campaignIntent: CampaignIntent;
  leadTier: "hot" | "warm" | "cold";
  hoursSinceInbound: number;
  hoursRemaining72h?: number;
  costLabel: string;
  customTag?: string;
}

interface BroadcastPreviewData {
  counts: {
    active24h: number;
    ctwa72hFep: number;
    reengageExpired: number;
    optedOutExcluded: number;
    filteredTotal: number;
  };
  adSources: Array<{ adSourceId: string; count: number; headline?: string }>;
  estimatedPaidTemplateCostInr: number;
  recipients: RecipientRow[];
}

interface CsvPreviewData {
  parseStats: {
    totalRows: number;
    validCount: number;
    invalidCount: number;
    duplicatesRemoved: number;
    selfExcluded: number;
  };
  optedOutExcluded: number;
  buyersExcluded: number;
  counts: {
    totalReady: number;
    active24h: number;
    ctwa72hFep: number;
    paidTemplateNeeded: number;
  };
  estimatedPaidTemplateCostInr: number;
  recipients: RecipientRow[];
}

interface MetaTemplateItem {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  rejectedReason?: string;
  bodyText: string;
  placeholderCount: number;
  hasVideoHeader: boolean;
}

interface SavedListItem {
  id: string;
  name: string;
  count: number;
  createdAt: number;
  contacts: Array<{ waId: string; name: string; phone: string; customTag?: string }>;
}

interface CtwaTemplatesStatus {
  day2Configured: boolean;
  day3Configured: boolean;
  day2Template: string;
  day3Template: string;
  day2Lang: string;
  day3Lang: string;
}

interface ReminderSummary {
  ctwa72hNonBuyers?: number;
  dueCtwaTouch4Count?: number;
  dueCtwaTouch5Count?: number;
  dueCtwaTotalCount?: number;
}

interface BroadcastHistoryItem {
  broadcastId: string;
  timestamp: number;
  attempted: number;
  sent: number;
  failedCount: number;
  source?: string;
  listName?: string;
  bucketStats?: {
    active24hSent?: number;
    ctwa72hFepSent?: number;
    reengageSent?: number;
  };
  estimatedPaidCostInr?: number;
}

const FREE_FORM_PRESETS = [
  {
    label: "🔥 Hot Deals Flash Drop",
    text: "வணக்கம் {{name}}! Yaga Mart-ல் இன்றைய லிமிடெட் ஸ்டாக் சலுகைகள் LIVE ஆகிவிட்டன 🎉 விலை & ஆர்டர் விவரம் பெற இங்கே ரிப்ளை செய்யுங்கள்: https://yagagroup.vercel.app/yaga-hot-deals",
    voice: "வணக்கம்! யாகா மார்ட்டில் இன்றைய சிறப்பு ஆஃபர் இப்போது லைவ் ஆகியுள்ளது. ஆர்டர் செய்ய உடனே மெசேஜ் பண்ணுங்க!",
  },
  {
    label: "🚀 YagaDigiNexus ₹499 Reel",
    text: "Hi {{name}}! Launch your business with our ₹499 AI Promo Reel + 24/7 Tamil/English WhatsApp Sales Bot 🚀 View live demo & pricing: https://yagagroup.vercel.app/digital-marketing",
    voice: "வணக்கம்! யாகா டிஜிநெக்ஸ் மூலம் நானூற்றி தொண்ணூற்று ஒன்பது ரூபாயில் உங்க பிசினஸுக்கு AI ரீல்ஸ் மற்றும் வாட்ஸ்அப் பாட் உடனே ஆரம்பிக்கலாம். டெமோ பார்க்க ரிப்ளை பண்ணுங்க!",
  },
  {
    label: "🏭 Wholesale Stock & MOQ",
    text: "Hi {{name}}! Fresh factory-rate Mobile Accessories stock arrived at Yaga Wholesale 📦 Same-day dispatch & GST billing: https://yagagroup.vercel.app/yagawholesale",
    voice: "வணக்கம் சார்! யாகா ஹோல்சேலில் புதிய மொபைல் ஆக்ஸசரீஸ் ஸ்டாக் வந்திருக்கு. ஹோல்சேல் பிரைஸ் லிஸ்ட் வேணும்னா ரிப்ளை பண்ணுங்க!",
  },
];

export function WhatsAppBulkBroadcastPanel() {
  const [sourceMode, setSourceMode] = useState<"buckets" | "csv">("buckets");
  const [selectedBuckets, setSelectedBuckets] = useState<BroadcastBucket[]>([
    "active_24h",
    "ctwa_72h_fep",
  ]);
  const [onlyNonBuyers, setOnlyNonBuyers] = useState(true);
  const [onlyCtwaLeads, setOnlyCtwaLeads] = useState(false);
  const [division, setDivision] = useState<CampaignIntent | "all">("all");
  const [leadTier, setLeadTier] = useState<"all" | "hot" | "warm" | "cold">("all");
  const [adSourceId, setAdSourceId] = useState("");
  const [search, setSearch] = useState("");
  const [maxRecipients, setMaxRecipients] = useState(100);

  // CSV / Mobile Contacts mode state
  const [rawCsvContacts, setRawCsvContacts] = useState("");
  const [csvFileLabel, setCsvFileLabel] = useState("");
  const [saveListChecked, setSaveListChecked] = useState(false);
  const [saveListName, setSaveListName] = useState("");
  const [savedLists, setSavedLists] = useState<SavedListItem[]>([]);
  const [csvPreview, setCsvPreview] = useState<CsvPreviewData | null>(null);

  const [freeFormText, setFreeFormText] = useState(FREE_FORM_PRESETS[0].text);
  const [imageUrl, setImageUrl] = useState("");
  const [voiceText, setVoiceText] = useState("");

  const [metaTemplates, setMetaTemplates] = useState<MetaTemplateItem[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en");
  const [templateParamsInput, setTemplateParamsInput] = useState(
    "{{name}}, Today's Special Offer, https://yagagroup.vercel.app/yaga-hot-deals"
  );
  const [templateVideoMediaId, setTemplateVideoMediaId] = useState("");
  const [templateCategory, setTemplateCategory] = useState<"marketing" | "utility">("marketing");

  const [preview, setPreview] = useState<BroadcastPreviewData | null>(null);
  const [ctwaTemplates, setCtwaTemplates] = useState<CtwaTemplatesStatus | null>(null);
  const [reminderSummary, setReminderSummary] = useState<ReminderSummary | null>(null);
  const [history, setHistory] = useState<BroadcastHistoryItem[]>([]);
  const [showTemplateGuide, setShowTemplateGuide] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [lastRunResults, setLastRunResults] = useState<
    Array<{ waId: string; name: string; bucket: string; mode: string; ok: boolean; error?: string }>
  >([]);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview_bulk_broadcast",
          buckets: selectedBuckets,
          onlyNonBuyers,
          onlyCtwaLeads,
          division,
          leadTier,
          adSourceId: adSourceId || undefined,
          search: search || undefined,
          maxRecipients,
          templateCategory,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreview(data.preview || null);
        setCtwaTemplates(data.ctwaTemplates || null);
        setMetaTemplates(data.metaTemplates || []);
        setSavedLists(data.savedLists || []);
        setReminderSummary(data.reminderPreview || null);
        setHistory(data.history || []);
        if (!templateName) {
          const firstApproved = (data.metaTemplates || []).find(
            (t: MetaTemplateItem) => t.status === "APPROVED"
          );
          if (firstApproved) {
            setTemplateName(firstApproved.name);
            setTemplateLanguage(firstApproved.language);
            setTemplateCategory(firstApproved.category === "UTILITY" ? "utility" : "marketing");
          } else if (data.ctwaTemplates?.day2Template) {
            setTemplateName(data.ctwaTemplates.day2Template);
            setTemplateLanguage(data.ctwaTemplates.day2Lang || "en");
          }
        }
      } else {
        setStatusMsg(data.error || "Failed to load broadcast audience.");
      }
    } catch {
      setStatusMsg("Network error while loading broadcast audience.");
    } finally {
      setLoading(false);
    }
  }, [
    selectedBuckets,
    onlyNonBuyers,
    onlyCtwaLeads,
    division,
    leadTier,
    adSourceId,
    search,
    maxRecipients,
    templateCategory,
    templateName,
  ]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  const previewCsvContacts = useCallback(
    async (rawOverride?: string) => {
      const raw = rawOverride !== undefined ? rawOverride : rawCsvContacts;
      if (!raw.trim()) {
        setCsvPreview(null);
        return;
      }
      setBusy(true);
      try {
        const res = await fetch("/api/admin/whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "preview_csv_broadcast",
            rawContacts: raw,
            onlyNonBuyers,
            templateCategory,
            maxRecipients,
          }),
        });
        const data = await res.json();
        if (data.ok && data.csvPreview) {
          setCsvPreview(data.csvPreview);
          if (data.savedLists) setSavedLists(data.savedLists);
        } else {
          setStatusMsg(data.error || "Could not parse contacts.");
        }
      } catch {
        setStatusMsg("Network error while parsing contacts.");
      } finally {
        setBusy(false);
      }
    },
    [rawCsvContacts, onlyNonBuyers, templateCategory, maxRecipients]
  );

  async function syncMetaTemplates() {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list_meta_templates" }),
      });
      const data = await res.json();
      if (data.templates) {
        setMetaTemplates(data.templates);
        const approved = data.templates.filter((t: MetaTemplateItem) => t.status === "APPROVED").length;
        const pending = data.templates.filter((t: MetaTemplateItem) => t.status === "PENDING").length;
        setStatusMsg(
          `Synced ${data.templates.length} Meta templates (${approved} APPROVED, ${pending} PENDING).`
        );
      } else {
        setStatusMsg(data.error || "Could not fetch Meta templates.");
      }
    } finally {
      setBusy(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileLabel(file.name);
    if (!saveListName) {
      setSaveListName(file.name.replace(/\.(csv|txt)$/i, ""));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const txt = typeof reader.result === "string" ? reader.result : "";
      setRawCsvContacts(txt);
      previewCsvContacts(txt);
    };
    reader.readAsText(file);
  }

  function loadSavedListIntoCsv(listId: string) {
    const found = savedLists.find((l) => l.id === listId);
    if (!found) return;
    const textLines = [
      "Name,Phone,Tag",
      ...found.contacts.map((c) => `${c.name},${c.phone},${c.customTag || ""}`),
    ].join("\n");
    setRawCsvContacts(textLines);
    setCsvFileLabel(`Saved: ${found.name}`);
    previewCsvContacts(textLines);
  }

  async function removeSavedList(listId: string) {
    if (!window.confirm("Delete this saved contact list?")) return;
    const res = await fetch("/api/admin/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_contact_list", id: listId }),
    });
    const data = await res.json();
    if (data.savedLists) setSavedLists(data.savedLists);
  }

  function toggleBucket(bucket: BroadcastBucket) {
    setSelectedBuckets((prev) =>
      prev.includes(bucket) ? prev.filter((b) => b !== bucket) : [...prev, bucket]
    );
  }

  function onSelectMetaTemplate(name: string) {
    setTemplateName(name);
    const match = metaTemplates.find((t) => t.name === name);
    if (match) {
      setTemplateLanguage(match.language || "en");
      setTemplateCategory(match.category === "UTILITY" ? "utility" : "marketing");
    }
  }

  async function executeBroadcast(dryRun: boolean) {
    const activeRecipients =
      sourceMode === "csv" ? csvPreview?.recipients || [] : preview?.recipients || [];
    if (!activeRecipients.length) {
      setStatusMsg(
        sourceMode === "csv"
          ? "Upload a .csv file or paste mobile numbers and click Preview CSV first."
          : "No recipients match the current filters."
      );
      return;
    }

    const n24 = activeRecipients.filter((r) => r.bucket === "active_24h").length;
    const n72 = activeRecipients.filter((r) => r.bucket === "ctwa_72h_fep").length;
    const nPaid = activeRecipients.filter((r) => r.bucket === "reengage_expired").length;
    const estCost =
      sourceMode === "csv"
        ? csvPreview?.estimatedPaidTemplateCostInr ?? 0
        : preview?.estimatedPaidTemplateCostInr ?? 0;

    if (
      !dryRun &&
      !window.confirm(
        `Send ${sourceMode === "csv" ? "CSV / Mobile Contacts" : "Hybrid"} Broadcast to ${activeRecipients.length} recipient(s)?\n` +
          `• 0–24h Free-Form: ${n24}\n` +
          `• 24–72h CTWA ₹0 Template: ${n72}\n` +
          `• >24h / CSV Paid Template: ${nPaid} (Est. ₹${estCost})`
      )
    ) {
      return;
    }

    setBusy(true);
    setStatusMsg("");
    try {
      const parsedParams = templateParamsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const endpointPayload =
        sourceMode === "csv"
          ? {
              action: "run_csv_broadcast",
              rawContacts: rawCsvContacts,
              onlyNonBuyers,
              maxRecipients,
              listName: saveListName.trim() || csvFileLabel || "CSV Contacts",
              saveList: saveListChecked,
              freeFormText,
              imageUrl: imageUrl.trim() || undefined,
              voiceText: voiceText.trim() || undefined,
              templateName: templateName.trim() || undefined,
              templateLanguage: templateLanguage.trim() || "en",
              templateBodyParams: parsedParams,
              templateVideoMediaId: templateVideoMediaId.trim() || undefined,
              templateCategory,
              dryRun,
            }
          : {
              action: "run_bulk_broadcast",
              buckets: selectedBuckets,
              onlyNonBuyers,
              onlyCtwaLeads,
              division,
              leadTier,
              adSourceId: adSourceId || undefined,
              search: search || undefined,
              maxRecipients,
              freeFormText,
              imageUrl: imageUrl.trim() || undefined,
              voiceText: voiceText.trim() || undefined,
              templateName: templateName.trim() || undefined,
              templateLanguage: templateLanguage.trim() || "en",
              templateBodyParams: parsedParams,
              templateVideoMediaId: templateVideoMediaId.trim() || undefined,
              templateCategory,
              dryRun,
            };

      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(endpointPayload),
      });
      const data = await res.json();
      if (!data.ok || !data.report) {
        setStatusMsg(data.error || "Broadcast failed.");
        return;
      }
      const rep = data.report;
      setLastRunResults(rep.results || []);
      if (data.savedLists) setSavedLists(data.savedLists);
      setStatusMsg(
        `${rep.dryRun ? "[Dry-Run] " : ""}${sourceMode === "csv" ? "CSV " : ""}Broadcast complete: ${rep.sent}/${rep.attempted} sent ` +
          `(24h Free-Form: ${rep.bucketStats.active24hSent} · 72h CTWA ₹0: ${rep.bucketStats.ctwa72hFepSent} · ` +
          `Template Sent: ${rep.bucketStats.reengageSent})` +
          `${rep.skippedNoTemplate ? ` · ${rep.skippedNoTemplate} skipped (need APPROVED Meta template)` : ""}` +
          `${rep.failedCount ? ` · ${rep.failedCount} failed` : ""}.`
      );
      if (!dryRun) {
        await loadPreview();
      }
    } catch {
      setStatusMsg("Network error during broadcast run.");
    } finally {
      setBusy(false);
    }
  }

  async function runCtwa72hDrip(dryRun: boolean) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "run_72h_ctwa",
          dryRun,
          day2TemplateOverride: templateName.trim() || undefined,
          day3TemplateOverride: ctwaTemplates?.day3Template || templateName.trim() || undefined,
          languageCode: templateLanguage.trim() || "en",
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.report) {
        setStatusMsg(data.error || "72h CTWA Drip failed.");
        return;
      }
      const rep = data.report;
      setStatusMsg(
        `${rep.dryRun ? "[Dry-Run] " : ""}72h CTWA ₹0 Drip: ${rep.sent}/${rep.attempted} sent ` +
          `(Day 2 @ 36h: ${rep.touchCounts?.[4] || 0}, Day 3 @ 60h: ${rep.touchCounts?.[5] || 0})` +
          `${rep.skippedMissingTemplate ? ` · ${rep.skippedMissingTemplate} waiting on WHATSAPP_CTWA_TEMPLATE_DAY2/3 env` : ""}.`
      );
      if (!dryRun) await loadPreview();
    } catch {
      setStatusMsg("Network error running 72h CTWA drip.");
    } finally {
      setBusy(false);
    }
  }

  const counts = preview?.counts;
  const activeRecipients =
    sourceMode === "csv" ? csvPreview?.recipients || [] : preview?.recipients || [];
  const selectedMetaTpl = metaTemplates.find((t) => t.name === templateName);

  const cardStyle: React.CSSProperties = {
    padding: "14px",
    background: "var(--card, #fff)",
    border: "1px solid var(--line, #e5e7eb)",
    borderRadius: "10px",
    display: "grid",
    gap: "10px",
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {/* Header & Source Switcher */}
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div>
            <strong style={{ fontSize: "15px" }}>
              📢 Smart Hybrid Bulk Broadcast (Chatbot Buckets &amp; .CSV / Mobile Contacts)
            </strong>
            <div style={{ fontSize: "12.5px", color: "#4b5563", marginTop: "2px" }}>
              Prevents <code>#131047</code>: 0–24h responders receive Free-Form + Voice (1,000/mo ₹0); 24–72h Ad Leads get Approved Template at ₹0; CSV &amp; 72h+ Contacts use Approved Meta Templates.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={syncMetaTemplates}
            >
              🔄 Sync Meta Templates ({metaTemplates.filter((t) => t.status === "APPROVED").length}/{metaTemplates.length})
            </button>
            <button
              type="button"
              className="btn outline"
              onClick={() => setShowTemplateGuide((v) => !v)}
            >
              {showTemplateGuide ? "Hide Template Guide" : "📋 Template Guide"}
            </button>
            <button type="button" className="btn outline" disabled={busy || loading} onClick={loadPreview}>
              {loading ? "Refreshing..." : "↻ Refresh"}
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", borderTop: "1px solid #f3f4f6", paddingTop: "10px" }}>
          <button
            type="button"
            className={sourceMode === "buckets" ? "btn" : "btn outline"}
            onClick={() => setSourceMode("buckets")}
          >
            📊 Chatbot &amp; 72h Ad Buckets ({(counts?.active24h ?? 0) + (counts?.ctwa72hFep ?? 0) + (counts?.reengageExpired ?? 0)})
          </button>
          <button
            type="button"
            className={sourceMode === "csv" ? "btn" : "btn outline"}
            onClick={() => setSourceMode("csv")}
          >
            📥 Upload .CSV / Mobile Contacts
          </button>
        </div>
      </div>

      {/* Collapsible Meta Template Guide */}
      {showTemplateGuide && (
        <div style={{ ...cardStyle, background: "#fefce8", borderColor: "#fde047" }}>
          <strong style={{ fontSize: "14px", color: "#854d0e" }}>
            📋 Meta Templates Status &amp; Copy-Paste Setup
          </strong>
          <div style={{ fontSize: "12.5px", color: "#422006", display: "grid", gap: "6px" }}>
            {metaTemplates.length > 0 ? (
              metaTemplates.map((t) => (
                <div key={t.id} style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                  <span>
                    <strong><code>{t.name}</code></strong> ({t.language} · {t.category} · {t.placeholderCount} params)
                  </span>
                  <span style={{ fontWeight: 700, color: t.status === "APPROVED" ? "#15803d" : t.status === "PENDING" ? "#b45309" : "#b91c1c" }}>
                    {t.status}
                  </span>
                </div>
              ))
            ) : (
              <div>No Meta templates loaded yet. Click Sync Meta Templates above.</div>
            )}
          </div>
        </div>
      )}

      {sourceMode === "buckets" ? (
        <>
          {/* 3 Clickable Bucket Cards */}
          <div style={cardStyle}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "10px" }}>
              <button
                type="button"
                onClick={() => toggleBucket("active_24h")}
                style={{
                  textAlign: "left",
                  padding: "12px",
                  borderRadius: "10px",
                  border: selectedBuckets.includes("active_24h") ? "2px solid #16a34a" : "1px solid #d1d5db",
                  background: selectedBuckets.includes("active_24h") ? "#f0fdf4" : "#fff",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: "#166534", fontSize: "13.5px" }}>🟢 Bucket 1: 0–24h Active</strong>
                  <span style={{ fontWeight: 700, fontSize: "18px", color: "#15803d" }}>
                    {counts?.active24h ?? "—"}
                  </span>
                </div>
                <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
                  Replied &le; 23.5h ago (incl. 72h+ responders!). Supports Free-Form + Image + Voice Note. <strong>1,000/mo ₹0</strong>, then ₹0.115.
                </div>
              </button>

              <button
                type="button"
                onClick={() => toggleBucket("ctwa_72h_fep")}
                style={{
                  textAlign: "left",
                  padding: "12px",
                  borderRadius: "10px",
                  border: selectedBuckets.includes("ctwa_72h_fep") ? "2px solid #2563eb" : "1px solid #d1d5db",
                  background: selectedBuckets.includes("ctwa_72h_fep") ? "#eff6ff" : "#fff",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: "#1d4ed8", fontSize: "13.5px" }}>🔵 Bucket 2: 24–72h Ad FEP</strong>
                  <span style={{ fontWeight: 700, fontSize: "18px", color: "#1d4ed8" }}>
                    {counts?.ctwa72hFep ?? "—"}
                  </span>
                </div>
                <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
                  FB/IG Click-to-WhatsApp Ad leads inside 72h. Sent via Approved Template at <strong>₹0 (Unlimited FEP)</strong>!
                </div>
              </button>

              <button
                type="button"
                onClick={() => toggleBucket("reengage_expired")}
                style={{
                  textAlign: "left",
                  padding: "12px",
                  borderRadius: "10px",
                  border: selectedBuckets.includes("reengage_expired") ? "2px solid #d97706" : "1px solid #d1d5db",
                  background: selectedBuckets.includes("reengage_expired") ? "#fffbeb" : "#fff",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: "#b45309", fontSize: "13.5px" }}>🟡 Bucket 3: 72h+ Expired</strong>
                  <span style={{ fontWeight: 700, fontSize: "18px", color: "#b45309" }}>
                    {counts?.reengageExpired ?? "—"}
                  </span>
                </div>
                <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
                  Past 24h &amp; 72h windows. Paid Template (~₹0.863 Marketing / ₹0.115 Utility). Replies move to Bucket 1!
                </div>
              </button>
            </div>

            {/* Auto 72h CTWA Drip Quick Bar */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                fontSize: "12.5px",
              }}
            >
              <div>
                <strong>⚡ Auto 72h CTWA Drip (Hourly Cron):</strong>{" "}
                {reminderSummary?.ctwa72hNonBuyers ?? 0} in 24–72h Ad window · Due Now:{" "}
                <strong>{reminderSummary?.dueCtwaTotalCount ?? 0}</strong> (Day 2 @ 36h:{" "}
                {reminderSummary?.dueCtwaTouch4Count ?? 0} · Day 3 @ 60h:{" "}
                {reminderSummary?.dueCtwaTouch5Count ?? 0}) ·{" "}
                <span style={{ color: ctwaTemplates?.day2Configured ? "#15803d" : "#b45309", fontWeight: 600 }}>
                  {ctwaTemplates?.day2Configured
                    ? `Templates Active (${ctwaTemplates.day2Template})`
                    : "Set WHATSAPP_CTWA_TEMPLATE_DAY2 / DAY3 env after Meta approval"}
                </span>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button type="button" className="btn outline" disabled={busy} onClick={() => runCtwa72hDrip(true)}>
                  Dry-Run 72h Drip
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => runCtwa72hDrip(false)}>
                  Run Due 72h CTWA Now ({reminderSummary?.dueCtwaTotalCount ?? 0})
                </button>
              </div>
            </div>
          </div>

          {/* Filters */}
          <div style={cardStyle}>
            <strong style={{ fontSize: "14px" }}>🎯 Audience Filters</strong>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "13px" }}>
              <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
                <input type="checkbox" checked={onlyNonBuyers} onChange={(e) => setOnlyNonBuyers(e.target.checked)} />
                Only Non-Buyers
              </label>
              <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
                <input type="checkbox" checked={onlyCtwaLeads} onChange={(e) => setOnlyCtwaLeads(e.target.checked)} />
                Only Meta Ad (CTWA) Leads
              </label>
              <select
                value={division}
                onChange={(e) => setDivision(e.target.value as CampaignIntent | "all")}
                style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
              >
                <option value="all">All Divisions</option>
                <option value="hot_deals">Yaga Hot Deals</option>
                <option value="digital">YagaDigiNexus (Agency)</option>
                <option value="wholesale">Yaga Wholesale</option>
                <option value="jewellery">Yaga Jewellery</option>
                <option value="mobiles">Mobiles &amp; Accessories</option>
              </select>
              <select
                value={leadTier}
                onChange={(e) => setLeadTier(e.target.value as "all" | "hot" | "warm" | "cold")}
                style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
              >
                <option value="all">All Lead Tiers</option>
                <option value="hot">🔥 Hot Leads</option>
                <option value="warm">🌤️ Warm Leads</option>
                <option value="cold">❄️ Cold Leads</option>
              </select>
              {(preview?.adSources.length || 0) > 0 && (
                <select
                  value={adSourceId}
                  onChange={(e) => setAdSourceId(e.target.value)}
                  style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
                >
                  <option value="">All Meta Ads</option>
                  {preview?.adSources.map((src) => (
                    <option key={src.adSourceId} value={src.adSourceId}>
                      Ad {src.adSourceId.slice(-8)} ({src.count}) {src.headline ? `— ${src.headline.slice(0, 24)}` : ""}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or phone..."
                style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db", minWidth: "160px" }}
              />
              <select
                value={maxRecipients}
                onChange={(e) => setMaxRecipients(Number(e.target.value))}
                style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
              >
                <option value={25}>Max 25</option>
                <option value={50}>Max 50</option>
                <option value={100}>Max 100</option>
                <option value={250}>Max 250</option>
              </select>
            </div>
          </div>
        </>
      ) : (
        /* CSV / Mobile Contacts Importer Card */
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <strong style={{ fontSize: "14px" }}>
              📥 Upload .CSV or Paste Mobile Contacts (Google CSV / Excel / Plain Numbers)
            </strong>
            {savedLists.length > 0 && (
              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                <select
                  defaultValue=""
                  onChange={(e) => e.target.value && loadSavedListIntoCsv(e.target.value)}
                  style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
                >
                  <option value="">📂 Load Saved Contact List…</option>
                  {savedLists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.count} contacts)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "12.5px" }}>
            <label style={{ padding: "6px 12px", borderRadius: "8px", border: "1px dashed #2563eb", background: "#eff6ff", color: "#1d4ed8", fontWeight: 600, cursor: "pointer" }}>
              📄 Choose .CSV / .TXT File
              <input type="file" accept=".csv,.txt" onChange={handleCsvFileUpload} style={{ display: "none" }} />
            </label>
            {csvFileLabel && <span style={{ color: "#166534", fontWeight: 600 }}>Loaded: {csvFileLabel}</span>}
            <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
              <input type="checkbox" checked={onlyNonBuyers} onChange={(e) => setOnlyNonBuyers(e.target.checked)} />
              Exclude Past Buyers
            </label>
            <select
              value={maxRecipients}
              onChange={(e) => setMaxRecipients(Number(e.target.value))}
              style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
            >
              <option value={25}>Batch Max 25</option>
              <option value={50}>Batch Max 50</option>
              <option value={100}>Batch Max 100</option>
              <option value={250}>Batch Max 250</option>
            </select>
          </div>

          <textarea
            rows={5}
            value={rawCsvContacts}
            onChange={(e) => setRawCsvContacts(e.target.value)}
            placeholder={`Paste mobile numbers or CSV rows here, e.g.:\nName,Phone,City\nKarthik,9876543210,Sendurai\nPriya,+91 91234 56789,Ariyalur`}
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px", fontFamily: "monospace" }}
          />

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", fontSize: "12.5px" }}>
              <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
                <input type="checkbox" checked={saveListChecked} onChange={(e) => setSaveListChecked(e.target.checked)} />
                Save list on Send
              </label>
              {saveListChecked && (
                <input
                  type="text"
                  value={saveListName}
                  onChange={(e) => setSaveListName(e.target.value)}
                  placeholder="List name (e.g. Sendurai VIPs)"
                  style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
                />
              )}
            </div>
            <button type="button" className="btn" disabled={busy || !rawCsvContacts.trim()} onClick={() => previewCsvContacts()}>
              🔍 Parse Contacts &amp; Calculate Cost
            </button>
          </div>

          {csvPreview && (
            <div style={{ padding: "10px 12px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: "12.5px", display: "grid", gap: "4px" }}>
              <div>
                <strong>Parsed:</strong> {csvPreview.parseStats.validCount} valid · {csvPreview.parseStats.duplicatesRemoved} duplicates removed · {csvPreview.parseStats.invalidCount} invalid skipped · {csvPreview.optedOutExcluded} opted-out suppressed
              </div>
              <div>
                <strong>Smart Window Routing:</strong>{" "}
                <span style={{ color: "#15803d", fontWeight: 600 }}>{csvPreview.counts.active24h} in 0–24h (₹0)</span> ·{" "}
                <span style={{ color: "#1d4ed8", fontWeight: 600 }}>{csvPreview.counts.ctwa72hFep} in 24–72h Ad (₹0)</span> ·{" "}
                <span style={{ color: "#b45309", fontWeight: 600 }}>{csvPreview.counts.paidTemplateNeeded} Cold CSV (Est. ₹{csvPreview.estimatedPaidTemplateCostInr})</span>
              </div>
            </div>
          )}

          {savedLists.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "11.5px" }}>
              {savedLists.map((l) => (
                <span key={l.id} style={{ padding: "3px 8px", borderRadius: "999px", background: "#f3f4f6", display: "inline-flex", gap: "6px", alignItems: "center" }}>
                  <button type="button" onClick={() => loadSavedListIntoCsv(l.id)} style={{ border: 0, background: "transparent", cursor: "pointer", fontWeight: 600 }}>
                    📂 {l.name} ({l.count})
                  </button>
                  <button type="button" onClick={() => removeSavedList(l.id)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "#b91c1c" }} title="Delete list">
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Dual Composer */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "14px" }}>
        {/* Left: Bucket 1 Free-form Composer */}
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px", color: "#166534" }}>
            🟢 For 0–24h Active Responders (Free-Form + Tamil Voice)
          </strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {FREE_FORM_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="btn outline"
                style={{ fontSize: "11.5px", padding: "4px 8px" }}
                onClick={() => {
                  setFreeFormText(p.text);
                  setVoiceText(p.voice);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <textarea
            rows={4}
            value={freeFormText}
            onChange={(e) => setFreeFormText(e.target.value)}
            placeholder="Optional for CSV (if left blank and a Template is chosen, 24h overlaps also receive the Template). Supports {{name}}."
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "13px" }}
          />
          <input
            type="url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Optional Image URL (https://...jpg/.png)"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
          <textarea
            rows={2}
            value={voiceText}
            onChange={(e) => setVoiceText(e.target.value)}
            placeholder="Optional Tamil Voice Note script (synthesized once as playable MP3 for 0–24h recipients)"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
        </div>

        {/* Right: Approved Meta Template Composer */}
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px", color: "#1d4ed8" }}>
            🔵🟡 Approved Meta Template (Required for 24–72h Ad, 72h+ &amp; CSV Contacts)
          </strong>
          {metaTemplates.length > 0 && (
            <select
              value={metaTemplates.some((t) => t.name === templateName) ? templateName : ""}
              onChange={(e) => e.target.value && onSelectMetaTemplate(e.target.value)}
              style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #93c5fd", background: "#eff6ff", fontSize: "12.5px", fontWeight: 600 }}
            >
              <option value="">-- Select from Live Meta Templates ({metaTemplates.length}) --</option>
              {metaTemplates.map((t) => (
                <option key={t.id} value={t.name}>
                  [{t.status}] {t.name} ({t.language} · {t.category})
                </option>
              ))}
            </select>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" }}>
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Meta Template Name (e.g. yaga_vip_offer_reengage)"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
            <input
              type="text"
              value={templateLanguage}
              onChange={(e) => setTemplateLanguage(e.target.value)}
              placeholder="Lang (en / ta)"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
          </div>
          {selectedMetaTpl?.bodyText && (
            <div style={{ padding: "8px", borderRadius: "6px", background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: "11.5px", color: "#334155" }}>
              <strong>Template Body ({selectedMetaTpl.status}):</strong> {selectedMetaTpl.bodyText}
            </div>
          )}
          <input
            type="text"
            value={templateParamsInput}
            onChange={(e) => setTemplateParamsInput(e.target.value)}
            placeholder="Comma params {{1}}, {{2}}, {{3}} (supports {{name}} & {{tag}})"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <input
              type="text"
              value={templateVideoMediaId}
              onChange={(e) => setTemplateVideoMediaId(e.target.value)}
              placeholder="Optional Video Media ID"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
            <select
              value={templateCategory}
              onChange={(e) => setTemplateCategory(e.target.value as "marketing" | "utility")}
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            >
              <option value="marketing">Marketing (₹0.8631 if &gt;72h / CSV)</option>
              <option value="utility">Utility (₹0.1150 if &gt;72h / CSV)</option>
            </select>
          </div>
          <div style={{ fontSize: "12px", color: "#4b5563" }}>
            Note: Only templates marked <strong>APPROVED</strong> can be delivered to &gt;24h / CSV numbers. Contacts inside <strong>24h–72h CTWA FEP</strong> still pay <strong>₹0</strong>.
          </div>
        </div>
      </div>

      {/* Launch Bar */}
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ fontSize: "13px" }}>
            <strong>Matched Recipients: {activeRecipients.length}</strong> · Est. Paid Template Cost:{" "}
            <strong>
              ₹
              {sourceMode === "csv"
                ? csvPreview?.estimatedPaidTemplateCostInr ?? 0
                : preview?.estimatedPaidTemplateCostInr ?? 0}
            </strong>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn outline"
              disabled={busy || !activeRecipients.length}
              onClick={() => executeBroadcast(true)}
            >
              🧪 Dry-Run Test ({activeRecipients.length})
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !activeRecipients.length}
              onClick={() => executeBroadcast(false)}
            >
              🚀 Send {sourceMode === "csv" ? "CSV" : "Hybrid"} Broadcast ({activeRecipients.length})
            </button>
          </div>
        </div>

        {statusMsg && (
          <div style={{ padding: "10px 12px", borderRadius: "8px", background: "#f3f4f6", fontSize: "13px", fontWeight: 500 }}>
            {statusMsg}
          </div>
        )}

        {lastRunResults.length > 0 && (
          <div style={{ maxHeight: "180px", overflowY: "auto", fontSize: "12px", borderTop: "1px solid #e5e7eb", paddingTop: "8px" }}>
            {lastRunResults.slice(0, 30).map((r, i) => (
              <div key={`${r.waId}_${i}`} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
                <span>
                  {r.ok ? "✅" : "❌"} {r.name} ({r.waId}) · <code>{r.mode}</code>
                </span>
                <span style={{ color: r.ok ? "#15803d" : "#b91c1c" }}>{r.ok ? "Sent" : r.error}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Matched Audience Table */}
      <div style={cardStyle}>
        <strong style={{ fontSize: "14px" }}>
          👥 Preview Recipients ({activeRecipients.length})
        </strong>
        <div style={{ overflowX: "auto", maxHeight: "280px", overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb", color: "#6b7280" }}>
                <th style={{ padding: "6px" }}>Contact</th>
                <th style={{ padding: "6px" }}>Window Bucket</th>
                <th style={{ padding: "6px" }}>Source / Tag</th>
                <th style={{ padding: "6px" }}>Meta Cost</th>
              </tr>
            </thead>
            <tbody>
              {activeRecipients.map((r) => (
                <tr key={r.waId} style={{ borderBottom: "1px solid #f3f4f6" }}>
                  <td style={{ padding: "6px" }}>
                    <strong>{r.name}</strong>
                    <div style={{ fontSize: "11px", color: "#6b7280" }}>
                      {r.waId} {r.hoursSinceInbound >= 0 ? `· ${r.hoursSinceInbound}h ago` : "· CSV Contact"}{" "}
                      {r.isBuyer ? "· 🛒 Buyer" : ""}
                    </div>
                  </td>
                  <td style={{ padding: "6px" }}>
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        fontWeight: 600,
                        background:
                          r.bucket === "active_24h"
                            ? "#dcfce7"
                            : r.bucket === "ctwa_72h_fep"
                              ? "#dbeafe"
                              : "#fef3c7",
                        color:
                          r.bucket === "active_24h"
                            ? "#166534"
                            : r.bucket === "ctwa_72h_fep"
                              ? "#1d4ed8"
                              : "#92400e",
                      }}
                    >
                      {r.bucket === "active_24h"
                        ? "0–24h Free-form"
                        : r.bucket === "ctwa_72h_fep"
                          ? `24–72h Ad (${r.hoursRemaining72h ?? 0}h left)`
                          : sourceMode === "csv"
                            ? "Cold CSV Template"
                            : "72h+ Expired"}
                    </span>
                  </td>
                  <td style={{ padding: "6px", fontSize: "11.5px" }}>
                    {r.customTag || (r.isCtwa ? r.adHeadline || r.adSourceId || "Meta CTWA Ad" : r.campaignIntent)}
                  </td>
                  <td style={{ padding: "6px", fontSize: "11.5px", color: "#374151" }}>{r.costLabel}</td>
                </tr>
              ))}
              {!loading && !activeRecipients.length && (
                <tr>
                  <td colSpan={4} style={{ padding: "12px", textAlign: "center", color: "#6b7280" }}>
                    No recipients ready yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Broadcast Logs */}
      {history.length > 0 && (
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px" }}>📊 Recent Broadcast History</strong>
          <div style={{ display: "grid", gap: "6px", fontSize: "12.5px" }}>
            {history.map((h) => (
              <div
                key={h.broadcastId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                  padding: "6px 8px",
                  background: "#f9fafb",
                  borderRadius: "6px",
                }}
              >
                <span>
                  {new Date(h.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                  {h.listName ? ` [${h.listName}]` : ""} —{" "}
                  <strong>{h.sent}/{h.attempted}</strong> sent (24h: {h.bucketStats?.active24hSent ?? 0} · 72h CTWA:{" "}
                  {h.bucketStats?.ctwa72hFepSent ?? 0} · Template: {h.bucketStats?.reengageSent ?? 0})
                </span>
                <span>Est. Paid Cost: ₹{h.estimatedPaidCostInr ?? 0}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
