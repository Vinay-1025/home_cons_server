# BuildLedger Server (House Construction Management API)

Production-ready Node.js + TypeScript + Express + MongoDB REST API (`/api/v1`) powering the BuildLedger House Construction Management mobile application, with Cloudinary private authenticated media/document storage.

## Features

- **JWT Authentication & Session Management**: Register, login, refresh token rotation with reuse detection, logout, forgot/reset password.
- **User-Defined Construction Structure**: Unlimited custom sections, nested sub-sections, drag/order persistence, archiving, completion summaries, and audited reopening.
- **Daily Site Diary & Work Stoppages**: Unlimited daily logs per date/section, Before/During/After photos, stoppage tracking with unavoidable expenses.
- **Financial Ledger Integrity**: Strict separation between incurred expenses/liabilities and cash-flow payments so partial or full payments against purchases never duplicate expenses.
- **Labour & Material Management**: Worker directory, auto-calculated attendance wages with audited overrides, multi-item purchases, supplier balances, price comparison, and optional inventory tracking.
- **Cloudinary Private Storage**: Authenticated/private uploads and time-limited signed delivery URLs (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`).
- **Insights & Reporting**: Grid, chronological timeline, calendar day breakdown, real-data analytics, global search, and CSV/Excel/PDF exports.
- **Offline Sync Endpoint**: Idempotent `/sync/batch` processor using `clientGeneratedId`.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env with MONGODB_URI, JWT secrets, and Cloudinary credentials
npm run dev
```

### Local MongoDB via Docker

From the workspace parent folder:

```bash
docker compose up -d
```

### Development Seed Data

```bash
npm run seed
```

### Verification

```bash
npm run typecheck
npm test
npm run build
```

## Separate Repository

This `server/` directory maintains its own independent Git repository (`server/.git`).
