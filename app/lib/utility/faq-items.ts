import { createElement, Fragment, type ReactNode } from "react";
import type { FaqItem } from "@/app/components/faq-accordion";
import { readingWindowHint } from "@/app/lib/utility/reading-window";
import type { FaqRecord, PublicContactSettings } from "@/app/lib/utility/types";

export const READING_SUBMISSION_TEMPLATE = `Klienta numurs: KLIENTA NUMURS
Aukstais ūdens: AUKSTA ŪDENS RĀDĪJUMI
Karstais ūdens: KARSTA ŪDENS RĀDĪJUMI
Kanalizācija: KANALIZĀCIJAS RĀDĪJUMI`;

function trimmed(value: string) {
  return value.trim();
}

function boldContact(value: string): ReactNode {
  return createElement("strong", { className: "font-semibold text-zinc-900" }, value);
}

function contactAnswer(before: string, contact: string, after: string): ReactNode {
  return createElement(Fragment, null, before, boldContact(contact), after);
}

export function buildFaqItems(settings: PublicContactSettings): FaqItem[] {
  const phoneNumber = trimmed(settings.phoneNumber);
  const smsNumber = trimmed(settings.smsNumber);
  const whatsappNumber = trimmed(settings.whatsappNumber);
  const email = trimmed(settings.email);
  const readingSubmissionTemplate =
    trimmed(settings.readingSubmissionTemplate) || READING_SUBMISSION_TEMPLATE;

  const items: FaqItem[] = [
    {
      id: "where-client-number",
      question: "Kur atrodams klienta numurs?",
      answer: "Klienta numurs parasti ir norādīts rēķinā.",
    },
    {
      id: "use-address",
      question: "Vai var meklēt pēc adreses?",
      answer: "Nē. Ievadiet klienta numuru tā, kā tas norādīts rēķinā, piemēram, 01012A.",
    },
    {
      id: "phone-call",
      question: "Uz kādu numuru jāzvana, lai iesniegtu rādījumus?",
      answer: phoneNumber
        ? contactAnswer(
            "Zvaniet uz ",
            phoneNumber,
            ". Operatori pieņems rādījumus pa tālruni.",
          )
        : "Tālruņa numurs vēl nav norādīts. Sazinieties ar administratoru.",
    },
    {
      id: "sms",
      question: "Uz kādu numuru varu sūtīt SMS, lai nodotu rādījumus?",
      answer: smsNumber
        ? contactAnswer(
            "Sūtiet SMS uz ",
            smsNumber,
            ". Ziņojumā norādiet klienta numuru un skaitītāju rādījumus. Zemāk ir teksts, ko varat nokopēt un aizpildīt.",
          )
        : "SMS numurs vēl nav norādīts. Sazinieties ar administratoru.",
      copyTemplate: smsNumber ? readingSubmissionTemplate : undefined,
      copyLabel: "Ieteicamais SMS teksts",
    },
    {
      id: "whatsapp",
      question: "Uz kādu numuru WhatsApp varu sūtīt rādījumus?",
      answer: whatsappNumber
        ? contactAnswer(
            "WhatsApp ziņas sūtiet uz ",
            whatsappNumber,
            ". Pievienojiet klienta numuru un skaitītāju rādījumus. Zemāk ir teksts, ko varat nokopēt un aizpildīt.",
          )
        : "WhatsApp numurs vēl nav norādīts. Sazinieties ar administratoru.",
      copyTemplate: whatsappNumber ? readingSubmissionTemplate : undefined,
      copyLabel: "Ieteicamais WhatsApp teksts",
    },
    {
      id: "email",
      question: "Uz kādu e-pastu jāsūta e-pasts, lai iesniegtu rādījumus?",
      answer: email
        ? contactAnswer(
            "Rādījumus var iesniegt e-pastā: ",
            email,
            ". Zemāk ir teksts, ko varat nokopēt un aizpildīt ar saviem rādījumiem.",
          )
        : "E-pasta adrese vēl nav norādīta. Sazinieties ar administratoru.",
      copyTemplate: email ? readingSubmissionTemplate : undefined,
      copyLabel: "Ieteicamais e-pasta teksts",
    },
    {
      id: "not-found",
      question: "Ko darīt, ja dati netiek atrasti?",
      answer:
        "Pārbaudiet pareizrakstību un vai nav lieku atstarpju. Ja meklēšana joprojām neizdodas, sazinieties ar klientu apkalpošanu.",
    },
  ];

  if (settings.readingWindowDays > 0) {
    items.unshift({
      id: "reading-window",
      question: "Kad var nodot rādījumus?",
      answer: readingWindowHint(settings.readingWindowDays),
    });
  }

  return items;
}

