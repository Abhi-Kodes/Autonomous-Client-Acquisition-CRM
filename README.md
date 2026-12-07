# Autonomous AI Client Acquisition & Lead Generation System

Built for an **Independent Website Developer** (no invented company or agency brand).

## Features Implemented
- **Multi-Source Business Discovery**: Google Places API (New) + OpenStreetMap Overpass API fallback across 20+ local business categories.
- **Website Availability & Quality Verifier**: Never assumes a missing Google Business Profile link means no website exists. Checks HTTP/SSL/viewport mobile-readiness/parked-domain markers, detects social-only links (`instagram.com`, `facebook.com`, `linktr.ee`, directories), and supports Google Custom Search verification (`GOOGLE_CSE_API_KEY`).
- **Ethical Public Research**: Respects `robots.txt`, extracts only publicly listed contact details and explicit owner labels, tracks `source_urls` and `researched_at`, and synthesizes tailored website needs via Gemini AI (`@google/genai`, `gemini-4-hydrogen`).
- **0–100 Weighted Lead Scoring**: Evaluates No Official Website (30), Active Presence (15), Portfolio Need (15), Public Contact Info (10), Growth Signals (10), Commercial Potential (10), and Customer Acquisition (10).
- **Personalized AI Outreach & Safe Sending**: Unique AI-crafted emails per lead, **Human Approval Mode** by default for initial batches, switchable to **Autonomous Mode** within daily sending limits, duplicate & suppression enforcement, one-click `/unsubscribe`, and Gmail API OAuth2 / SMTP delivery.
- **Reply Monitoring & Hot Lead Alerts**: Polls Gmail / IMAP, classifies replies into 8 intents, flags HOT leads with AI summary + requested features + human-reviewable suggested reply, and alerts via Dashboard, Email, and Telegram.
- **Daily Autonomous Schedule**: Morning Discovery, Afternoon Outreach, and Evening Reply Check & Daily Report via `npm run worker` (`node-cron`) or `/api/cron/[phase]` HTTP endpoints protected by `CRON_SECRET`.
- **Executive CRM Dashboard**: 9 CRM sections, multi-criteria filtering, Lead Detail drawer, CSV & Excel (`.xlsx`) exports, JSON DB backups, and Integration Readiness status.

## Quick Start (Local)
1. Copy `.env.example` to `.env` and fill in your credentials.
   - Leave `DATABASE_URL` blank to use built-in local SQLite (`./data/acquisition.db`).
   - Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (or create the owner account on first visit).
2. Install dependencies and start:
   ```bash
   npm install
   npm run dev
   ```
3. Run the background autonomous scheduler worker in a second terminal:
   ```bash
   npm run worker
   ```

## Cloud Hosting (Runs 24/7 When Your Computer Is Off)
- Set `DATABASE_URL` to a managed PostgreSQL / Supabase connection string.
- Deploy the Next.js server (`npm run build && npm run start`) plus either:
  - Always-on worker process (`npm run worker`) on Railway / Render / Fly.io, OR
  - Serverless cron triggers (Cloud Scheduler / Vercel Cron / GitHub Actions) calling:
    - `POST /api/cron/morning`
    - `POST /api/cron/afternoon`
    - `POST /api/cron/evening`
    with header `Authorization: Bearer <CRON_SECRET>`.
