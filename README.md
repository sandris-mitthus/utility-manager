# Utility Manager

Next.js app for utility readings — public client lookup, admin panel, Supabase Postgres. Based on patterns from [estimate-builder](https://github.com/sandris-mitthus/estimate-builder).

**Current version:** `1.0.64` (see [Changelog](#changelog))

---

## Features

### Authentication

- **Sākums** (`/`) — publisks, bez pieslēgšanās
- **Administrācija** (`/admin`) — e-pasts + parole; tikai lietotāji tabulā `admin_users`
- Supabase Auth (e-pasts/parole) + `admin_users` whitelist (`app/lib/auth/`)
- Session refresh via `proxy.ts` (prunes foreign Supabase cookies when multiple apps share `localhost`)
- Admin seed: `npm run db:seed-admin` (ENV `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`)

### Starter UI

- **Sākums** (`/`) — meklēšana pēc klienta numura (`GET /api/public/lookup`) un rādījumu iesniegšana ar signed token; **tiešā saite** `/r/{public_token}` atver to pašu formu bez meklēšanas; `/r/{public_token}/copy` rāda e-pasta atbildes tekstu un ļauj to nokopēt; skaitītāji ir pa adresēm un veidiem, ar m³; jau nodotos rādījumus nevar labot, bet atlikušos var iesniegt vēlāk; ja visi šī mēneša rādījumi ir iesniegti, rāda „Rādījumi jau iesniegti” ar automātisku countdown atgriešanos uz sākumu; validācijas kļūdas rāda toast; FAQ jautājumi, kontakti un kopējamais rādījumu paraugs tiek ņemti no admin; rādījumu formā redzams tikai klienta numurs, bez vārda
- **Administrācija** — katrai sadaļai ir savs URL: `/admin/submissions`, `/admin/inbox`, `/admin/clients`, `/admin/meters`; **Iestatījumi** apakšizvēlnē ir iestatījumi, e-pasta iestatījumi, FAQ, WhatsApp, **Integrācijas** (Resend) un **API** (telefona aģents); sadaļā **Iestatījumi → Epasti** var nosūtīt demo klientu e-pastu no `email-design.html`: vispirms izvēloties līgumu vai ievadot vienu vai vairākus e-pastus; katrs e-pasts pievieno savus līgumus kā badge, lauks pēc tam iztukšojas, un ar **X** var noņemt līgumu no sūtīšanas; `/admin` novirza uz rādījumiem; rādījumu sarakstā un CSV ir kolonna **Avots** (`web` vai `epasts`); pārsniegts patēriņš ir sarkans, mazāks rādījums ir dzeltens, un formā negatīvs patēriņš ir sarkans; rādījumu sarakstā ir slēdži **Iesnieguši**, **Daļēji iesnieguši** un **Nav iesnieguši**; iesniegtos un daļēji iesniegtos var filtrēt ar **Visi**, **Pārsniegtie** un **Mazāks kā iepriekšējais**, un pie filtriem ir skaits; e-pasta iesniegumam poga atver sānu paneli ar skaitītāju tabulu un e-pasta tekstu; no rādījumu rindas administrators var atvērt klienta formu un labot jau iesniegtos rādījumus; `/admin/submissions` un `/admin/inbox` rāda tikai aktuālā mēneša datus; CSV un Excel failā pirms **Pēdējais rādījums** ir **Iepriekšējā mēneša rādījums**, un aiz tā **Patēriņš, m³**; daļēji nodotie skaitītāji arī nonāk failā; poga **CSV** lejupielādē Excel failu ar tām pašām krāsām; eksportā tiek izņemtas nederīgas vadības rakstzīmes, lai Excel failu atver bez labošanas; ielādes laikā rādās riņķis; rādījumu, klientu un skaitītāju saraksti ielādē pa 40 ierakstiem, bet live search atrod visus; joslā e-pasts ir labajā pusē un saīsinās, ja neietilpst; CSRF + rate limit admin API
- **Sistēmas nosaukums, logotips un publiskais domēns** — `app_settings.app_name`, logotips un `public_site_url` ir rediģējami sadaļā **Iestatījumi**. Nosaukums rādās pārlūka cilnē, administrācijas joslas tooltip un e-pasta sūtītāja vārdā. Logotips ir pārlūka ikona, sākumlapā virs formas (augstums pikseļos) un joslā nosaukuma vietā (noklusējuma nosaukums: “Utility Manager”). Publiskais domēns ir e-pasta pogas, klientu rādījumu saišu, cron adrešu un API endpoint pamats.
- **SectionPage** layout helper for new screens

### Rādījumu nodošana

1. **Web** — klients ievada klienta numuru vai atver personīgo saiti `/r/{public_token}`, aizpilda formu (`POST /api/public/submissions`). Rādījums var būt ar 3 zīmēm aiz komata. Jau iesniegtu skaitītāju šajā mēnesī klients vairs nevar labot, bet pārējos var nodot vēlāk. Ielogojies administrators to pašu formu var labot (`POST /api/admin/readings`). Ja adminā norādītas pēdējās X mēneša dienas, ārpus šī perioda publiskā iesniegšana ir slēgta.
2. **E-pasts** — cron-job.org ik pēc 15 minūtēm izsauc `GET /api/cron/fetch-emails`, ievāc nelasītos e-pastus (IMAP), parsē tekstu (Limbažu formāti), piesaista skaitītājiem un **automātiski pievieno** sadaļai „Rādījumi” (`readings_submissions`). Atbildes rinda `Klienta adrese:` palīdz atpazīt objektu un netiek uzskatīta par rādījumu. Ievākto e-pastu saraksts ir sadaļā **Epasti** (`/admin/inbox`); konta, IMAP un atgādinājumu iestatījumi paliek **Iestatījumi → Epasti**. Ja e-pastā nav neviena skaitļa, ko piesaistīt klienta skaitītājam, tas ir teksts: rinda ir atzīmēta **Nepieciešams apskatīt**, un, ja norādīta pārsūtīšanas adrese, e-pasts tiek pārsūtīts un pāriet uz **Pārsūtītie**. Atbildot uz pārsūtīto vēstuli, atbilde aiziet klientam. Abi veidi dalās vienu mēneša ierakstu — pēc importa web forma rāda „jau iesniegti” līdz nākamajam kalendārajam mēnesim.
3. **Telefona aģents** — AI Receptionist aģents zvanā pajautā klienta numuru, atrod klientu un pa vienam pieņem skaitītāju rādījumus (`GET`/`POST /api/agent`, Bearer atslēga). Rādījumi iziet tās pašas pārbaudes kā web formā, un pēc tiem aiziet tie paši paziņojumi. Adrese, atslēga, ieslēgšana un jaunas atslēgas ģenerēšana ir sadaļā `/admin/api`.
4. **Atgādinājumi** — kad rādījumu periods ir atvērts, sistēma sūta katram līguma numuram savu e-pastu. Atbildes tekstā ir klienta numurs, adrese un skaitītāji; ja līgumam ir vairākas adreses, skaitītāji ir grupēti pa adresēm. E-pasta poga **Kopēt** atver `/r/{public_token}/copy`, jo pasta programmas neizpilda JavaScript; admin priekšskatījumā **Kopēt** joprojām ieliek tekstu starpliktuvē. Porciju un intervālu nosaka admin **E-pasts** sadaļā. Ārējais plānotājs izsauc `GET /api/cron/reading-reminders`.
5. **Atskaites** — sadaļā **Iestatījumi → Epasti** norāda e-pastu, mēneša dienu un laiku, un ar **Apskatīt dizainu** var redzēt sūtāmās vēstules HTML. Ārējais plānotājs izsauc `GET /api/cron/readings-report` un nosūta CSV tikai norādītajā Rīgas dienā, sākot no norādītā laika. Ja diena šajā mēnesī jau ir pagājusi, gaida nākamo mēnesi. `/admin/submissions` poga **Sūtīt** rādās tikai tad, ja sadaļā Epasti ir atskaites e-pasts; tā nosūta to pašu atskaiti manuāli un rāda pēdējās nosūtīšanas laiku.

### WhatsApp Business (rezerves kanāls)

WhatsApp sadaļā (`/admin/whatsapp`) izvēlas kanāla režīmu:

- **Izslēgts** vai tukšs WhatsApp numurs — rādījumu formā WhatsApp pogas nav
- **WhatsApp saite uz numuru** — poga atver lietotāja WhatsApp (`wa.me`) ar sagatavotu ziņu uz `contact_settings.whatsapp_number`; API atslēgas nav vajadzīgas
- **WhatsApp Business API** — serveris nosūta ziņu caur Meta Cloud API uz paziņojumu numuru: gan pēc katra web iesnieguma (paralēli e-pasta paziņojumam), gan pēc lietotāja pieprasījuma (`POST /api/public/whatsapp`)

Ziņas teksts nāk no `contact_settings.whatsapp_message_template` ar vietturiem `{client_number}`, `{address}`, `{month}`, `{readings}`. Admin sadaļā ir poga **Sūtīt testa ziņu** (`POST /api/admin/settings/whatsapp-test`).

WhatsApp brīva teksta ziņas ir atļautas tikai 24 h laikā pēc saņēmēja pēdējās ziņas, tāpēc regulāriem paziņojumiem norādiet **apstiprinātu veidni** (`whatsapp_template_name`) ar vienu `{{1}}` mainīgo body daļā — tajā tiek ievietots ziņas teksts vienā rindā. Izejošais paziņojums pats **neveido** ierakstu `readings_submissions`. Ienākošās WhatsApp ziņas admin sadaļā var parsēt un importēt rādījumos, ja sūtītāja numurs sakrīt ar klienta tālruni.

### Data

- **Supabase** (Postgres) when env is configured
- **`app_settings`** singleton (`id = 1`) — `app_name`, logotips un `public_site_url` (`028`); rediģējami iestatījumos. Publiskais domēns tiek izmantots e-pasta pogās, klientu saitēs, cron adresēs un API endpoint
- **`email_inbox_messages`**, **`email_fetch_state`** — IMAP ievākšana, parsēšana, importa statuss (`010`, `012`)
- **`contact_settings.email_password`**, **`imap_host`**, **`reading_submission_template`** — admin IMAP/SMTP un FAQ kopējamais rādījumu teksts (`011`, `015`); ENV rezerves variants
- **`contact_settings.whatsapp_mode`** (`off` / `link` / `api`), **`whatsapp_phone_number_id`**, **`whatsapp_access_token`**, **`whatsapp_notify_number`**, **`whatsapp_template_name`**, **`whatsapp_template_language`**, **`whatsapp_message_template`** — WhatsApp Business kanāls (`018`); tokens un numura ID ar ENV rezerves variantu, tokens klientam netiek atgriezts
- **`meters.baseline_reading`** — skaitītāja rādījums uz skaitītāja; netiek pārrakstīts pēc iesniegšanas (`009`); patēriņš adminā
- **`contact_settings`**, **`clients`** (`public_token` unikālai rādījumu saitei, `017`), **`meters`** — admin CRUD (migrācijas `005`, `006` sākuma dati)
- **Klientu reģistrs** (`019`, `020`) — klienta vārds, e-pasts, tālruņi, skaitītāja tipa kods, derīguma termiņš, objekta adrese un apkure; rādījumi glabājas ar 3 zīmēm aiz komata
- **`readings_submissions.sources`** (`032`) — katram skaitītājam saglabā avotu (`web`, `email`, `whatsapp`, `phone`); CSV un `/admin/submissions` rāda `web` vai `epasts`
- **`contact_settings` atskaites lauki** (`034`, `035`) — e-pasts, mēneša diena un laiks rādījumu CSV nosūtīšanai; Google Sheet tabula noņemta (`033`)
- **`contact_settings.high_consumption_alert_m3`** (`036`) un **`high_consumption_alert_business_m3`** (`038`) — patēriņa robežas privātpersonām un juridiskām personām; `0` izslēdz sarkano izcēlumu. Juridiska persona ir klients, kura nosaukumā ir «SIA» vai «Sabiedrība ar ierobežotu atbildību»
- **Patēriņa e-pasti** (`038`, `039`, `040`) — slēdži sūta klientam vienu vēstuli par līgumu, ja patēriņš sasniedz robežu vai rādījums ir mazāks par iepriekšējo; liela patēriņa rinda ietver aktuālā mēneša rādījumus; porciju un intervālu nosaka adminā; cron `GET /api/cron/consumption-alerts`
- **Teksta e-pastu pārsūtīšana** (`037`) — `text_forward_settings` un iesūtnes lauki `forwarded_at`, `forwarded_to`; cron `GET /api/cron/forward-text-emails`
- **`contact_settings.reading_window_days`** (`021`) — `0` nozīmē visu mēnesi, citādi rādījumus drīkst nodot tikai pēdējās tik dienas (Eiropas/Rīgas laiks)
- **`site_integrations`** (`022`, `023`) — Resend: sūtītāja e-pasts, API atslēga un Reply-To; atslēga paliek serverī. Ieslēgta integrācija sūta rādījumu paziņojuma e-pastu; citādi paliek SMTP. Telefona aģenta piekļuves atslēga (`voice_agent`) paliek serverī; `GET/POST /api/agent` atrod klientu un saglabā rādījumu
- **`admin_users`** — administratoru e-pasta whitelist (`002`–`004`)
- App tables use **service-role server access** with RLS deny policies for browser clients
- `npm run db:migrate` applies only **pending** migrations (tracked in `public.schema_migrations`); pēc migrācijas automātiski pārlādē PostgREST kešu

### Security

- **CSP** response headers in `next.config.ts` (hydration-compatible public scripts, Supabase `connect-src`, Google fonts)
- Safe OAuth redirect paths (`app/lib/security/safe-redirect-path.ts`)
- **Pilns audits:** [`security-check.md`](security-check.md) — pašreizējā atzīme **8.8/10**
- **CI (push):** `.github/workflows/ci.yml` — gitleaks, npm audit, typecheck, lint, build, security smoke; **production deploy tikai pēc `ci-passed`**
- **npm audit politika:** bloķē `npm audit --omit=dev --audit-level=high` (viss, kas nonāk izpildlaikā); pilnais audits ar dev rīkiem ir informatīvs (`continue-on-error`), jo `brace-expansion` 5.x pārrauj ESLint `minimatch` 3.x ķēdi

---

## Tech stack

- **Next.js 16** (App Router), **React 19**, **TypeScript**
- **Supabase** — Postgres + Auth via `@supabase/ssr` + service role on server
- **Tailwind CSS 4**
- **Vercel** — zero-config deploy (see below)

---

## Getting started

### Requirements

- Node.js 20+
- npm

### Install & run

```bash
npm install
npm run dev
```

Open [http://localhost:3001](http://localhost:3001) — publisks sākums; `/admin` prasa administratora login.

**Local dev tip:** Multiple Supabase apps on `localhost` share cookies and can trigger HTTP **431** (headers too large). Use `127.0.0.1` for one app, or clear `sb-*` cookies; `dev`/`start` scripts raise the header limit and the session proxy prunes foreign Supabase cookies.

### Other scripts

| Command | Description |
|---------|-------------|
| `npm run build` | Production build |
| `npm run start` | Production server (port 3001) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:migrate` | Apply pending SQL migrations to Supabase Postgres |
| `npm run db:reload-schema` | Reload PostgREST schema cache (`NOTIFY pgrst`) |
| `npm run db:seed-admin` | Sync Supabase Auth user + `admin_users` row from ENV |
| `npm run db:test` | Test Supabase connection and core tables |

### Environment

Copy `.env.example` → `.env.local` and fill in **real** values locally. Never commit `.env.local`. Keep `.env.example` as placeholders only.

| Variable | Required | Notes |
|----------|----------|-------|
| `PORT` | No | Default dev port `3001` (see `package.json` scripts) |
| `NEXT_PUBLIC_SUPABASE_URL` | DB + Auth | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | DB + Auth | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | DB | Server only |
| `NEXT_PUBLIC_SITE_URL` | Auth | `http://localhost:3001` locally; OAuth redirect base |
| `SUPABASE_DB_PASSWORD` or `DATABASE_URL` | Migrations | `npm run db:migrate` only |
| `SUPABASE_DB_REGION` | Migrations | Pooler region (default `eu-west-1`) if direct `db.*` host fails |
| `ADMIN_SEED_EMAIL` | Admin seed | `npm run db:seed-admin` |
| `ADMIN_SEED_PASSWORD` | Admin seed | `npm run db:seed-admin` |
| `CONTACT_SMTP_HOST` | SMTP | Server only; paziņojums pēc web iesniegšanas |
| `CONTACT_SMTP_PORT` | SMTP | Noklus. `587` |
| `CONTACT_SMTP_USER` | SMTP | Noklus. kontaktu e-pasts |
| `CONTACT_EMAIL_PASSWORD` | SMTP / IMAP | Server only; SMTP un IMAP parole |
| `CONTACT_IMAP_HOST` | IMAP | Server only; ja nav, mēģina `imap.` no `CONTACT_SMTP_HOST` |
| `CONTACT_IMAP_PORT` | IMAP | Noklus. `993` |
| `CONTACT_IMAP_USER` | IMAP | Noklus. kontaktu e-pasts no `contact_settings` |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Business | Server only; rezerve, ja `contact_settings.whatsapp_phone_number_id` ir tukšs |
| `WHATSAPP_ACCESS_TOKEN` | WhatsApp Business | Server only; rezerve, ja DB tokens nav saglabāts |
| `WHATSAPP_API_VERSION` | WhatsApp Business | Graph API versija, noklus. `v21.0` |
| `CRON_SECRET` | Cron (nav obligāts) | Aizsargā `GET /api/cron/tick` un atsevišķos `GET /api/cron/...` ceļus (`Authorization: Bearer …`); izmanto ārēju cron (ne Vercel) |

### Supabase setup

1. Create a project at [supabase.com](https://supabase.com)
2. Copy API keys and database password into **`.env.local`**
3. Run migrations:

```bash
npm run db:migrate
npm run db:seed-admin
npm run db:test
```

4. Enable **Email** provider: Authentication → Providers → Email
5. Set redirect URLs: Authentication → URL Configuration  
   - Site URL: `http://localhost:3001`  
   - Redirect: `http://localhost:3001/auth/callback` (ja izmanto OAuth callback)
6. Atveriet `/` (publisks) vai `/admin` (admin login)

**Service role:** glabājiet `SUPABASE_SERVICE_ROLE_KEY` tikai servera ENV (Vercel). Pēc iespējamā noplūdes incidenta — rotējiet atslēgu Supabase Dashboard → API un atjauniniet deploy ENV.

**Schema:** `supabase/migrations/` — `001`–`035`; `schema_migrations` (auto-managed by migrate script). Pēc jaunas migrācijas obligāti `npm run db:migrate`.

---

## Vercel deployment

### CI pirms production (Vercel Deployment Protection)

Plūsma: **push uz `main`** → paralēli **GitHub Actions** (`gitleaks`, `npm-audit`, `smoke`, `ci-passed`) un **Vercel Git deploy** (build). Production publicēšana notiek tikai tad, kad Vercel **Deployment Protection** redz, ka obligātās GitHub pārbaudes ir zaļas.

**Vienreizēja iestatīšana Vercel:**

1. Projektā saglabā ENV (Supabase u.c.) — tāpat kā agrāk; Git integrācija uz `main` atstāta ieslēgta (nav `vercel.json`, kas to bloķē)
2. **Settings → Git → Deployment Protection** (vai **Deployments → Protection Rules**)
3. Ieslēdz aizsardzību production deployiem un pievieno **Required GitHub checks** (precīzi job nosaukumi no `ci.yml`):
   - `gitleaks`
   - `npm-audit`
   - `smoke`
   - (ieteicams) `ci-passed`
4. Saglabā — nākamais push uz `main` rādīs Vercel deployment, bet production tiks publicēts pēc CI zaļajām pārbaudēm

**Ja checks rāda „Queued” ilgi:** parasti GitHub runner rinda — pagaidi vai atcel run un mēģini vēlreiz. PR checks parasti startē ātrāk. Pārbaudi [githubstatus.com](https://www.githubstatus.com/) un **Settings → Actions → General** (Actions ieslēgti).

**Alternatīva:** GitHub Actions `deploy-vercel` job + `VERCEL_*` secrets (v1.0.11) — nav nepieciešams, ja lieto Vercel Deployment Protection.

### Pirmreizēja setup

1. Push the repo to GitHub
2. Import the project in [Vercel](https://vercel.com) (Framework Preset: **Next.js**)
3. Add environment variables (same as `.env.example`, except DB password — migrations run locally):

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key |
| `NEXT_PUBLIC_SITE_URL` | `https://your-app.vercel.app` |

4. Deploy
5. In Supabase → Authentication → URL Configuration, add production redirect:
   - Site URL: `https://your-app.vercel.app`
   - Redirect: `https://your-app.vercel.app/auth/callback`

Run `npm run db:migrate` from your machine against the production Supabase DB when you add new migrations.

**E-pasta ievākšana:** nav `vercel.json` cron — Vercel Hobby/limits bieži met kļūdu. Cron-job.org uzdevumiem ir viena `Authorization: Bearer` galvene. Viens uzdevums var izsaukt `GET /api/cron/tick` katru minūti: tas palaiž atgādinājumus, atskaiti, patēriņa e-pastus un teksta pārsūtīšanu, bet iesūtni lasa ne biežāk kā ik pēc 15 minūtēm. Atsevišķie `/api/cron/...` ceļi paliek. Adrese e-pasta ievākšanai ir admin **E-pasts** blokā „E-pasta rādījumi”. Manuāli to pašu dara poga **Ievākt datus no e-pasta**.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/tick"
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/fetch-emails"
```

**Rādījumu atgādinājumi:** admin **E-pasts** sadaļā ieslēdz izsūtīšanu un norāda, cik e-pastu iet vienā porcijā un cik minūtes starp porcijām. Katrs līguma numurs saņem savu e-pastu. Ārējais plānotājs var izsaukt adresi katru minūti. Sistēma pati gaida iestatīto intervālu un sūta tikai tad, kad rādījumu periods ir atvērts.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/reading-reminders"
```

**Rādījumu atskaite:** admin **Iestatījumi → Epasti** blokā **Atskaites nosūtīšana** norāda e-pastu, mēneša dienu un laiku. Ārējais plānotājs var izsaukt adresi katru minūti. Sistēma nosūta CSV tikai norādītajā Rīgas dienā, sākot no norādītā laika. Ja diena šajā mēnesī jau ir pagājusi, gaida nākamo mēnesi. Ja mēnesī šīs dienas nav, atskaite aiziet pēdējā dienā. `/admin/submissions` poga **Sūtīt** rādās tikai tad, ja sadaļā Epasti ir atskaites e-pasts, un nosūta to pašu atskaiti manuāli.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/readings-report"
```

**Patēriņa e-pasti:** admin **Iestatījumi** norāda robežas un slēdžus. Kad kāds slēdzis ir ieslēgts, turpat norāda porcijas lielumu un minūtes starp porcijām. Viens cron uzdevums sūta klientam vienu vēstuli par līgumu, ja patēriņš sasniedz robežu vai rādījums ir mazāks par iepriekšējo. Ja līgumā ir abi gadījumi, abi skaitītāji ir tajā pašā vēstulē. Liela patēriņa e-pasts iet par aktuālā mēneša rādījumiem, kas sasniedz robežu. Mazāka rādījuma e-pasts iet tikai par rādījumiem, kas iesniegti pēc slēdža ieslēgšanas. Plānotājs var izsaukt adresi katru minūti. Ātrāk par iestatīto intervālu jauna porcija netiek sūtīta.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/consumption-alerts"
```

**Teksta e-pastu pārsūtīšana:** admin **Iestatījumi → Epasti** norāda adresi, porciju un intervālu. Cron pārsūta e-pastus, kuros nav rādījumu, ko pievienot skaitītājiem.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://your-app.vercel.app/api/cron/forward-text-emails"
```

---

## Extending the starter

1. **New tables** — add `00N_description.sql` under `supabase/migrations/` (RLS deny for `anon`/`authenticated`), then `npm run db:migrate`
2. **Server data** — `app/lib/*/repository.ts` with `createAdminClient()` (see `app/lib/settings/repository.ts`)
3. **New pages** — routes under `app/(protected)/`; add links in `app/components/app-nav.tsx` (`NAV_ITEMS`)
4. **Cursor rules** — `.cursor/rules/` for README bumps, commits, migrations, Supabase security

---

## Project structure

```
app/
├── (protected)/
│   ├── layout.tsx           # Route shell (no global demo provider)
│   ├── page.tsx             # Client lookup + readings from DB (PublicDataProvider)
│   └── admin/
│       ├── layout.tsx       # Admin auth gate
│       ├── page.tsx         # redirect → /admin/submissions
│       ├── submissions/     # lazy load, live search, Iesnieguši / Daļēji / Nav, e-pasta detaļas, Excel/CSV
│       ├── inbox/           # ievāktie e-pasti
│       ├── clients/         # lazy load, live search pa visiem klientiem
│       ├── meters/          # lazy load, live search pa visiem skaitītājiem
│       └── (workspace)/     # iestatījumi, e-pasta iestatījumi, FAQ, WhatsApp, integrācijas, API
├── api/
│   ├── admin/               # settings, clients, meters, email/inbox, integrations, submissions (auth + CSRF)
│   ├── cron/
│   │   ├── fetch-emails/         # GET — IMAP + imports; tikai neieliktie e-pasti un piesaistītie klienti
│   │   ├── tick/                 # GET — visi minūtes cron darbi vienā izsaukumā (CRON_SECRET)
│   │   ├── reading-reminders/    # GET — rādījumu atgādinājumi porcijās (CRON_SECRET)
│   │   ├── readings-report/      # GET — mēneša CSV atskaite e-pastā (CRON_SECRET)
│   │   ├── consumption-alerts/   # GET — patēriņa e-pasti klientiem (CRON_SECRET)
│   │   └── forward-text-emails/  # GET — teksta e-pastu pārsūtīšana (CRON_SECRET)
│   └── public/
│       ├── lookup/          # GET — klienta meklēšana serverī
│       ├── submissions/     # POST — rādījumi (signed token, rate limit)
│       └── whatsapp/        # POST — rādījumi kā WhatsApp ziņa (signed token, rate limit)
├── auth/
│   ├── callback/
│   └── auth-code-error/
├── r/
│   └── [token]/             # klienta rādījumu forma; /copy — e-pasta atbildes teksta kopēšana
├── components/
│   ├── admin/               # tabs, modals, admin-email-tab, admin-login-gate
│   ├── admin-data-provider.tsx
│   ├── public-data-provider.tsx
│   ├── contract-lookup-panel.tsx, meter-reading-form.tsx, faq-accordion.tsx
│   └── ui/                  # action-button, icon-input, table-empty-row, feedback-toast, …
└── lib/
    ├── auth/
    ├── security/            # rate-limit, admin-api CSRF, audit-log, lookup-token
    ├── utility/             # repository, parse-meter-email, whatsapp-*, …
    ├── format-date.ts
    ├── settings/
    └── supabase/
proxy.ts
scripts/                     # db:migrate, db:seed-admin, db:test, test-parse-meter-email, …
security-check.md            # drošības audits, atzīme, ieteikumi, CI apraksts
supabase/migrations/
.cursor/rules/
```

Public repo: [github.com/sandris-mitthus/utility-manager](https://github.com/sandris-mitthus/utility-manager)

---

## Versioning & commits

Semantic versioning in `package.json`. Each **release** commit:

1. Bump `package.json` `"version"`
2. Add `### vX.Y.Z` under **Changelog** (newest first)
3. End the commit message with `. vX.Y.Z`

**Commit message format:**

```
Short description of what shipped. v1.0.1
```

Cursor rules:

- `.cursor/rules/admin-demo-ui.mdc` — admin modāļi, pogas, tabulas, `IconInput` / `PasswordInput`
- `.cursor/rules/feedback-toast.mdc` — atbildes ar `FeedbackToast`
- `.cursor/rules/readme-version-update.mdc` — README update + version bump
- `.cursor/rules/github-version-commit.mdc` — commit message format; run `typecheck` + `build` before commit/push
- `.cursor/rules/db-migrate-after-sql.mdc` — run `npm run db:migrate` after new SQL
- `.cursor/rules/supabase-migration-security.mdc` — RLS deny policies, `search_path`, storage rules
- `.cursor/rules/button-cursor-pointer.mdc` — all buttons use `cursor: pointer` (base styles in `globals.css`)
- `.cursor/rules/button-action-loading.mdc` — `ActionButton` ar loading spinner darbības pogām
- `.cursor/rules/email-readings-vs-text.mdc` — e-pasts ir rādījumi vai teksts

---

## Changelog

### Unreleased

- (none)

### v1.0.64

- **Active CPU** — tukšie cron palaidieni vairs nelasa visu mēneša rādījumu un e-pastu masu
- **Cron** — viens `GET /api/cron/tick` katru minūti izdara atgādinājumus, atskaiti, patēriņu un pārsūtīšanu; iesūtni lasa ne biežāk kā reizi 15 minūtēs
- **E-pasti** — jau pārsūtītie netiek importēti atkārtoti, un saraksts ielādē tikai piesaistītos klientus

### v1.0.63

- **Egress** — cron, e-pasta imports un admin lapas vairs nelādē visu klientu un skaitītāju reģistru
- **Rādījumi** — mēneša saraksts un meklēšana ielādē tikai vajadzīgos klientus, arī ja iesniegumu ir vairāk par 150
- **E-pasti** — piesaiste lasa tikai šo ziņu klientus; pilnu adrešu indeksu ielādē tikai tad, ja numurs nav atrasts

### v1.0.62

- **Rādījumi** — atsevišķs slēdzis **Daļēji iesnieguši**; daļēji iesniegtajiem ir filtri **Visi**, **Pārsniegtie** un **Mazāks kā iepriekšējais**
- **E-pasta iesniegums** — poga atver sānu paneli ar skaitītāju tabulu un e-pasta tekstu
- **Tooltip** — pogu paskaidrojumi rādās virs satura un nav nogriezti

### v1.0.61

- **CSV / Excel** — eksportā tiek izņemtas nederīgas vadības rakstzīmes, lai Excel failu atver bez labošanas loga

### v1.0.60

- **Rādījumu labošana** — administrators no saraksta atver klienta formu un var labot jau iesniegtos rādījumus
- **Nav iesnieguši** — filtri **Visi**, **Nav iesnieguši** un **Daļēji iesnieguši**; daļēji nodotie skaitītāji nonāk CSV
- **Patēriņš** — ja rādījums ir mazāks par iepriekšējo, forma rāda negatīvu patēriņu sarkanā fontā

### v1.0.59

- **Patēriņa e-pasti** — rindā ir visi aktuālā mēneša līgumi, kuru patēriņš sasniedz robežu; porciju un intervālu var iestatīt, kad cron bloks ir redzams
- **Rādījumi un Epasti** — `/admin/submissions` un `/admin/inbox` rāda tikai aktuālā mēneša datus
- **E-pasta teksts** — liela patēriņa vēstule beidzas ar «Ja rādījums ir pareizs, nekas nav jādara.»

### v1.0.58

- **Epasti** — teksta e-pastus bez rādījumiem var pārsūtīt; atskaite un demo e-pasts ir šajā sadaļā
- **Patēriņš** — atsevišķas robežas privātpersonām un juridiskām personām; klients saņem vienu e-pastu par līgumu, arī ja ir gan liels patēriņš, gan mazāks rādījums
- **CSV** — kolonnas «Iepriekšējā mēneša rādījums» un «Patēriņš, m³»

### v1.0.57

- **Rādījumi** — pie filtriem **Visi**, **Pārsniegtie** un **Mazāks kā iepriekšējais** ir skaits
- **Ielāde** — e-pastu un rādījumu sarakstos ielādes laikā rādās riņķis, nevis tukšs stāvoklis
- **Iestatījumi** — e-pasta konts, atgādinājumi un ievākšana paliek tikai sadaļā **Epasti**

### v1.0.56

- **Epasti** — ievākto e-pastu saraksts ir savā lapā; parsers labāk lasa atbildes, un teksta e-pastus bez rādījumiem atzīmē apskatei
- **Rādījumi** — sarkans fons pārsniegtam patēriņam, dzeltens mazākam rādījumam, filtri zem meklēšanas, un CSV poga lejupielādē Excel ar tām pašām krāsām
- **Parsēšana** — atstarpe starp cipariem ir komats, un e-pasta imports pieņem arī rādījumu, kas ir mazāks par iepriekšējo

### v1.0.55

- **E-pasta Kopēt** — poga atver `/r/{token}/copy`, kur klients nokopē atbildes tekstu; pasta programmas izņem JavaScript, tāpēc kopēšana vēstulē pati nestrādā

### v1.0.54

- **Atskaites grafiks** — CSV aiziet tikai norādītajā mēneša dienā, sākot no norādītā laika; ja diena jau ir pagājusi, cron gaida nākamo mēnesi

### v1.0.53

- **Atskaites** — iestatījumos norāda e-pastu, mēneša dienu un laiku; cron un **Sūtīt** nosūta mēneša CSV e-pastā, un var apskatīt vēstules dizainu
- **Google Sheets** — noņemta sinhronizācija, admin poga un saistītie iestatījumi
- **Migrācijas `033`–`035`** — noņem `google_sheet_months`, pievieno atskaites laukus un mēneša dienu

### v1.0.52

- **Avots** — CSV un `/admin/submissions` rāda, vai rādījums nācis no `web` vai `epasts`
- **Migrācija `032`** — `readings_submissions.sources` saglabā avotu katram skaitītājam

### v1.0.51

- **Atgādinājumu e-pasts** — atbildes tekstā ir klienta adrese, lai klients var pārbaudīt objektu
- **Vairākas adreses** — skaitītāji ir grupēti, un katrai adresei ir sava `Klienta adrese:` rinda

### v1.0.50

- **Klienta numurs** — visur, kur bija „Klienta kods”, tagad ir „Klienta numurs”; rādījumu formā vairs nerāda klienta vārdu
- **Iestatījumi** — sistēmas nosaukums ar publisko domēnu un demo e-pasta klients ar saņēmēja e-pastu ir blakus divās kolonnās

### v1.0.49

- **Rādījumi, klienti un skaitītāji** — saraksti ielādē pa 40 ierakstiem, un live search atrod visus ierakstus
- **Admin ielāde** — rādījumu, klientu un skaitītāju lapas vairs neielādē visu reģistru uzreiz

### v1.0.48

- **Demo e-pasts** — ievadot saņēmēja e-pastu, parādās līgumu badge; lauks iztukšojas, un var pievienot nākamo e-pastu
- **Demo e-pasts** — badge **X** noņem līgumu no sagatavotā saraksta, un **Nosūtīt visus** sūta tikai palikušos

### v1.0.47

- **Publiskais domēns** — Iestatījumos var norādīt vietnes adresi; e-pasta pogas, klientu saites, cron un API endpoint izmanto saglabāto domēnu
- **Iestatījumi** — logotipa augstums un rādījumu periods ir blakus divās kolonnās

### v1.0.46

- **Domēns** — publiskās saites, cron adreses un e-pasta poga **Nodot rādījumus** ved uz `https://skaititajilimbazusiltums.lv`

### v1.0.45

- **Drošības atjauninājumi** — produkcijas `npm audit` vairs nebloķē `domutils`, `htmlparser2`, `qs` un `baseline-browser-mapping`; e-pasta HTML parsēšana paliek ar `mailparser` 3.14.5

### v1.0.44

- **Demo e-pasts** — iestatījumos var ievadīt klienta e-pastu, redzēt visus šī e-pasta līgumus un nosūtīt vienu vēstuli vai visas, tāpat kā atgādinājumu cron

### v1.0.43

- **CI** — publiskās lapas pārbaude atpazīst kešoto kontaktu iestatījumu ielādi

### v1.0.42

- **FAQ** — jautājumus var labot, slēpt, kārtot un dzēst sadaļā `/admin/faq`; sākumlapa rāda saglabāto sarakstu
- **Logotips** — iestatījumos var ievilkt attēlu; tas ir pārlūka ikona, sākumlapā virs formas un administrācijas joslā nosaukuma vietā
- **Sākumlapa** — publiskā augšējā josla ir noņemta, un logotipa augstumu var norādīt pikseļos

### v1.0.41

- **Sistēmas nosaukums** — Iestatījumos var nomainīt “Utility Manager”; nosaukums rādās cilnē, publiskajā lapā, administrācijā un e-pasta sūtītāja vārdā
- **Ielāde** — administrācijas josla parādās pirms pilnā datu saraksta, un klienta saite `/r/{token}` atver formu bez otrā pieprasījuma

### v1.0.40

- **E-pasta rādījumi** — blokā ir cron-job.org adrese `GET /api/cron/fetch-emails`; otrais uzdevums ievāc iesūtni ik pēc 15 minūtēm ar to pašu Authorization galveni

### v1.0.39

- **Rādījumu forma** — bloks „Atbilde e-pastā” vairs nerādās, kad klients vietnē nodod rādījumus
- **Admin pieteikšanās** — ja Supabase nav sasniedzams, rāda skaidru paziņojumu, nevis tukšu kļūdu

### v1.0.38

- **Rādījumu atgādinājumi** — e-pasti sākas dienā, kad rādījumus drīkst nodot; katram līguma numuram sava vēstule, porciju un intervālu nosaka adminā
- cron-job.org adrese ir E-pasta sadaļas apakšā; izsaukums `GET /api/cron/reading-reminders` ar galveni `Authorization: Bearer`

### v1.0.37

- **Demo e-pasts** — poga **Kopēt** ieliek rādījumu tekstu starpliktuvē un vairs neatver klienta lapu; uz lapu ved tikai **Nodot rādījumus**

### v1.0.36

- **Demo e-pasts** — aiz ievada ir poga **Nodot rādījumus**, kas atver šī klienta lapu `https://www.uupis.com/r/{token}`

### v1.0.35

- **Demo e-pasts** — iestatījumos var izvēlēties klientu, apskatīt saskaņoto `email-design.html` un nosūtīt to caur Resend; katram skaitītājam ir rinda `Veids (tips - numurs)`, un ienākošā atbilde tiek piesaistīta pēc skaitītāja numura

### v1.0.34

- **Telefona aģents** — klienta numuru atrod arī tad, ja tas nosaukts pa simboliem ar atstarpēm vai komatiem; instrukcijās norādīts, ka numurā var būt burti

### v1.0.33

- **Drošības atjauninājumi** — `next` 16.4.6, `nodemailer` 10.6.0, `mailparser` 3.14.5, `zod` 4.6.7, `sharp` ≥ 0.35.5; overrides `deepmerge-ts`, `ip-address`, `nanoid` un `source-map-js`, lai produkcijas `npm audit` vairs nebloķētu high un critical

### v1.0.32

- **Telefona aģents** — AI Receptionist var pieņemt skaitītāju rādījumus zvanā: tas atrod klientu pēc numura un rādījumu saglabā tikai pēc apstiprinājuma
- **API sadaļa** — Iestatījumu apakšizvēlnē ir adrese un piekļuves atslēga ar kopēšanu, ieslēgšanu un jaunas atslēgas ģenerēšanu (migrācija `023`)

### v1.0.31

- **E-pasts un WhatsApp** — konta un kanāla iestatījumi ir savās sadaļās; kopējos iestatījumos paliek periods, tālruņi un FAQ teksts
- **Rādījumi** — pie CSV ir poga Sūtīt; tā pagaidām neko nesūta

### v1.0.30

- **Daļēja iesniegšana** — forma grupē skaitītājus pa adresēm un veidiem, rāda m³ un ļauj nodot tikai vēl neiesniegtos rādījumus
- **Admin rādījumi** — katrai izvēlnei ir savs URL, redzams iesniegto skaitītāju skaits, un CSV lejupielādē tikai šī mēneša iesniegtos rādījumus klienta tabulas kolonnās
- **Resend** — Iestatījumu apakšizvēlnē ir Integrācijas ar sūtītāja e-pastu un API atslēgu; ieslēgta tā sūta rādījumu paziņojumus

### v1.0.29

- **Klientu reģistrs** — klienta kods, kontakti, skaitītāja derīgums, objekta adrese, apkure un rādījumi ar 3 zīmēm aiz komata; publiskā meklēšana ir tikai pēc klienta koda
- **Rādījumu periods** — adminā var norādīt, ka rādījumus drīkst nodot tikai pēdējās X mēneša dienas; ārpus perioda forma un serveris iesniegšanu nepieņem
- **Admin** — saraksti rāda visus klientus un skaitītājus, kļūdas parādās toast, WhatsApp bloks ir tikai ar numuru, un e-pasts joslas labajā pusē saīsinās dinamiski

### v1.0.28

- **Drošības atjauninājumi** — `next` 16.2.12 (proxy bypass, SSRF, cache confusion, DoS labojumi), `mailparser` 3.9.14 (`linkify-it` DoS), `postcss` ≥ 8.5.18 (path traversal), `sharp` ≥ 0.35.0 (libvips CVE)
- **`gaxios` override ≥ 7.3.0** — `googleapis-common` pieprasa `gaxios` 7.1.3, kas caur `rimraf` → `glob` → `minimatch` ievelk ievainojamu `brace-expansion`; jaunākais `gaxios` šo ķēdi vairs nelieto
- **CI** — bloķējošais `npm audit` tagad pārbauda produkcijas atkarības (`--omit=dev`); pilnais audits paliek informatīvs, jo `brace-expansion` un `js-yaml` labojumi pārrauj ESLint `minimatch` ķēdi

### v1.0.27

- **WhatsApp Business** — admin iestatījumos jauns kanāls ar režīmiem `wa.me` saite vai Meta Cloud API, sūtītāja numura ID, write-only piekļuves tokens, paziņojumu numurs, veidne un rediģējams ziņas teksts; migrācija `018`
- **Rādījumu forma** — poga „Nosūtīt ar WhatsApp”: saites režīmā atver WhatsApp ar sagatavotu ziņu, API režīmā sūta caur `POST /api/public/whatsapp`
- **Paziņojumi** — pēc web iesnieguma WhatsApp ziņa tiek sūtīta paralēli e-pastam; adminā poga „Sūtīt testa ziņu” (`POST /api/admin/settings/whatsapp-test`)

### v1.0.26

- **Admin klienti** — labota jauna klienta izveide, kad `publicToken` bija tukša virkne un API validācija to noraidīja

### v1.0.25

- **Klienta rādījumu saite** — katram klientam unikāls `/r/{public_token}` URL ar to pašu rādījumu formu; admin klientu tabulā pogas atvērt saiti jaunā cilnē un kopēt to starpliktuvē; migrācija `017`
- **Public submit UX** — noņemts Google Sheet sinhronizācijas progress bloks no rādījumu formas; iesniegšanas laikā paliek tikai pogas loading stāvoklis

### v1.0.23

- **Public production fix** — `CSP` pielāgots tā, lai Next.js publiskās lapas hidrācija netiek nobloķēta; produkcijā atkal strādā klienta meklēšana, FAQ klikšķi un citas publiskās UI interakcijas

### v1.0.22

- **Admin FAQ teksts** — `/admin` iestatījumos pievienots rediģējams SMS/WhatsApp/e-pasta rādījumu paraugs no `contact_settings.reading_submission_template`; publiskais FAQ lieto šo vērtību
- **Performance** — `proxy.ts` darbojas tikai admin ceļiem, admin `GET` endpointi vairs nelādē pilnu state, un submissions mēneša skatam pievienota optimizēta DB indeksa migrācija `016`
- **Server/runtime** — publiskais submit pabeidz atbildi ātrāk, pārvietojot sekmīgo audit log un paziņojuma e-pastu ārpus kritiskā request ceļa; Google/IMAP route handleriem skaidri norādīts Node runtime

### v1.0.21

- **Public submit UX** — arī „Rādījumi jau iesniegti” blokā pievienots 5 sekunžu countdown un automātiska atgriešanās uz sākuma lapu

### v1.0.20

- **Public submit UX + Google Sheets** — rādījumu iesniegšanai pievienots skaidrs progress stāvoklis kritiskajai Google Sheet sinhronizācijai
- **Admin performance** — submissions ielāde ierobežota pa mēnešiem, e-pasta fetch/import sadalīts mazākos batch darbos, un public lookup saņem trigram indeksus
- **Drošība** — admin-bound CSRF tokens, production CSP bez inline skriptiem, strukturēti public submit audit eventi un atkārtoti atjaunots `security-check.md`

### v1.0.19

- **Google Sheets** — web rādījumu iesniegums tagad ir veiksmīgs tikai pēc Google Sheet atjaunošanas; ja sinhronizācija neizdodas, DB ieraksts tiek atcelts un kļūda ir redzama uzreiz

### v1.0.18

- **Google Sheets** — web iesniegumi sinhronizējas ar validēto klienta/skaitītāju snapshotu un automātiski mēģina vēlreiz pēc īslaicīgas Google API kļūmes

### v1.0.17

- **Google Sheets OAuth** — mēneša failu izveide ar lietotāja OAuth refresh token, lai faili nonāk lietotāja Drive kvotā/mapē; service account paliek kā fallback ar skaidru kvotas kļūdu
- **Setup** — production ENV dokumentēti `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN` un Drive mapes prasības

### v1.0.16

- **Google Sheets** — automātiski mēneša Spreadsheet faili rādījumiem; viena rinda uz klientu, e-pasta merge atjaunina esošo rindu; admin poga manuāli atjauno izvēlēto mēnesi; migrācija `013`
- **Setup** — `googleapis`, Google service account ENV un `google_sheet_months` pārbaude Supabase testā

### v1.0.15

- **Deploy** — noņemts `vercel.json` cron (Vercel kļūdas); e-pasta ievākšana adminā vai caur ārēju scheduler uz `/api/cron/fetch-emails`

### v1.0.14

- **FAQ** — tālruņa numuri, SMS, WhatsApp un e-pasta adrese atbildēs treknrakstā (`faq-items.ts`, `faq-accordion.tsx`)

### v1.0.13

- **E-pasta rādījumi** — IMAP tikai nelasītie; pēc ievākšanas atzīmē kā izlasītus; parsētājs Limbažu formātiem (t.sk. `1234=155-123`); piesaiste skaitītājiem pēc iepriekšējā rādījuma
- **Automātisks imports** — veiksmīgi parsēti e-pasti nonāk `readings_submissions` (apvienošana, ja mēnesis jau ir); admin birka „Pievienots nodotajiem rādījumiem”; migrācija `012`
- **Admin e-pasts** — IMAP parole un serveris Iestatījumos (`011`); cilne ar ievākšanu, pārparsēšanu un dzēšanu; stundas cron

### v1.0.12

- **CI/CD** — A variants: noņemts `vercel.json` auto-deploy bloķējums un GitHub `deploy-vercel`; production caur Vercel Git + **Deployment Protection** (obligātie checks: `gitleaks`, `npm-audit`, `smoke`)

### v1.0.11

- **CI/CD** — viens `ci.yml`: pārbaudes (`gitleaks`, `npm-audit`, `smoke`) → `ci-passed` → `deploy-vercel` tikai uz `main`; `vercel.json` atslēdz auto-deploy uz `main`

### v1.0.10

- **Sākums** — rādījumu formas atpakaļ pogas ar tekstu **„Atpakaļ”** (bez tooltip); t.sk. „nav skaitītāju” ekrāns

### v1.0.9

- **Patēriņš** — `baseline_reading` (`009`); iesniegumos saglabāts iepriekšējais rādījums; admin „Iesnieguši” rāda patēriņu pret skaitītāja rādījumu
- **Skaitītājs** — lauks „Skaitītāja rādījums uz skaitītāja” (admin modālis + publiskā forma); repozitorijs strādā arī pirms migrācijas `009`
- **UI** — FAQ kartītes bez ārējā fona; rādījumu apstiprinājuma/„jau iesniegti” pogas ar tekstu un **Nr.** boldā; admin „Iziet” bez border

### v1.0.8

- **Drošība** — viss `security-check.md` HIGH/MEDIUM/LOW (CSRF, zod, rate limit, headers, audit log, CI smoke); atzīme **8.5/10**
- **Publiskā meklēšana** — `GET /api/public/lookup`; signed `submissionToken`; SMTP paziņojums pēc web iesniegšanas
- **Demo noņemts** — publiskā `/` no DB; `readings_submissions`; `email_password` → ENV
- **Migrācija `008`** — submissions, audit log, noņemta `email_password` kolonna

### v1.0.7

- **Klienta numurs** — noņemts `K-` prefikss demo datos, placeholderos, FAQ un admin formās; migrācija `007`

### v1.0.6

- **FAQ** — tālrunis, SMS, WhatsApp un e-pasts no `contact_settings`; kopēšanas bloki SMS/WhatsApp/e-pastam (ne zvanīšanai)
- **Sākums** — `loadContactSettings()` serverī; noņemts demo padoms zem meklēšanas lauka; `ActionButton` uz „Turpināt”
- **Admin** — tukšām tabulām `TableEmptyRow`; iestatījumu „Saglabāt” labajā pusē

### v1.0.5

- **Modāļi** — kājas labajā; secība Atcelt → Noņemt → Saglabāt; noņemšanai sarkanīgs `dangerButtonClassName`
- **Tooltip** — tabulas pogas tooltip vairs nepaliek virs modāļa; klikšķī paslēpjas
- **Sākums** — „Turpināt” un „Iesniegt rādījumus” ar tekstu blakus ikonai (bez tooltip)

### v1.0.4

- **Formu lauki** — `IconInput`, `PasswordInput`, `IconSelect` visur; placeholderi un ikonas; parole ar rādīt/paslēpt
- **DB** — PostgREST keša pārlāde pēc `db:migrate`; `npm run db:reload-schema`
- **Admin UI** — iestatījumu „E-pasta parole”; „Noņemt adresi” ar X ikonu

### v1.0.3

- **Admin DB** — `contact_settings`, `clients`, `meters` tabulas + demo seed (`005`, `006`); API `/api/admin/*`
- **Admin frontend** — `AdminDataProvider`, settings/clients/meters saglabāšana uz Supabase; publiskais `/` paliek demo atmiņā
- **Cursor rule** — `db-migrate-after-sql.mdc` ar `alwaysApply: true`

### v1.0.2

- **Sākums** — klienta meklēšana, rādījumu forma, FAQ (demo dati); FAQ accordion ikonas izmēra labojums
- **Admin** (`/admin`) — klienti, skaitītāji, iesniegumi, iestatījumi; modāļi, dzēšanas/noņemšanas apstiprinājumi, kompakta skaitītāju tabula
- **Supabase** — `.env.local` setup, `db:migrate` / `db:test`; publisks GitHub repozitorijs
- **Cursor rules** — `admin-demo-ui`, README update un GitHub push workflow (LV)

### v1.0.1

**README sync**

- Documented `app_settings` (`app_name`), home status checks, CSP, session cookie pruning
- Added `PORT` env, `db:test` scope, **Extending the starter** section
- Project structure: `proxy.ts`, `next.config.ts`, settings types/repository

### v1.0.0

**Initial starter**

- Next.js 16 + React 19 + TypeScript + Tailwind 4
- Supabase Auth (Google OAuth), SSR clients, session proxy, cookie cleanup
- Migration runner (`schema_migrations`), initial `app_settings` table
- Protected layout, login gate, home status page
- Vercel-ready CSP headers and deployment docs
