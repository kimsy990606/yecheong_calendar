# Reservation System (Events + Registrations + Payment Code Matching)

This project is a simple Node.js + Express + EJS app backed by Supabase.

## Features
- Create events (optionally with a fee)
- Register for an event (name / generation / yesarang / phone)
- If an event has a fee: generate & store a pay code (e.g., A173)
- Admin registrations view:
  - Group by yesarang
  - Filter by yesarang (partial match, spaces ignored)
  - Upload bank transactions (CSV/XLSX) to mark matched pay codes as paid

## Local run
```bash
npm install
cp .env.example .env
# fill SUPABASE_URL / SUPABASE_KEY
npm start
```

Then open:
- User page: http://localhost:3000/
- Admin page: http://localhost:3000/admin

### Optional: protect /admin
Set `ADMIN_PASSWORD` in `.env`.
Browser will ask for Basic Auth.
- username: `admin`
- password: your `ADMIN_PASSWORD`

## Supabase setup

### Required columns / indexes
Run the SQL below in **Supabase SQL Editor**.

```sql
-- EVENTS
alter table public.events
  add column if not exists payment_required boolean not null default false;

alter table public.events
  add column if not exists fee_amount numeric not null default 0;

-- REGISTRATIONS
alter table public.registrations
  add column if not exists yesarang text;

alter table public.registrations
  add column if not exists yesarang_norm text;

alter table public.registrations
  add column if not exists phone text;

alter table public.registrations
  add column if not exists pay_code text;

alter table public.registrations
  add column if not exists paid boolean not null default false;

-- (Recommended) FK + cascade delete (idempotent)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'registrations_event_id_fkey'
  ) then
    alter table public.registrations
      add constraint registrations_event_id_fkey
      foreign key (event_id) references public.events(id)
      on delete cascade;
  end if;
end $$;

-- (Recommended) Pay code uniqueness within an event
create unique index if not exists registrations_event_pay_code_uniq
on public.registrations(event_id, pay_code)
where pay_code is not null;

-- (Recommended) Prevent duplicate registrations (pick one)
-- Option A: unique by event + phone
create unique index if not exists registrations_event_phone_uniq
on public.registrations(event_id, phone)
where phone is not null and phone <> '';

-- Speed up yesarang filtering
create index if not exists registrations_event_yesarang_norm_idx
on public.registrations(event_id, yesarang_norm);
```

### Backfill yesarang_norm for existing data
If you already have rows, run:

```sql
update public.registrations
set yesarang_norm = regexp_replace(lower(coalesce(yesarang,'')), '[^0-9a-z가-힣]', '', 'g')
where yesarang_norm is null or yesarang_norm = '';
```

### RLS (Row Level Security)
This app does not implement user auth.
- Easiest: **disable RLS** on `events` and `registrations` for a private/internal tool.
- Safer: keep RLS and use a server-only **service role key** in SUPABASE_KEY, and protect `/admin`.



## Deploy to Render (recommended)
This repo includes `render.yaml` and a Korean step-by-step guide.

1) Push this folder to GitHub (do **not** include `.env` or `node_modules`).
2) Render Dashboard → New → Web Service → select your repo.
3) Settings:
   - Build Command: `npm ci`
   - Start Command: `npm start`
4) Render Dashboard → Environment:
   - `SUPABASE_URL`
   - `SUPABASE_KEY`
   - (optional) `ADMIN_PASSWORD`

Guide: `docs/RENDER_DEPLOY_GUIDE_KO.md`
