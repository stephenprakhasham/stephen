import { ChangeEvent, useEffect, useMemo, useState } from "react";

type Role = "owner" | "manager" | "cashier";
type Screen = "pos" | "products" | "reports" | "settings";
type Language = "en" | "ta" | "hi";
type PaymentMethod = "cash" | "upi" | "card" | "credit";

type ProductTranslation = { languageCode: Language; name: string; status: "verified" | "draft"; source: "manual" | "translated" };
type Product = { id: string; primaryLanguage: Language; translations: ProductTranslation[]; sku: string; barcode: string; price: number; gst: number; stock: number; unit: string; active: boolean };
type ProductDraft = { entryLanguage: "ta" | "en"; name: string; tamilName: string; sku: string; barcode: string; price: string; gst: string; stock: string; unit: string };
type TranslationJob = { id: string; productId: string; sourceText: string; status: "pending" | "processing" | "failed"; error?: string };
type CartLine = { product: Product; quantity: number; discount: number };
type Sale = { id: string; invoice: string; createdAt: string; lines: CartLine[]; customer: string; payments: Record<PaymentMethod, number>; subtotal: number; discount: number; tax: number; total: number; status: "completed" | "held" | "voided" | "returned" };

const seedProducts: Product[] = [
  { id: "p-001", primaryLanguage: "ta", translations: [{ languageCode: "en", name: "Aavin Milk 500 ml", status: "verified", source: "manual" }, { languageCode: "ta", name: "ஆவின் பால் 500 மி.லி.", status: "verified", source: "manual" }, { languageCode: "hi", name: "आविन दूध 500 मि.ली.", status: "draft", source: "translated" }], sku: "MILK-500", barcode: "890100000001", price: 28, gst: 0, stock: 40, unit: "piece", active: true },
  { id: "p-002", primaryLanguage: "ta", translations: [{ languageCode: "en", name: "Britannia Bread", status: "verified", source: "manual" }, { languageCode: "ta", name: "பிரிட்டானியா பிரெட்", status: "verified", source: "manual" }], sku: "BREAD-400", barcode: "890100000002", price: 45, gst: 5, stock: 22, unit: "piece", active: true },
  { id: "p-003", primaryLanguage: "ta", translations: [{ languageCode: "en", name: "Mobile Charger 20W", status: "verified", source: "manual" }, { languageCode: "ta", name: "மொபைல் சார்ஜர் 20W", status: "verified", source: "manual" }], sku: "MOB-CH-20", barcode: "890100000003", price: 699, gst: 18, stock: 9, unit: "piece", active: true },
  { id: "p-004", primaryLanguage: "ta", translations: [{ languageCode: "en", name: "Tea Powder 250 g", status: "verified", source: "manual" }, { languageCode: "ta", name: "தேயிலைத் தூள் 250 கிராம்", status: "verified", source: "manual" }], sku: "TEA-250", barcode: "890100000004", price: 145, gst: 5, stock: 18, unit: "piece", active: true },
];