const FAQ_TOKEN = /\{(phone|sms|whatsapp|email|periods)\}/g;

const MISSING_CONTACT_ANSWER = {
  phone: "Tālruņa numurs vēl nav norādīts. Sazinieties ar administratoru.",
  sms: "SMS numurs vēl nav norādīts. Sazinieties ar administratoru.",
  whatsapp: "WhatsApp numurs vēl nav norādīts. Sazinieties ar administratoru.",
  email: "E-pasta adrese vēl nav norādīta. Sazinieties ar administratoru.",
} as const;

function missingContactAnswer(answer: string, settings: PublicContactSettings): string | null {
  const values = {
    phone: trimmed(settings.phoneNumber),
    sms: trimmed(settings.smsNumber),
    whatsapp: trimmed(settings.whatsappNumber),
    email: trimmed(settings.email),
  };

  for (const key of Object.keys(values) as Array<keyof typeof values>) {
    if (answer.includes(`{${key}}`) && !values[key]) {
      return MISSING_CONTACT_ANSWER[key];
    }
  }

  return null;
}

function renderFaqAnswer(answer: string, settings: PublicContactSettings): ReactNode {
  const phone = trimmed(settings.phoneNumber);
  const sms = trimmed(settings.smsNumber);
  const whatsapp = trimmed(settings.whatsappNumber);
  const email = trimmed(settings.email);
  const values = {
    phone: phone || "vēl nav norādīts",
    sms: sms || "vēl nav norādīts",
    whatsapp: whatsapp || "vēl nav norādīts",
    email: email || "vēl nav norādīta",
    periods: readingWindowHint(settings.readingWindowDays),
  };
  const filled = {
    phone: Boolean(phone),
    sms: Boolean(sms),
    whatsapp: Boolean(whatsapp),
    email: Boolean(email),
    periods: false,
  };

  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of answer.matchAll(FAQ_TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push(answer.slice(last, index));
    }

    const key = match[1] as keyof typeof values;
    const text = values[key];
    parts.push(
      filled[key]
        ? createElement(
            "strong",
            { key: `${index}-${key}`, className: "font-semibold text-zinc-900" },
            text,
          )
        : text,
    );
    last = index + match[0].length;
  }

  if (last < answer.length) {
    parts.push(answer.slice(last));
  }

  return parts.length === 1 && typeof parts[0] === "string"
    ? parts[0]
    : createElement(Fragment, null, ...parts);
}

export function renderStoredFaqItems(
  items: FaqRecord[],
  settings: PublicContactSettings,
): FaqItem[] {
  const readingSubmissionTemplate =
    trimmed(settings.readingSubmissionTemplate) || READING_SUBMISSION_TEMPLATE;

  return items
    .filter((item) => !item.hidden && item.question.trim() && item.answer.trim())
    .map((item) => {
      const missingContact = missingContactAnswer(item.answer, settings);
      const showCopy = item.showCopy && !missingContact;
      return {
        id: item.id,
        question: item.question.trim(),
        answer: missingContact ?? renderFaqAnswer(item.answer, settings),
        copyTemplate: showCopy ? readingSubmissionTemplate : undefined,
        copyLabel: showCopy ? "Ieteicamais teksts" : undefined,
      };
    });
}
