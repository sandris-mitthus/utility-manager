import { getAppSettings } from "@/app/lib/settings/repository";
import { isContactEmailTransportConfigured } from "@/app/lib/utility/email-password";
import { formatReading } from "@/app/lib/utility/helpers";
import { getResendCredentials } from "@/app/lib/utility/integrations";
import { loadContactEmailCredentials } from "@/app/lib/utility/contact-settings-credentials";

type SubmissionNotificationInput = {
  to: string;
  clientNumber: string;
  address: string;
  month: string;
  readings: Record<string, { meterNumber: string; value: number }>;
};

function getSmtpPort(): number {
  const raw = process.env.CONTACT_SMTP_PORT?.trim();
  const parsed = raw ? Number(raw) : 587;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 587;
}

function getSmtpUser(fallbackEmail: string): string {
  return process.env.CONTACT_SMTP_USER?.trim() || fallbackEmail;
}

export { isContactEmailTransportConfigured };

function notificationText(input: SubmissionNotificationInput): { subject: string; text: string } {
  const lines = Object.values(input.readings).map(
    (item) => `${item.meterNumber}: ${formatReading(item.value)}`,
  );
  return {
    subject: `Rādījumi iesniegti — ${input.clientNumber} (${input.month})`,
    text: [
      `Klienta numurs: ${input.clientNumber}`,
      `Adrese: ${input.address}`,
      `Mēnesis: ${input.month}`,
      "",
      ...lines,
    ].join("\n"),
  };
}

type ResendCredentials = { fromEmail: string; apiKey: string; replyToEmail: string };

type ResendAttachment = {
  filename: string;
  content: string;
};

type ResendMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: ResendAttachment[];
  replyTo?: string;
  /** Resend 24 stundas nesūta otru vēstuli ar to pašu atslēgu. */
  idempotencyKey?: string;
};

export type EmailAttachment = {
  filename: string;
  content: string;
  contentType?: string;
};

function formatClientFrom(fromEmail: string, appName: string): string {
  const trimmed = fromEmail.trim();
  const name = appName.trim() || "Utility Manager";
  const named = trimmed.match(/^(.*)<([^>]+)>$/);
  if (named) {
    const display = named[1].trim();
    const email = named[2].trim();
    if (!display || display === "Utility Manager") {
      return `${name} <${email}>`;
    }
    return trimmed;
  }

  if (!trimmed || trimmed.includes(" ")) {
    return trimmed;
  }

  return `${name} <${trimmed}>`;
}

async function resolveFromAddress(fromEmail: string): Promise<string> {
  const { appName } = await getAppSettings();
  return formatClientFrom(fromEmail, appName);
}

export class ResendRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ResendRequestError";
    this.status = status;
  }
}

async function postResendEmail(credentials: ResendCredentials, message: ResendMessage): Promise<void> {
  const replyTo = message.replyTo || credentials.replyToEmail;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "Content-Type": "application/json",
      ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: credentials.fromEmail,
      to: message.to,
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.attachments?.length ? { attachments: message.attachments } : {}),
    }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    const detail = payload?.message?.trim().slice(0, 300);
    throw new ResendRequestError(detail || "Resend neizdevās nosūtīt e-pastu.", response.status);
  }
}

async function sendWithResend(
  input: SubmissionNotificationInput,
  credentials: ResendCredentials,
): Promise<void> {
  const message = notificationText(input);
  await postResendEmail(
    { ...credentials, fromEmail: await resolveFromAddress(credentials.fromEmail) },
    {
      to: input.to,
      subject: message.subject,
      text: message.text,
    },
  );
}

export async function sendResendEmail(message: ResendMessage): Promise<void> {
  const credentials = await getResendCredentials();
  if (!credentials) {
    throw new Error("Resend nav ieslēgts. Ieslēdziet to sadaļā Integrācijas.");
  }

  await postResendEmail(
    { ...credentials, fromEmail: await resolveFromAddress(credentials.fromEmail) },
    message,
  );
}

export async function sendSubmissionNotificationEmail(
  input: SubmissionNotificationInput,
): Promise<void> {
  const resend = await getResendCredentials().catch(() => null);
  if (resend) {
    await sendWithResend(input, resend);
    return;
  }

  const host = process.env.CONTACT_SMTP_HOST?.trim();
  if (!host) {
    return;
  }

  let password = process.env.CONTACT_EMAIL_PASSWORD?.trim() || "";
  if (!password) {
    try {
      const credentials = await loadContactEmailCredentials();
      password = credentials.password ?? "";
    } catch {
      return;
    }
  }

  if (!password) {
    return;
  }

  const { createTransport } = await import("nodemailer");
  const transport = createTransport({
    host,
    port: getSmtpPort(),
    secure: getSmtpPort() === 465,
    auth: {
      user: getSmtpUser(input.to),
      pass: password,
    },
  });

  const message = notificationText(input);
  await transport.sendMail({
    from: getSmtpUser(input.to),
    to: input.to,
    subject: message.subject,
    text: message.text,
  });
}

export async function sendEmailWithAttachments(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments: EmailAttachment[];
}): Promise<void> {
  const resend = await getResendCredentials().catch(() => null);
  if (resend) {
    await postResendEmail(
      { ...resend, fromEmail: await resolveFromAddress(resend.fromEmail) },
      {
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
        attachments: input.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: Buffer.from(attachment.content, "utf8").toString("base64"),
        })),
      },
    );
    return;
  }

  const host = process.env.CONTACT_SMTP_HOST?.trim();
  if (!host) {
    throw new Error("E-pasta sūtīšana nav konfigurēta. Ieslēdziet Resend vai SMTP.");
  }

  let password = process.env.CONTACT_EMAIL_PASSWORD?.trim() || "";
  let fromEmail = process.env.CONTACT_SMTP_USER?.trim() || "";
  if (!password || !fromEmail) {
    const credentials = await loadContactEmailCredentials();
    password = password || credentials.password || "";
    fromEmail = fromEmail || credentials.email;
  }

  if (!password || !fromEmail) {
    throw new Error("E-pasta sūtīšana nav konfigurēta. Ieslēdziet Resend vai SMTP.");
  }

  const { createTransport } = await import("nodemailer");
  const transport = createTransport({
    host,
    port: getSmtpPort(),
    secure: getSmtpPort() === 465,
    auth: {
      user: getSmtpUser(fromEmail),
      pass: password,
    },
  });

  await transport.sendMail({
    from: fromEmail,
    to: input.to,
    subject: input.subject,
    text: input.text,
    ...(input.html ? { html: input.html } : {}),
    attachments: input.attachments.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content,
      contentType: attachment.contentType || "text/csv; charset=utf-8",
    })),
  });
}
