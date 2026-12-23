-- Rename public/admin copy from "Klienta kods" to "Klienta numurs".
-- Historical migrations 020 and 025 stay unchanged.

update public.faq_items
set
  question = replace(
    replace(
      replace(
        replace(
          replace(question, 'Klienta kods', 'Klienta numurs'),
          'klienta kods',
          'klienta numurs'
        ),
        'klienta kodu',
        'klienta numuru'
      ),
      'klienta koda',
      'klienta numura'
    ),
    'KLIENTA KODS',
    'KLIENTA NUMURS'
  ),
  answer = replace(
    replace(
      replace(
        replace(
          replace(answer, 'Klienta kods', 'Klienta numurs'),
          'klienta kods',
          'klienta numurs'
        ),
        'klienta kodu',
        'klienta numuru'
      ),
      'klienta koda',
      'klienta numura'
    ),
    'KLIENTA KODS',
    'KLIENTA NUMURS'
  )
where question ilike '%klienta kod%'
   or answer ilike '%klienta kod%';

update public.contact_settings
set
  reading_submission_template = replace(
    replace(
      replace(reading_submission_template, 'Klienta kods:', 'Klienta numurs:'),
      'KLIENTA KODS',
      'KLIENTA NUMURS'
    ),
    'klienta kods:',
    'klienta numurs:'
  ),
  whatsapp_message_template = replace(
    replace(whatsapp_message_template, 'Klienta kods:', 'Klienta numurs:'),
    'klienta kods:',
    'klienta numurs:'
  );

alter table public.contact_settings
  alter column reading_submission_template set default 'Klienta numurs: KLIENTA NUMURS
Aukstais ūdens: AUKSTA ŪDENS RĀDĪJUMI
Karstais ūdens: KARSTA ŪDENS RĀDĪJUMI
Kanalizācija: KANALIZĀCIJAS RĀDĪJUMI';

alter table public.contact_settings
  alter column whatsapp_message_template set default 'Skaitītāju rādījumi
Klienta numurs: {client_number}
Adrese: {address}
Mēnesis: {month}
{readings}';
