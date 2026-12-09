# VIRAT CHILDREN ACADEMY — School Website & Bulk WhatsApp Management System

**Location:** Mandawara, Kuchaman City, Rajasthan – 341533, India  
**Phone / WhatsApp:** +91 99830 72100  

This project combines:
1. **Public School Website** (`/`) built with HTML5, CSS3, JavaScript, and Bootstrap 5 (Royal Blue, Sky Blue, and White theme) with SEO meta tags, Open Graph tags, `EducationalOrganization` JSON-LD schema, Google Maps, clickable Call Now (`tel:+919983072100`), floating WhatsApp button, photo gallery, and a database-backed Admission Enquiry Form.
2. **School Management & Bulk WhatsApp Notification System** (`/admin`) powered by Node.js + Express, supporting SQLite (zero-config default), MySQL, or Supabase, and real integration with the **Official WhatsApp Business Platform (Cloud API)**.

---

## Quick Start (Node.js 18+)

```bash
cd virat-children-academy
cp .env.example .env
npm install
npm start
```

- **Public Website:** `http://localhost:3000/`
- **Admin Dashboard:** `http://localhost:3000/admin`
- Default initial admin login comes from `.env` (`ADMIN_USERNAME` / `ADMIN_PASSWORD`). **Change `SESSION_SECRET` and `ADMIN_PASSWORD` immediately before production use.**

---

## Database Options

Set `DB_CLIENT` in `.env`:

1. **SQLite (Default — Zero Config):** `DB_CLIENT=sqlite` (stores data in `./data/vca_school.sqlite` automatically using `sql/sqlite_schema.sql`).
2. **MySQL:** Set `DB_CLIENT=mysql` and `MYSQL_*` credentials in `.env`, then run `sql/mysql_schema.sql` against your MySQL server.
3. **Supabase (PostgreSQL):** Set `DB_CLIENT=supabase` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then run `sql/supabase_schema.sql` in the Supabase SQL Editor.

---

## Official WhatsApp Cloud API Setup

1. Open Meta for Developers (`developers.facebook.com`) and create a **Business** app with **WhatsApp** product enabled.
2. Obtain:
   - **WhatsApp Business Phone Number ID**
   - **WhatsApp Business Account ID (WABA ID)**
   - **Permanent System User Access Token** (from Meta Business Settings -> System Users)
3. Configure them either in `.env` (`WA_PHONE_NUMBER_ID`, `WA_BUSINESS_ACCOUNT_ID`, `WA_ACCESS_TOKEN`) or inside **Admin Dashboard -> WhatsApp API Config** (tokens are AES-256-GCM encrypted on the server and never exposed to frontend JS).
4. **Webhook Setup (for real `sent`, `delivered`, `read`, `failed` & `STOP` opt-out tracking):**
   - Callback URL: `https://your-domain.com/api/whatsapp/webhook`
   - Verify Token: matches `WA_WEBHOOK_VERIFY_TOKEN`
   - Subscribe to `messages` field.
5. **Approved Templates:** Business-initiated bulk notifications outside the 24-hour customer service window require approved Meta WhatsApp templates (create templates matching names like `vca_school_holiday`, `vca_exam_schedule`, etc., and map them in **Notice Templates**).
6. **Manual Fallback:** If Cloud API credentials are not yet configured, the dashboard never fakes delivery—admins can generate manual `wa.me` links with an explicit notice that manual sharing is one parent at a time and not automated bulk sending.

---

## Editing Website Content

- Update `public/js/site-config.js` to customize school intro, Vision/Mission, academic wings, facilities, teacher details (currently marked as editable placeholders), and gallery captions.