const copy = {
  en: { pos: "Billing", products: "Products", reports: "Reports", settings: "Settings", search: "Scan barcode or search products", cart: "Current bill", customer: "Customer name / mobile", subtotal: "Subtotal", discount: "Discount", tax: "GST", total: "Grand total", hold: "Hold bill", complete: "Complete sale", print: "Print receipt", addProduct: "Add product", today: "Today's sales", sync: "Offline • pending sync", language: "தமிழ்", noItems: "Add products to start a bill", payment: "Payment", role: "Role", stock: "Stock", price: "Price", gst: "GST", quantity: "Qty", save: "Save", import: "Import CSV", sales: "Sales", bills: "Bills", cash: "Cash", upi: "UPI", card: "Card", credit: "Credit", held: "Held bills", void: "Void", returnSale: "Return" },
  ta: { pos: "பில்லிங்", products: "பொருட்கள்", reports: "அறிக்கைகள்", settings: "அமைப்புகள்", search: "பார்கோடு ஸ்கேன் செய்யவும் அல்லது பொருளைத் தேடவும்", cart: "தற்போதைய பில்", customer: "வாடிக்கையாளர் பெயர் / மொபைல்", subtotal: "துணைத்தொகை", discount: "தள்ளுபடி", tax: "GST", total: "மொத்தம்", hold: "பில் வைத்திரு", complete: "விற்பனையை முடி", print: "ரசீதை அச்சிடு", addProduct: "பொருள் சேர்", today: "இன்றைய விற்பனை", sync: "ஆஃப்லைன் • ஒத்திசைவு நிலுவையில்", language: "English", noItems: "பில்லைத் தொடங்க பொருட்களைச் சேர்க்கவும்", payment: "பணம் செலுத்துதல்", role: "பங்கு", stock: "இருப்பு", price: "விலை", gst: "GST", quantity: "அளவு", save: "சேமி", import: "CSV இறக்குமதி", sales: "விற்பனை", bills: "பில்கள்", cash: "ரொக்கம்", upi: "UPI", card: "கார்டு", credit: "கடன்", held: "நிலுவை பில்கள்", void: "ரத்து", returnSale: "திருப்பி எடு" },
  hi: { pos: "बिलिंग", products: "उत्पाद", reports: "रिपोर्ट", settings: "सेटिंग्स", search: "बारकोड स्कैन करें या उत्पाद खोजें", cart: "वर्तमान बिल", customer: "ग्राहक नाम / मोबाइल", subtotal: "उप-योग", discount: "छूट", tax: "GST", total: "कुल", hold: "बिल रोकें", complete: "बिक्री पूरी करें", print: "रसीद प्रिंट करें", addProduct: "उत्पाद जोड़ें", today: "आज की बिक्री", sync: "ऑफ़लाइन • सिंक बाकी", language: "தமிழ்", noItems: "बिल शुरू करने के लिए उत्पाद जोड़ें", payment: "भुगतान", role: "भूमिका", stock: "स्टॉक", price: "कीमत", gst: "GST", quantity: "मात्रा", save: "सहेजें", import: "CSV आयात", sales: "बिक्री", bills: "बिल", cash: "नकद", upi: "UPI", card: "कार्ड", credit: "उधार", held: "रखे हुए बिल", void: "रद्द", returnSale: "वापसी" },
} as const;

const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const load = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return fallback; } };
const emptyProductDraft = (): ProductDraft => ({ entryLanguage: "ta", name: "", tamilName: "", sku: "", barcode: "", price: "", gst: "0", stock: "", unit: "piece" });
const suggestTamilName = (value: string) => value.trim()
  .replace(/\bAavin\b/gi, "ஆவின்").replace(/\bBritannia\b/gi, "பிரிட்டானியா")
  .replace(/\bMysore Sandal\b/gi, "மைசூர் சந்தன").replace(/\bHamam\b/gi, "ஹமாம்").replace(/\bSoap\b/gi, "சோப்பு")
  .replace(/\bMilk\b/gi, "பால்").replace(/\bBread\b/gi, "பிரெட்")
  .replace(/\bTea Powder\b/gi, "தேயிலைத் தூள்").replace(/\bMobile Charger\b/gi, "மொபைல் சார்ஜர்")
  .replace(/\bRice\b/gi, "அரிசி").replace(/\bSugar\b/gi, "சர்க்கரை").replace(/\bOil\b/gi, "எண்ணெய்");
const normalizeProducts = (items: unknown): Product[] => Array.isArray(items) ? items.map((item) => {
  const product = item as Product & { name?: string };
  const sample = seedProducts.find((seed) => seed.id === product.id);
  if (Array.isArray(product.translations)) {
    if (!sample || product.translations.some((translation) => translation.languageCode === "ta")) return product;
    const translations = [...sample.translations.map((translation) => product.translations.find((saved) => saved.languageCode === translation.languageCode) || translation), ...product.translations.filter((translation) => !sample.translations.some((sampleTranslation) => sampleTranslation.languageCode === translation.languageCode))];
    return { ...product, primaryLanguage: "ta", translations };
  }
  if (sample) return { ...product, primaryLanguage: sample.primaryLanguage, translations: sample.translations };
  return { ...product, primaryLanguage: "en", translations: [{ languageCode: "en", name: product.name || "New product", status: "verified", source: "manual" }] };
}) : seedProducts;

