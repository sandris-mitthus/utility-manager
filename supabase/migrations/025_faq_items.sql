-- Public FAQ items edited from /admin/faq. Landing page reads the visible rows.

create table if not exists public.faq_items (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null default '',
  sort_order integer not null default 0,
  hidden boolean not null default false,
  show_copy boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists faq_items_set_updated_at on public.faq_items;
create trigger faq_items_set_updated_at
  before update on public.faq_items
  for each row execute function public.set_updated_at();

alter table public.faq_items enable row level security;

drop policy if exists "faq_items deny client access" on public.faq_items;
create policy "faq_items deny client access"
on public.faq_items
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

insert into public.faq_items (id, question, answer, sort_order, hidden, show_copy)
select
  id::uuid,
  question,
  answer,
  sort_order::integer,
  hidden::boolean,
  show_copy::boolean
from (
  values
    (
      '11111111-1111-4111-8111-111111111101'::uuid,
      'Kad var nodot rādījumus?',
      '{periods}',
      0,
      false,
      false
    ),
    (
      '11111111-1111-4111-8111-111111111102'::uuid,
      'Kur atrodams klienta kods?',
      'Klienta kods parasti ir norādīts rēķinā.',
      1,
      false,
      false
    ),
    (
      '11111111-1111-4111-8111-111111111103'::uuid,
      'Vai var meklēt pēc adreses?',
      'Nē. Ievadiet klienta kodu tā, kā tas norādīts rēķinā, piemēram, 01012A.',
      2,
      false,
      false
    ),
    (
      '11111111-1111-4111-8111-111111111104'::uuid,
      'Uz kādu numuru jāzvana, lai iesniegtu rādījumus?',
      'Zvaniet uz {phone}. Operatori pieņems rādījumus pa tālruni.',
      3,
      false,
      false
    ),
    (
      '11111111-1111-4111-8111-111111111105'::uuid,
      'Uz kādu numuru varu sūtīt SMS, lai nodotu rādījumus?',
      'Sūtiet SMS uz {sms}. Ziņojumā norādiet klienta kodu un skaitītāju rādījumus. Zemāk ir teksts, ko varat nokopēt un aizpildīt.',
      4,
      false,
      true
    ),
    (
      '11111111-1111-4111-8111-111111111106'::uuid,
      'Uz kādu numuru WhatsApp varu sūtīt rādījumus?',
      'WhatsApp ziņas sūtiet uz {whatsapp}. Pievienojiet klienta kodu un skaitītāju rādījumus. Zemāk ir teksts, ko varat nokopēt un aizpildīt.',
      5,
      false,
      true
    ),
    (
      '11111111-1111-4111-8111-111111111107'::uuid,
      'Uz kādu e-pastu jāsūta e-pasts, lai iesniegtu rādījumus?',
      'Rādījumus var iesniegt e-pastā: {email}. Zemāk ir teksts, ko varat nokopēt un aizpildīt ar saviem rādījumiem.',
      6,
      false,
      true
    ),
    (
      '11111111-1111-4111-8111-111111111108'::uuid,
      'Ko darīt, ja dati netiek atrasti?',
      'Pārbaudiet pareizrakstību un vai nav lieku atstarpju. Ja meklēšana joprojām neizdodas, sazinieties ar klientu apkalpošanu.',
      7,
      false,
      false
    )
) as seed(id, question, answer, sort_order, hidden, show_copy)
where not exists (select 1 from public.faq_items);
