# Duit Mana?

**Duit Mana?** ("Where's my money?") is a personal expense tracking + social finance web application built for Malaysian university students during the ILMUcode: Jom Bina one-week build challenge.

Track your daily expenses and income, manage multiple financial accounts (Cash, Touch 'n Go eWallet, bank accounts, etc.), scan receipts with OCR, split group bills with friends — and share your spending journey with a community.

## Features

- **User Authentication** – Register and log in securely with Supabase Auth.
- **Personal Expense Tracking** – Record expenses, income and transfers across multiple accounts with running balances.
- **AI Receipt Scanning** – Upload a receipt and let OCR extract the details (planned).
- **Location-Based History** – See where your money goes, literally (planned).
- **Social Community** – Add friends, share spending posts, like and comment (planned).
- **Group Expenses** – Split bills fairly and track who owes whom (planned).
- **Analytics & Dashboard** – Charts and summaries of your financial health (planned).

## Tech Stack

| Technology      | Purpose                    |
| --------------- | -------------------------- |
| React + Vite    | Frontend application       |
| JavaScript      | Programming language       |
| Tailwind CSS v4 | UI styling                 |
| Supabase        | Auth, PostgreSQL, Storage  |
| React Router    | Page navigation            |
| Lucide React    | Icons                      |
| Recharts        | Charts (planned)           |
| Vercel          | Deployment                 |

## Project Root

```text
duit-mana/
├── public/                  # Static assets served as-is
├── src/
│   ├── assets/images/       # Images used by the app
│   ├── components/
│   │   ├── common/          # Reusable UI (Navbar, Sidebar, Button, Modal)
│   │   └── layout/          # Layout wrappers (MainLayout)
│   ├── contexts/
│   │   └── AuthContext.jsx  # Global login state + auth functions
│   ├── hooks/
│   │   └── useAuth.js       # Shortcut hook to access auth state
│   ├── lib/
│   │   └── supabaseClient.js# Supabase connection (publishable key only)
│   ├── pages/
│   │   ├── auth/            # Login.jsx, Register.jsx
│   │   ├── dashboard/       # Main dashboard
│   │   ├── expenses/        # Personal expense pages
│   │   ├── community/       # Social feed & friends
│   │   ├── analytics/       # Analytics pages
│   │   └── groups/          # Group expense pages (to be added)
│   ├── services/            # Database calls per module (planned)
│   ├── utils/               # Helpers (formatCurrency, etc.)
│   ├── App.jsx              # Routes + route protection
│   ├── main.jsx             # App entry point
│   └── index.css            # Tailwind CSS entry
├── supabase/
│   └── migrations/          # SQL scripts to build the database
├── .env.local               # Supabase URL + publishable key (never commit)
├── .env.example             # Template showing required env variables
├── vercel.json              # SPA routing rewrites for Vercel
└── vite.config.js           # Vite configuration
```

## Getting Started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and publishable key.

3. Run the database migrations in `supabase/migrations/` using the Supabase SQL Editor.

4. Start the dev server:

   ```bash
   npm run dev
   ```

## Development Progress

| Stage                                   | Status      |
| --------------------------------------- | ----------- |
| Project setup (Vite + Tailwind + Supabase) | ✅ Done   |
| User authentication (Login / Register)  | ✅ Done      |
| Profiles table + auto-created profiles  | ✅ Done      |
| Accounts, categories & transactions     | ⬜ Next      |
| Dashboard & analytics                   | ⬜ Not started |
| Friends & social feed                   | ⬜ Not started |
| Group expenses & repayments             | ⬜ Not started |
| Receipt OCR scanning                    | ⬜ Not started |
| Deployment on Vercel                    | ⬜ Not started |