export default function App() {
  const [language, setLanguage] = useState<Language>(() => load("yaga.language", "ta"));
  const [role, setRole] = useState<Role>(() => load("yaga.role", "cashier"));
  const [screen, setScreen] = useState<Screen>("pos");
  const [products, setProducts] = useState<Product[]>(() => normalizeProducts(load("yaga.products", seedProducts)));
  const [sales, setSales] = useState<Sale[]>(() => load("yaga.sales", []));
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState("");
  const [query, setQuery] = useState("");
  const [billDiscount, setBillDiscount] = useState(0);
  const [payments, setPayments] = useState<Record<PaymentMethod, number>>({ cash: 0, upi: 0, card: 0, credit: 0 });
  const [held, setHeld] = useState<Sale[]>(() => load("yaga.held", []));
  const [newProduct, setNewProduct] = useState<ProductDraft>(emptyProductDraft);
  const [autoTranslate, setAutoTranslate] = useState<boolean>(() => load("yaga.autoTranslateTamil", false));
  const [translationServiceUrl, setTranslationServiceUrl] = useState<string>(() => load("yaga.translationServiceUrl", ""));
  const [translationJobs, setTranslationJobs] = useState<TranslationJob[]>(() => load("yaga.translationJobs", []));
  const [notice, setNotice] = useState("Ready for offline billing");
  const t = copy[language];
  const productName = (product: Product, requestedLanguage = language) => product.translations.find((translation) => translation.languageCode === requestedLanguage)?.name
    || product.translations.find((translation) => translation.languageCode === product.primaryLanguage)?.name
    || product.translations[0]?.name
    || "Unnamed product";
  const setTranslation = (productId: string, languageCode: Language, name: string) => setProducts((current) => current.map((product) => {
    if (product.id !== productId) return product;
    const existing = product.translations.find((translation) => translation.languageCode === languageCode);
    const translations: ProductTranslation[] = existing
      ? product.translations.map((translation) => translation.languageCode === languageCode ? { ...translation, name } : translation)
      : [...product.translations, { languageCode, name, status: "draft", source: "manual" }];
    return { ...product, translations };
  }));

  useEffect(() => localStorage.setItem("yaga.language", JSON.stringify(language)), [language]);
  useEffect(() => localStorage.setItem("yaga.role", JSON.stringify(role)), [role]);
  useEffect(() => localStorage.setItem("yaga.products", JSON.stringify(products)), [products]);
  useEffect(() => localStorage.setItem("yaga.sales", JSON.stringify(sales)), [sales]);
  useEffect(() => localStorage.setItem("yaga.held", JSON.stringify(held)), [held]);
  useEffect(() => localStorage.setItem("yaga.autoTranslateTamil", JSON.stringify(autoTranslate)), [autoTranslate]);
  useEffect(() => localStorage.setItem("yaga.translationServiceUrl", JSON.stringify(translationServiceUrl)), [translationServiceUrl]);
  useEffect(() => localStorage.setItem("yaga.translationJobs", JSON.stringify(translationJobs)), [translationJobs]);
  useEffect(() => {
    const job = translationJobs.find((item) => item.status === "pending");
    if (!autoTranslate || !translationServiceUrl || !job || !navigator.onLine) return;
    setTranslationJobs((current) => current.map((item) => item.id === job.id ? { ...item, status: "processing" } : item));
    void fetch(`${translationServiceUrl.replace(/\/$/, "")}/v1/translations/suggest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceText: job.sourceText, sourceLanguage: "en", targetLanguage: "ta" }) })
      .then(async (response) => { if (!response.ok) throw new Error((await response.json()).error || "Translation unavailable"); return response.json() as Promise<{ suggestion: string }>; })
      .then(({ suggestion }) => { setTranslation(job.productId, "ta", suggestion); setTranslationJobs((current) => current.filter((item) => item.id !== job.id)); setNotice("Tamil translation received and saved locally"); })
      .catch((error: unknown) => setTranslationJobs((current) => current.map((item) => item.id === job.id ? { ...item, status: "failed", error: error instanceof Error ? error.message : "Translation unavailable" } : item)));
  }, [autoTranslate, translationServiceUrl, translationJobs]);

  const totals = useMemo(() => {
    const subtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
    const lineDiscount = cart.reduce((sum, line) => sum + line.discount, 0);
    const taxable = Math.max(0, subtotal - lineDiscount - billDiscount);
    const tax = cart.reduce((sum, line) => {
      const lineBase = Math.max(0, line.product.price * line.quantity - line.discount - billDiscount * ((line.product.price * line.quantity) / (subtotal || 1)));
      return sum + lineBase * line.product.gst / 100;
    }, 0);
    const raw = taxable + tax;
    const total = Math.round(raw * 100) / 100;
    return { subtotal, discount: lineDiscount + billDiscount, tax, total };
  }, [cart, billDiscount]);

  const addProduct = (product: Product) => {
    if (!product.active) return;
    if (product.stock <= 0) { setNotice(`${productName(product)} is out of stock`); return; }
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      return existing ? current.map((line) => line.product.id === product.id ? { ...line, quantity: Math.min(line.quantity + 1, product.stock) } : line) : [...current, { product, quantity: 1, discount: 0 }];
    });
    setQuery("");
  };

  const updateLine = (productId: string, change: Partial<CartLine>) => setCart((current) => current.map((line) => line.product.id === productId ? { ...line, ...change } : line));
  const clearBill = () => { setCart([]); setCustomer(""); setBillDiscount(0); setPayments({ cash: 0, upi: 0, card: 0, credit: 0 }); };
  const buildSale = (status: Sale["status"]): Sale => ({ id: id("sale"), invoice: `YAGA-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${String(sales.length + held.length + 1).padStart(4, "0")}`, createdAt: new Date().toISOString(), lines: cart, customer, payments, ...totals, status });

  const holdBill = () => {
    if (!cart.length) return;
    setHeld((current) => [...current, buildSale("held")]);
    clearBill(); setNotice("Bill held locally");
  };
  const resumeBill = (sale: Sale) => { setCart(sale.lines); setCustomer(sale.customer); setPayments(sale.payments); setBillDiscount(Math.max(0, sale.discount - sale.lines.reduce((sum, line) => sum + line.discount, 0))); setHeld((current) => current.filter((item) => item.id !== sale.id)); setScreen("pos"); };
  const completeSale = () => {
    if (!cart.length) return;
    const paid = Object.values(payments).reduce((sum, amount) => sum + Number(amount || 0), 0);
    if (Math.abs(paid - totals.total) > 0.01) { setNotice(`Payment must equal ${money(totals.total)}`); return; }
    if (cart.some((line) => line.quantity > line.product.stock)) { setNotice("Quantity exceeds available stock"); return; }
    const sale = buildSale("completed");
    setSales((current) => [sale, ...current]);
    setProducts((current) => current.map((product) => { const line = cart.find((item) => item.product.id === product.id); return line ? { ...product, stock: product.stock - line.quantity } : product; }));
    clearBill(); setNotice(`${sale.invoice} completed locally and queued for sync`);
  };
  const reverseSale = (sale: Sale, status: "voided" | "returned") => {
    if (role === "cashier") { setNotice("Manager approval is required for a return or void"); return; }
    if (sale.status !== "completed") return;
    if (!window.confirm(`${status === "voided" ? "Void" : "Return"} ${sale.invoice}? Stock will be restored locally.`)) return;
    setSales((current) => current.map((item) => item.id === sale.id ? { ...item, status } : item));
    setProducts((current) => current.map((product) => {
      const line = sale.lines.find((item) => item.product.id === product.id);
      return line ? { ...product, stock: product.stock + line.quantity } : product;
    }));
    setNotice(`${sale.invoice} ${status}; stock restored and sync queued`);
  };
  const importCsv = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rows = String(reader.result).split(/\r?\n/).slice(1).filter(Boolean);
      const [headers, ...dataRows] = String(reader.result).split(/\r?\n/).filter(Boolean);
      const fields = headers.split(",").map((header) => header.trim().toLowerCase());
      const imported = dataRows.map((row, index) => {
        const values = row.split(",").map((cell) => cell.trim());
        const value = (field: string) => values[fields.indexOf(field)] || "";
        const name = value("name"); const tamil = value("name_ta"); const hindi = value("name_hi");
        const translations: ProductTranslation[] = [{ languageCode: "en", name, status: "verified", source: "manual" }];
        if (tamil) translations.push({ languageCode: "ta", name: tamil, status: "draft", source: "manual" });
        if (hindi) translations.push({ languageCode: "hi", name: hindi, status: "draft", source: "manual" });
        return { id: id(`csv${index}`), primaryLanguage: "en" as Language, translations, sku: value("sku"), barcode: value("barcode"), price: Number(value("price")), gst: Number(value("gst")), stock: Number(value("stock")), unit: value("unit") || "piece", active: true } as Product;
      }).filter((product) => productName(product, "en") && product.sku && Number.isFinite(product.price));
      setProducts((current) => [...current, ...imported]); setNotice(`${imported.length} products imported`);
    }; reader.readAsText(file); event.target.value = "";
  };
  const addCatalogueProduct = () => setProducts((current) => [...current, { id: id("product"), primaryLanguage: "ta", translations: [{ languageCode: "ta", name: "புதிய பொருள்", status: "draft", source: "manual" }], sku: `SKU-${current.length + 1}`, barcode: "", price: 0, gst: 0, stock: 0, unit: "piece", active: true }]);
  const updateProduct = (productId: string, field: Exclude<keyof Product, "translations" | "primaryLanguage">, value: string | number | boolean) => setProducts((current) => current.map((product) => product.id === productId ? { ...product, [field]: value } : product));
  const updateNewProduct = (field: keyof ProductDraft, value: string) => setNewProduct((current) => ({ ...current, [field]: value }));
  const suggestTamil = () => {
    if (!newProduct.name.trim()) return;
    setNewProduct((current) => ({ ...current, tamilName: suggestTamilName(current.name) }));
    setNotice("Tamil suggestion added. Please review it before saving.");
  };
  const saveNewProduct = () => {
    if (!canManage) return;
    if (!newProduct.name.trim() || !newProduct.sku.trim() || !Number.isFinite(Number(newProduct.price))) { setNotice("Product name, SKU and price are required"); return; }
    const translations: ProductTranslation[] = [{ languageCode: newProduct.entryLanguage, name: newProduct.name.trim(), status: "verified", source: "manual" }];
    if (newProduct.entryLanguage === "en" && newProduct.tamilName.trim()) translations.push({ languageCode: "ta", name: newProduct.tamilName.trim(), status: "draft", source: "translated" });
    const productId = id("product");
    setProducts((current) => [...current, { id: productId, primaryLanguage: newProduct.entryLanguage, translations, sku: newProduct.sku.trim(), barcode: newProduct.barcode.trim(), price: Number(newProduct.price), gst: Number(newProduct.gst) || 0, stock: Number(newProduct.stock) || 0, unit: newProduct.unit.trim() || "piece", active: true }]);
    if (autoTranslate && newProduct.entryLanguage === "en" && !newProduct.tamilName.trim()) setTranslationJobs((current) => [...current, { id: id("translation"), productId, sourceText: newProduct.name.trim(), status: "pending" }]);
    setNewProduct(emptyProductDraft()); setNotice("Product saved locally");
  };

  const filtered = products.filter((product) => `${product.translations.map((translation) => translation.name).join(" ")} ${product.sku} ${product.barcode}`.toLowerCase().includes(query.toLowerCase()));
  const todaySales = sales.filter((sale) => sale.createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10) && sale.status === "completed");
  const todayTotal = todaySales.reduce((sum, sale) => sum + sale.total, 0);
  const canManage = role !== "cashier";

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand"><span>Y</span><div><strong>YAGA</strong><small>Universal Retail POS</small></div></div>
      {(["pos", "products", "reports", "settings"] as Screen[]).map((item) => <button key={item} className={screen === item ? "nav active" : "nav"} disabled={!canManage && (item === "settings")} onClick={() => setScreen(item)}>{t[item]}</button>)}
      <div className="sidebar-footer"><span className="status-dot" /> {t.sync}<button className="language" onClick={() => setLanguage(language === "en" ? "ta" : "en")}>{t.language}</button></div>
    </aside>
    <main><header><div><h1>{t[screen]}</h1><p>{notice}</p></div><label>{t.role}<select value={role} onChange={(event) => setRole(event.target.value as Role)}><option value="cashier">Cashier</option><option value="manager">Manager</option><option value="owner">Owner</option></select></label></header>
      {screen === "pos" && <section className="pos-grid"><div className="catalogue"><input autoFocus placeholder={t.search} value={query} onChange={(event) => setQuery(event.target.value)} /> <div className="product-grid">{filtered.map((product) => <button className="product-card" key={product.id} onClick={() => addProduct(product)}><strong>{productName(product)}</strong><small>{product.sku} · {product.stock} {product.unit}</small><b>{money(product.price)}</b><em>{product.gst}% GST</em></button>)}</div></div>
        <div className="bill"><h2>{t.cart}</h2><input placeholder={t.customer} value={customer} onChange={(event) => setCustomer(event.target.value)} />{cart.length === 0 ? <div className="empty">{t.noItems}</div> : <><div className="lines">{cart.map((line) => <div className="line" key={line.product.id}><div><strong>{productName(line.product)}</strong><small>{money(line.product.price)} · {line.product.gst}% GST</small></div><div className="line-controls"><button onClick={() => updateLine(line.product.id, { quantity: Math.max(1, line.quantity - 1) })}>−</button><span>{line.quantity}</span><button onClick={() => updateLine(line.product.id, { quantity: Math.min(line.product.stock, line.quantity + 1) })}>+</button></div><b>{money(line.product.price * line.quantity - line.discount)}</b><button className="remove" onClick={() => setCart((current) => current.filter((item) => item.product.id !== line.product.id))}>×</button></div>)}</div>
          <label className="discount-input">{t.discount}<input type="number" min="0" value={billDiscount} onChange={(event) => setBillDiscount(Number(event.target.value))} /></label>
          <div className="totals"><span>{t.subtotal}<b>{money(totals.subtotal)}</b></span><span>{t.discount}<b>−{money(totals.discount)}</b></span><span>{t.tax}<b>{money(totals.tax)}</b></span><strong>{t.total}<b>{money(totals.total)}</b></strong></div>
          <div className="payments"><h3>{t.payment}</h3>{(["cash", "upi", "card", "credit"] as PaymentMethod[]).map((method) => <label key={method}>{t[method]}<input type="number" min="0" value={payments[method] || ""} onChange={(event) => setPayments((current) => ({ ...current, [method]: Number(event.target.value) }))} /></label>)}</div>
          <div className="actions"><button onClick={holdBill} className="secondary">{t.hold}</button><button onClick={completeSale} className="primary">{t.complete}</button></div></>}</div></section>}
      {screen === "products" && <section className="panel"><div className="toolbar"><h2>{t.addProduct}</h2><label className="secondary file">{t.import}<input type="file" accept=".csv,text/csv" onChange={importCsv} /></label></div>{!canManage && <div className="permission-note"><span>Cashier role cannot change products.</span><button className="primary" onClick={() => setRole("owner")}>Use owner demo</button></div>}<div className="product-form"><label>Entry language<select disabled={!canManage} value={newProduct.entryLanguage} onChange={(event) => updateNewProduct("entryLanguage", event.target.value)}><option value="ta">தமிழ்</option><option value="en">English</option></select></label><label>{newProduct.entryLanguage === "ta" ? "பொருளின் பெயர்" : "Product name"}<input disabled={!canManage} value={newProduct.name} placeholder={newProduct.entryLanguage === "ta" ? "உதாரணம்: ஆவின் பால் 500 மி.லி." : "Example: Aavin Milk 500 ml"} onChange={(event) => updateNewProduct("name", event.target.value)} /></label>{newProduct.entryLanguage === "en" && <label>தமிழ் பெயர் <div className="translation-input"><input disabled={!canManage} value={newProduct.tamilName} placeholder="உரிமையாளர் சரிபார்த்து சேமிக்கவும்" onChange={(event) => updateNewProduct("tamilName", event.target.value)} /><button type="button" className="secondary" disabled={!canManage || !newProduct.name.trim()} onClick={suggestTamil}>Suggest Tamil</button></div></label>}<label>SKU<input disabled={!canManage} value={newProduct.sku} onChange={(event) => updateNewProduct("sku", event.target.value)} /></label><label>Barcode<input disabled={!canManage} value={newProduct.barcode} onChange={(event) => updateNewProduct("barcode", event.target.value)} /></label><label>{t.price}<input disabled={!canManage} type="number" min="0" value={newProduct.price} onChange={(event) => updateNewProduct("price", event.target.value)} /></label><label>{t.gst}<select disabled={!canManage} value={newProduct.gst} onChange={(event) => updateNewProduct("gst", event.target.value)}>{[0, 3, 5, 12, 18, 28].map((rate) => <option key={rate} value={rate}>{rate}%</option>)}</select></label><label>Opening stock<input disabled={!canManage} type="number" min="0" value={newProduct.stock} onChange={(event) => updateNewProduct("stock", event.target.value)} /></label><label>Unit<input disabled={!canManage} value={newProduct.unit} onChange={(event) => updateNewProduct("unit", event.target.value)} /></label><div className="form-actions"><button className="primary" disabled={!canManage} onClick={saveNewProduct}>{t.save}</button></div></div><p className="hint">Tamil is the default. English names may receive a local draft suggestion; verify it before saving. CSV headers: name, name_ta, sku, barcode, price, gst, stock, unit</p><h2 className="catalogue-title">Product catalogue</h2><div className="table-wrap"><table><thead><tr><th>தமிழ் பெயர்</th><th>English name</th><th>SKU</th><th>{t.price}</th><th>{t.gst}</th><th>{t.stock}</th><th>Unit</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><input disabled={!canManage} value={product.translations.find((translation) => translation.languageCode === "ta")?.name || ""} placeholder="Tamil name" onChange={(event) => setTranslation(product.id, "ta", event.target.value)} /></td><td><input disabled={!canManage} value={product.translations.find((translation) => translation.languageCode === "en")?.name || ""} placeholder="Optional English name" onChange={(event) => setTranslation(product.id, "en", event.target.value)} /></td>{(["sku", "price", "gst", "stock", "unit"] as Exclude<keyof Product, "translations" | "primaryLanguage">[]).map((field) => <td key={field}><input disabled={!canManage} value={String(product[field])} onChange={(event) => updateProduct(product.id, field, ["price", "gst", "stock"].includes(field) ? Number(event.target.value) : event.target.value)} /></td>)}</tr>)}</tbody></table></div></section>}
      {screen === "reports" && <section className="reports"><div className="metric"><small>{t.today}</small><strong>{money(todayTotal)}</strong></div><div className="metric"><small>{t.bills}</small><strong>{todaySales.length}</strong></div><div className="metric"><small>{t.held}</small><strong>{held.length}</strong></div><div className="panel"><h2>{t.sales}</h2>{sales.length === 0 ? <p>No completed sales yet.</p> : <table><thead><tr><th>Invoice</th><th>Customer</th><th>Time</th><th>Total</th><th>Status</th><th /></tr></thead><tbody>{sales.map((sale) => <tr key={sale.id}><td>{sale.invoice}</td><td>{sale.customer || "Walk-in"}</td><td>{new Date(sale.createdAt).toLocaleTimeString()}</td><td>{money(sale.total)}</td><td>{sale.status}</td><td><button onClick={() => { window.print(); }}>{t.print}</button>{sale.status === "completed" && <><button onClick={() => reverseSale(sale, "returned")}>{t.returnSale}</button><button onClick={() => reverseSale(sale, "voided")}>{t.void}</button></>}</td></tr>)}</tbody></table>}</div><div className="panel"><h2>{t.held}</h2>{held.map((sale) => <button className="held-bill" key={sale.id} onClick={() => resumeBill(sale)}>{sale.invoice} · {money(sale.total)}</button>)}</div></section>}
      {screen === "settings" && <section className="panel"><h2>Store configuration</h2><p>Phase 2 keeps branding and store settings on-device. Cloud provisioning, tenant activation and device licensing are Phase 3 work.</p><label className="settings-row">Store name <input defaultValue="YAGA Demo Store" /></label><label className="settings-row">GSTIN <input placeholder="Enter GSTIN" /></label><label className="settings-row">Receipt footer <input defaultValue="Thank you. Visit again!" /></label><hr /><h2>Translation automation</h2><label className="settings-row">Auto-translate English products to Tamil <input type="checkbox" checked={autoTranslate} onChange={(event) => setAutoTranslate(event.target.checked)} /></label><label className="settings-row">Translation service URL <input value={translationServiceUrl} placeholder="Configured after Cloud Run deployment" onChange={(event) => setTranslationServiceUrl(event.target.value)} /></label><p className="hint">{translationJobs.filter((job) => job.status === "pending" || job.status === "processing").length} translations waiting for sync. Billing never waits for translation.</p></section>}
    </main>
  </div>;
}

