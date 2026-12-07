# Duit Mana?

> 🛠️ **Built with ILMUcode** — an AI-powered coding agent — during the **ILMUcode: Jom Bina** one-week build challenge.

**Duit Mana?** ("Where's my money?") is a personal expense tracking + social finance web application built for Malaysian university students during the ILMUcode: Jom Bina one-week build challenge.

## 🌐 Try it now

The app is live at **[https://duit-mana.vercel.app/](https://duit-mana.vercel.app/)**

## The Problem

Malaysian students and young adults face three recurring pain points with money:

1. **Recording transactions is a chore.** Our friends always have a problem recording their transactions — it's tedious to open an app, key in the amount, pick a category, every single time. So most simply give up, and their money disappears into a black hole ("duit mana?").

2. **Existing expense apps are paywalled.** The expense-tracking apps on the market today come with limited features on the free tier — the genuinely useful stuff (advanced analytics, auto-categorisation, receipt scanning) is locked behind VIP/premium subscriptions that students can't justify paying for.

3. **No place to talk about merchants.** There's no dedicated platform to share comments and experiences about different merchants — which mamak is worth it, which online shop delivers fast, where you got overcharged. That knowledge lives scattered in group chats.

## Our Solution

Duit Mana? solves this by combining friction-free expense tracking, AI-powered automation, and a social finance community — all free:

- **Fast, flexible transaction entry** — manual entry with a live tax calculator (% or RM), line items, multi-account support, and quick category picking.
- **AI receipt scanning** — snap a receipt and Gemini Vision (via a server-side Edge Function) extracts the merchant, total, date and line items automatically. If the AI path is unavailable, a local Tesseract.js OCR pipeline takes over seamlessly, so scanning always works.
- **Auto-capture from notifications** — a separate companion Android listener watches Touch 'n Go payment notifications and pushes drafts via the `insert_notification_capture` RPC; users confirm them into real transactions in one tap on the web review queue.
- **Full analytics for free** — income vs expense, category breakdowns, monthly trends and budget tracking, with no VIP tier.
- **Merchant-based community** — add friends, post about spending, and leave comments on merchants so the knowledge is shared.

## Features

- **User Authentication** – Register and log in securely with Supabase Auth.
- **Personal Expense Tracking** – Record expenses, income and transfers across multiple accounts with running balances.
- **Tax Calculator** – Optional per-transaction tax field (percentage or fixed RM) that computes and stores the final amount paid.
- **AI Receipt Scanning** – Upload or snap a receipt; AI Vision extracts structured details with an automatic on-device OCR fallback. HEIC/HEIF (iPhone photos) supported.
- **Auto-Captured Transactions** – Separate companion notification-listener pipeline feeds pending captures into a one-tap review page on the web.
- **Merchant-Based History** – See where your money goes, with merchant-based spending history and autofill suggestions.
- **Social Community** – Add friends, share spending posts, like and comment.
- **Analytics & Dashboard** – Charts, summaries, budget line and discreet mode for your financial health.

## Tech Stack

| Technology             | Purpose                                    |
| ---------------------- | ------------------------------------------ |
| React + Vite           | Frontend application                       |
| JavaScript             | Programming language                       |
| Tailwind CSS v4        | UI styling                                 |
| Supabase               | Auth, PostgreSQL, Storage, Edge Functions  |
| Gemini Flash API       | AI Vision receipt extraction               |
| Tesseract.js           | Local OCR fallback (runs in the browser)   |
| React Router           | Page navigation                            |
| Lucide React           | Icons                                      |
| Recharts               | Analytics charts                           |
| Vercel                 | Deployment                                 |

## Project Root

```text
duit-mana/
├── public/                     # Static assets served as-is
├── src/
│   ├── assets/images/          # Images used by the app
│   ├── components/
│   │   ├── common/             # Reusable UI (Modal, Button, AddTransactionModal…)
│   │   └── layout/             # Layout wrappers (MainLayout, Sidebar)
│   ├── contexts/
│   │   └── AuthContext.jsx     # Global login state + auth functions
│   ├── hooks/
│   │   └── useAuth.js          # Shortcut hook to access auth state
│   ├── lib/
│   │   └── supabaseClient.js   # Supabase connection (publishable key only)
│   ├── pages/
│   │   ├── auth/               # Login.jsx, Register.jsx
│   │   ├── dashboard/          # Main dashboard
│   │   ├── expenses/           # Expense tracking + receipt scanning
│   │   ├── captures/           # Auto-captured transaction review queue
│   │   ├── community/          # Social feed & friends
│   │   ├── analytics/          # Charts and summaries
│   │   └── profile/            # Profile & preferences
│   ├── services/               # Database calls per module
│   ├── test/                   # Vitest unit + component tests
│   ├── utils/                  # Helpers (formatCurrency, compressImage…)
│   ├── App.jsx                 # Routes + route protection
│   ├── main.jsx                # App entry point
│   └── index.css               # Tailwind CSS entry
├── supabase/
│   ├── functions/scan-receipt/ # Edge Function: AI Vision receipt extraction
│   └── migrations/             # SQL scripts to build the database
├── .env.local                  # Created locally from .env.example (gitignored)
├── .env.example                # Template showing required env variables
├── vercel.json                 # SPA routing rewrites for Vercel
└── vite.config.js              # Vite configuration
```

## Getting Started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and publishable key.

3. Run the database migrations in `supabase/migrations/` in numerical order (`001`–`006`, with `099_grants.sql` last) using the Supabase SQL Editor or `supabase db push`. Optionally, register `amy@gmail.com`, `ben@gmail.com`, and `cika@gmail.com` in the app and run `supabase/seed_sample_data.sql` for sample data.

4. (Optional, for AI receipt scanning) Deploy the Edge Function and set your Gemini key — the app falls back to on-device OCR without it:

   ```bash
   supabase secrets set GEMINI_API_KEY=your_key_here
   supabase functions deploy scan-receipt
   ```

5. Start the dev server:

   ```bash
   npm run dev
   ```

## Security Notes

- Only the Supabase **publishable** key ever reaches the browser; the Gemini API key lives server-side as a Supabase secret.
- All database access is governed by Row Level Security: financial records (`accounts`, `transactions`, `notification_captures`, and private receipt photos in `expense-photos`) are strictly owner-only, while social `posts`, likes, comments, and `post_photos` are scoped to friends and honor `hide_amount`.
- The `scan-receipt` Edge Function verifies the caller's auth session before spending any AI quota.

## AI Tools Used

This project was built with AI assistance at every stage:

- **[ILMUcode](https://ilmucode.com)** — our **primary tool for building the code**. The entire application — frontend, Supabase schema, Edge Function, tests and deployment config — was coded with ILMUcode during the one-week build challenge.
- **ChatGPT** — used **before the build started for planning purposes** (structuring features, scoping the problem statement and sketching the architecture), while we were still waiting to receive our ILMUcode credits. No production code was written with it.
- **Figma** — used to **explore UI design inspiration** for the app's look and feel. The designs informed the direction, but every line of UI code was still written by ILMUcode.

---

Built with 💸 **using ILMUcode** during the **ILMUcode: Jom Bina** challenge — because at the end of the month, every student asks the same question: *duit mana?*
