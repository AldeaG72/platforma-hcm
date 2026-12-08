import "server-only";
import nodemailer from "nodemailer";
import { db } from "@/db/client";
import { devEmail } from "@/db/schema";

/**
 * The development mailbox (/dev/emails) replaces real sending when no SMTP server
 * is configured – in development, or in the end-to-end tests that run the
 * production build on localhost, or on an online TEST deployment with fictitious
 * data (TEST_MAILBOX=1; there only the platform administrator can open it).
 * Never on a deployment with real data.
 */
export function devMailboxEnabled(): boolean {
  if (process.env.SMTP_URL) return false;
  if (process.env.NODE_ENV !== "production") return true;
  if (testMailbox()) return true;
  return process.env.E2E_DEV_MAILBOX === "1" && /^http:\/\/localhost[:/]/.test(process.env.BETTER_AUTH_URL ?? "");
}

/** Online test deployment: the mailbox exists, but only for the platform administrator. */
export const testMailbox = () => process.env.TEST_MAILBOX === "1" && !process.env.SMTP_URL;

export type EmailMessage = { to: string; subject: string; html: string; text: string };

/**
 * Sends an email through SMTP when SMTP_URL is configured. Otherwise (development)
 * the message is stored in the development mailbox, visible at /dev/emails.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  if (devMailboxEnabled()) {
    await db.insert(devEmail).values(message);
    return;
  }
  const smtpUrl = process.env.SMTP_URL;
  if (!smtpUrl) throw new Error("SMTP_URL is required to send emails");
  const transport = nodemailer.createTransport(smtpUrl);
  await transport.sendMail({ from: process.env.EMAIL_FROM, ...message });
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Simple, plain email layout with one call-to-action link. */
export function actionEmail(opts: { greeting: string; lines: string[]; actionLabel: string; url: string; footer: string }) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#1f2937">
<p>${escape(opts.greeting)}</p>
${opts.lines.map((l) => `<p>${escape(l)}</p>`).join("\n")}
<p><a href="${escape(opts.url)}" style="display:inline-block;background:#1e3a5f;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escape(opts.actionLabel)}</a></p>
<p style="font-size:12px;color:#6b7280">Dacă butonul nu funcționează, copiați adresa: ${escape(opts.url)}</p>
<p style="font-size:12px;color:#6b7280">${escape(opts.footer)}</p>
</div>`;
  const text = [opts.greeting, "", ...opts.lines, "", `${opts.actionLabel}: ${opts.url}`, "", opts.footer].join("\n");
  return { html, text };
}
