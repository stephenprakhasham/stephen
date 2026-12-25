# Meta Ads Root-Cause Postmortem & Prevention Runbook

**Recorded:** December 25, 2026  
**Ad Account:** Yaga Traders (`act=525425560308210`)  
**Campaign Audited:** `YagaDigiNexus AI Automation - Clean` (`120254808860130579`)

---

## 1. Root-Cause Findings (Why Enquiries & Sales Were Low)

1. **53.9% Budget Waste on Low-Intent Placements (`Advantage+ Placements` ON)**
   - **Audience Network (in-app games/banners):** ₹123.46 (38.3% of ₹322.33 total spend) at **₹973.25 CPM** → only 2 chats (**₹61.73/chat**).
   - **WhatsApp Status:** ₹50.20 (15.6%) → 1 chat (**₹50.20/chat**).
   - **Winning Placements:** Facebook Feed delivered 3 chats at **₹17.19/chat** (3.6× cheaper than Audience Network), and Instagram Reels delivered 1 chat at **₹13.80**.

2. **Overly Broad Audience (`Advantage+ Audience` ON — 72.4M to 85.2M)**
   - Detailed targeting (`Small business owners`) was only a soft suggestion, so Meta served ads to general consumers across Tamil Nadu.
   - **Gender split:** ₹86.65 (26.9%) spent on Female users with **0 results**, while **9/9 chats (100%)** came from **Male (ages 18–54, strongest 25–44)** at ₹26.14/chat.

3. **Weak Ad Copy & Creative Compatibility Warnings**
   - Primary text was **100% English corporate copy** with **no Tamil hook, no price, and no concrete offer**.
   - Mixing a **1:03 video inside a 9-card Carousel** triggered **4 Meta placement warnings** (unsupported on Facebook Stories, Facebook Reel in-stream, WhatsApp Status, and Threads).
   - Daily spend collapsed from ₹239.92 (Day 1) → ₹36.82 → ₹36.30 → ₹9.29.

4. **Post-Click WhatsApp Funnel Leak (`0` Demo Bookings)**
   - All 9 WhatsApp conversations resulted in **0 scheduled demos** (`demo_bookings: 0`), indicating the initial WhatsApp reply did not immediately deliver a clear Tamil+English offer, sample Reel, starting price, and 1-tap demo booking link.

5. **Account Spending Limit Nearly Exhausted**
   - Account Spending Limit had **₹15,556.70 / ₹15,707.12** used (**only ₹150.42 remaining**), risking sudden ad stoppage.

---

## 2. Solution & Pre-Launch Mandatory Checklist (Avoid Future Issues)

Before launching or enabling **any** Meta Ad campaign in `act=525425560308210`, verify every item below:

- [ ] **Manual Placements Only:** Turn **OFF** `Advantage+ Placements`. Select **only**:
  - `Facebook Feed`
  - `Instagram Feed`
  - `Instagram Reels` (and `Facebook Reels` only for single-video ads)
  - **Explicitly exclude** `Audience Network` and `WhatsApp Status`.
- [ ] **Strict Audience Controls (No Uncapped Advantage+ Expansion for B2B):**
  - Location: `Tamil Nadu` (or target city radius)
  - For B2B / YagaDigiNexus: Men, Age **23–48**, Interests/Behaviors: `Small business owners`, `Facebook Page admins`, `Retailers / Wholesale`
- [ ] **Clean Format (Zero Placement Warnings):**
  - Use a **single 9:16 vertical Reel Video (15–30s)** OR a **static-only Carousel** — never put a 60s video inside a Carousel.
- [ ] **Tamil + English Hook + Clear Price/Offer:**
  - First 2 lines must have a strong **Tamil + English** hook with a concrete offer/price (e.g., `₹499/mo`, `MOQ 5 Pcs`, `Free 10-Min Demo`).
- [ ] **WhatsApp Welcome & Demo Funnel Verified:**
  - Test clicking the ad's `Send WhatsApp message` flow to confirm it replies instantly with: (1) sample Reel/catalog, (2) clear pricing, (3) direct booking link (`https://yagagroup.vercel.app/digital-marketing`).
- [ ] **Billing Headroom Checked:**
  - Confirm Account Spending Limit has at least **7× daily budget** remaining before launch.

---

## 3. 48-Hour Post-Launch Audit Rule
After **₹200–₹300 spend** (or 48 hours), always check **Breakdowns → Placement / Age / Gender**:
1. Pause any placement with **Cost per Result > ₹40** or **0 results after ₹60 spend**.
2. Reallocate budget strictly to the top 1–2 winning placements and age/gender segments.
