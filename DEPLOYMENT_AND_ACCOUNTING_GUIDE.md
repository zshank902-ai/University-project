# Kiln & Loom — Deployment, Burst Resilience & Accountant Billing Guide

This platform replaces serverless cold starts and email-based stock tracking with a pooled persistent Node.js backend, atomic 10-minute checkout inventory holds, a 14-artisan portal, drop-level P&L accounting, and idempotent legacy data migration.

---

## 1. Predictable Monthly Infrastructure & Accountant Bill Breakdown

To avoid unpredictable serverless overages and cold-start crashes during the Saturday 19:00 drop window, run on **fixed-tier managed hosting**:

| Component | Recommended Fixed Tier | Why It Prevents Drop Crashes | Monthly Bill Line Item |
| :--- | :--- | :--- | :--- |
| **Frontend & SVG/WebP Assets** | Cloudflare Pages / Static CDN | Zero-cost edge caching for storefront & product galleries | Fixed (`$0`–`$20`/mo) |
| **Backend API (`backend/index.js`)** | Persistent Node.js Container (Render Standard / Railway / Fly.io `1–2 GB RAM`) | Keeps Express + BurstCache + 30s Expiry Sweeper warm with zero cold starts | Fixed (`$15`–`$25`/mo) |
| **Database** | MongoDB Atlas Dedicated / M10 Replica Set | Enables multi-document transactions & `maxPoolSize=50` connection pooling | Fixed (`~$57`/mo) or Shared Starter for low volume |
| **Payment Gateway** | Razorpay Domestic | Variable **2.0% + 18% GST = 2.36%** per captured order (auto-recorded on `Order.gatewayFee`) | Variable per order |

### Monthly Accountant Reconciliation Workflow
1. Log into **Owner Console → Drop P&L & Accountant** (`/admin/accounting`).
2. Enter fixed/variable drop costs (`packaging`, `shippingSubsidy`, `marketing`, `hostingAllocation`, `otherAmount`) per Saturday drop.
3. Click **Export Accountant Excel** (`/api/admin/accounting/export.xlsx?year=YYYY&month=MM`) to download a 4-sheet Excel workbook containing:
   - `Executive Summary` (Gross Sales, Refunds, Net Collected, Gateway Fees, Artisan Payouts, Hosting Allocation, Net Profit, Net Margin %)
   - `Drop P&L` (Drop-by-Drop Revenue, Costs & Net Profit)
   - `Artisan Payouts` (14-Artisan Monthly Payout Ledger)
   - `Order Ledger` (Order-Level Audit Rows with Gateway Fees & Refunds)

---

## 2. Environment Variables (`backend/.env`)

- `PORT=4000`
- `DB_URL=<MongoDB connection string>`
- `JWT_SECRET=<strong random secret>`
- `SHOP_TIMEZONE=Asia/Seoul`
- `CORS_ORIGINS=http://localhost:5173`
- `RAZORPAY_KEY_ID=<key>` & `RAZORPAY_KEY_SECRET=<secret>` & `RAZORPAY_WEBHOOK_SECRET=<webhook secret>` *(set `PAYMENT_PROVIDER=mock` in local testing)*
- `SHIPPING_FEE_KRW=4000`, `FREE_SHIPPING_THRESHOLD_KRW=100000`, `GATEWAY_FEE_BPS=236`
- `SWEEPER_INTERVAL_MS=30000`

---

## 3. Commands

### Run Locally
```bash
# Backend
cd backend
npm run seed         # Seeds 14 artisans, drops #41/#42/#43, products, and user accounts
npm run dev

# Frontend
cd frontend
npm run dev
```

### Legacy Data Import (Dry-Run First)
```bash
cd backend
node scripts/import/importProducts.js --file scripts/import/fixtures/products.csv --dry-run
node scripts/import/importCustomers.js --file scripts/import/fixtures/customers.csv --dry-run
node scripts/import/importOrders.js --file scripts/import/fixtures/orders.json --dry-run
```
Remove `--dry-run` (and add `--allow-remote` only when targeting a remote DB intentionally) to commit idempotently.

### Verification & Burst Load Testing
```bash
# Full backend unit, concurrency (50 parallel checkouts), accounting & import suite
cd backend
npm test

# Burst load test (400 concurrent drop reads + 100 concurrent checkout holds)
npm run loadtest

# Real MongoDB replica-set / standalone concurrency check
TEST_MONGO_URI=mongodb://127.0.0.1:27017/kiln_loom_test node scripts/verifyRealMongo.js

# Frontend production build
cd frontend
npm run build
```
