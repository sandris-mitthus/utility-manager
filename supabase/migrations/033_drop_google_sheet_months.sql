-- Google Sheets sync is removed; drop the unused month mapping table.

drop table if exists public.google_sheet_months;
