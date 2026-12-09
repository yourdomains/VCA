# Deploy Virat Children Academy to Google Cloud Run (Live Google Server) + Custom Domain

This guide deploys both the **Public School Website** (`/`) and **Admin Dashboard & Bulk WhatsApp System** (`/admin`) to **Google Cloud Run** (`asia-south1` Mumbai region recommended for Rajasthan, India) and maps your custom domain (e.g., `viratchildrenacademy.in`).

---

## Step 1: Production Database Setup (Important for Cloud Run)

Cloud Run containers are stateless—local SQLite inside a container resets on new deployments or idle restarts. For a live school server, use **Supabase (PostgreSQL)** or **Google Cloud SQL (MySQL)**:

- **Option A — Supabase (Free / Managed PostgreSQL):**
  1. Create a project at [supabase.com](https://supabase.com).
  2. Open **SQL Editor** and run [`sql/supabase_schema.sql`](./sql/supabase_schema.sql).
  3. Copy your `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
  4. Set `DB_CLIENT=supabase` in Cloud Run environment variables.
- **Option B — Google Cloud SQL (MySQL):**
  1. Create a MySQL 8 instance in Google Cloud SQL and import [`sql/mysql_schema.sql`](./sql/mysql_schema.sql).
  2. Set `DB_CLIENT=mysql` and `MYSQL_*` environment variables.

---

## Step 2: Install & Authenticate Google Cloud CLI (`gcloud`)

1. Install Google Cloud SDK on Windows:
   ```powershell
   winget install --id Google.CloudSDK -e
   ```
   *(Re-open PowerShell after installing so `gcloud` is in PATH.)*
2. Sign in and select/create your Google Cloud project:
   ```powershell
   gcloud auth login
   gcloud projects create virat-children-academy --name="Virat Children Academy"
   gcloud config set project virat-children-academy
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
   ```
   *(Ensure billing is enabled on your Google Cloud project—Cloud Run includes a generous free tier.)*

---

## Step 3: Deploy Directly from Source to Google Cloud Run

Run this from `c:\Users\LENOVO\Downloads\virat-children-academy`:

```powershell
gcloud run deploy virat-children-academy `
  --source . `
  --region asia-south1 `
  --platform managed `
  --allow-unauthenticated `
  --set-env-vars "NODE_ENV=production,DB_CLIENT=supabase,SUPABASE_URL=YOUR_SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY,ADMIN_USERNAME=admin,ADMIN_PASSWORD=YOUR_STRONG_PASSWORD,SESSION_SECRET=YOUR_LONG_RANDOM_64_CHAR_SECRET,WA_GRAPH_VERSION=v21.0,WA_WEBHOOK_VERIFY_TOKEN=vca_webhook_verify_2026"
```

When complete, `gcloud` outputs a live HTTPS Google server URL such as:
`https://virat-children-academy-xxxxxxxxxx-el.a.run.app`

---

## Step 4: Connect Your Custom / Local Domain (e.g., `viratchildrenacademy.in`)

1. Open **Google Cloud Console -> Cloud Run -> `virat-children-academy` -> Integrations / Manage Custom Domains**.
2. Click **Add Mapping**, select **Cloud Run Domain Mappings** (or Cloud Load Balancing), and enter your domain (e.g., `viratchildrenacademy.in` and `www.viratchildrenacademy.in`).
3. Add the DNS records shown by Google Cloud (`A`, `AAAA`, or `CNAME` to `ghs.googlehosted.com`) in your domain registrar's DNS panel (GoDaddy, BigRock, Hostinger, Cloudflare, etc.).
4. Google Cloud automatically issues and renews a **free SSL certificate (HTTPS)**.
5. Update `PUBLIC_BASE_URL=https://viratchildrenacademy.in` in Cloud Run environment variables, and set your Meta WhatsApp Webhook Callback URL to:
   `https://viratchildrenacademy.in/api/whatsapp/webhook`
