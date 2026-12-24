import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { inHours, PASSWORD_RESET_LINK_HOURS, SIGN_UP_LINK_HOURS, type AuthProvider } from '@tyr/shared/auth';

// =============================================================================
// Configuration
// =============================================================================

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587');
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const EMAIL_FROM = process.env.EMAIL_FROM || 'noreply@localhost';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

const isSmtpConfigured = SMTP_HOST && SMTP_USER && SMTP_PASS;

// =============================================================================
// Transport Setup
// =============================================================================

let transporter: Transporter;

if (isSmtpConfigured) {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
  console.log(`📧 Email transport: SMTP (${SMTP_HOST}:${SMTP_PORT})`);
} else {
  // Development fallback: log emails to console
  transporter = nodemailer.createTransport({
    jsonTransport: true,
  });
  console.log('📧 Email transport: console (no SMTP configured — emails will be printed to stdout)');
}

// =============================================================================
// Email Sending
// =============================================================================

interface Letter {
  /** What the console calls it where no mail service is set. */
  readonly name: string;
  readonly subject: string;
  readonly heading: string;
  /** The body, in this file's own words: it goes into the HTML as it stands, so it never holds what a person typed. */
  readonly paragraphs: readonly string[];
  /** `button` draws it as one, with the address under it to copy. */
  readonly link: { readonly label: string; readonly href: string; readonly button?: boolean };
}

function linkHtml({ label, href, button }: Letter['link']): string {
  if (!button) return `<p><a href="${href}" style="color: #1976d2;">${label}</a></p>`;
  return `<div style="text-align: center; margin: 32px 0;">
        <a href="${href}" style="background: #1976d2; color: #fff; padding: 12px 32px; border-radius: 6px; text-decoration: none; font-weight: 500; display: inline-block;">${label}</a>
      </div>
      <p style="color: #888; font-size: 13px; line-height: 1.5;">
        Or copy this link into your browser:<br>
        <a href="${href}" style="color: #1976d2; word-break: break-all;">${href}</a>
      </p>`;
}

/**
 * Sends a letter as text and as HTML, and rejects where it cannot be sent. In
 * development with no SMTP the letter is printed. A production server never
 * gets here without SMTP: `validateEnv` refuses to start it, since the console
 * would put a link with its one-time token into the log (SECURITY.md § Data
 * Classification).
 */
async function sendLetter(to: string, { name, subject, heading, paragraphs, link }: Letter): Promise<void> {
  const info = await transporter.sendMail({
    from: EMAIL_FROM,
    to,
    subject: `${subject} — Track Your Regions`,
    text: [heading, ...paragraphs, link.href].join('\n\n'),
    html: `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 16px;">
      <h2 style="color: #1a1a1a; margin-bottom: 16px;">${heading}</h2>
      ${paragraphs.map((paragraph) => `<p style="color: #4a4a4a; line-height: 1.5;">${paragraph}</p>`).join('\n      ')}
      ${linkHtml(link)}
    </div>
  `,
  });

  if (!isSmtpConfigured) {
    console.log(`\n📧 ${name} EMAIL (dev mode)\n${(JSON.parse(info.message) as { text: string }).text}\n`);
  }
}

const HOME = { label: 'Open Track Your Regions', href: FRONTEND_URL };

/**
 * Tell the person that their account was asked to be deleted, the day it is
 * erased, and how to keep it (#1176). It holds no link that acts: whoever asked
 * may be a stolen session's holder, and signing in is what tells the two apart.
 */
export async function sendDeletionEmail(to: string, erasedAfter: Date): Promise<void> {
  // A letter has no reader's locale or time zone, so the day is UTC's and says so.
  const day = `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(erasedAfter)} (UTC)`;
  await sendLetter(to, {
    name: 'ACCOUNT DELETION',
    subject: `Your account will be erased on ${day}`,
    heading: 'Your account will be erased',
    paragraphs: [
      'You asked us to delete your account. Nobody else can see your name there any more, and you are signed out everywhere.',
      `On ${day} we erase the account with your visits, trips and notes.`,
      'To keep it, sign in before that day and cancel the deletion.',
      'If you did not ask for this, sign in and cancel it. Then change your password, if you have one.',
    ],
    link: HOME,
  });
}

/** The letter to an address with no account (#3408): the link whose holder makes one. */
export async function sendSignUpEmail(to: string, token: string): Promise<void> {
  await sendLetter(to, {
    name: 'SIGN-UP',
    subject: 'Finish signing up',
    heading: 'Finish signing up',
    paragraphs: [
      'Somebody asked to sign up to Track Your Regions with this address. If it was you, open the link and choose your name and password.',
      `The link works for ${inHours(SIGN_UP_LINK_HOURS)}.`,
      'If it was not you, do nothing. There is no account with your address, and this letter makes none unless somebody opens its link.',
    ],
    link: { label: 'Create your account', href: `${FRONTEND_URL}/verify-email#token=${encodeURIComponent(token)}`, button: true },
  });
}

/**
 * The letter to an address that has an account already (#3408), waiting to be
 * erased or not. The sign-up form answers the same for both, so this is where
 * the person learns of it. It holds no link that acts.
 */
export async function sendAccountExistsEmail(to: string): Promise<void> {
  await sendLetter(to, {
    name: 'ACCOUNT EXISTS',
    subject: 'You already have an account',
    heading: 'You already have an account',
    paragraphs: [
      'Somebody asked to sign up to Track Your Regions with this address, which has an account already. Nothing has changed.',
      'If it was you, sign in the way you did before: with your password, or with Google or Apple.',
      'If it was not you, there is nothing to do.',
    ],
    link: HOME,
  });
}

/** The letter to a person who forgot the password of an account that has one (#640): the link whose holder chooses another. */
export async function sendPasswordResetEmail(to: string, token: string): Promise<void> {
  await sendLetter(to, {
    name: 'PASSWORD RESET',
    subject: 'Choose a new password',
    heading: 'Choose a new password',
    paragraphs: [
      'Somebody asked for a new password for your account at Track Your Regions. If it was you, open the link and choose one.',
      `The link works for ${inHours(PASSWORD_RESET_LINK_HOURS)}.`,
      'If it was not you, do nothing. Your password stays as it is unless somebody opens the link and chooses another.',
    ],
    link: { label: 'Choose a new password', href: `${FRONTEND_URL}/reset-password#token=${encodeURIComponent(token)}`, button: true },
  });
}

const PROVIDER_NAMES: Partial<Record<AuthProvider, string>> = { google: 'Google', apple: 'Apple' };

/**
 * The letter where a password was asked for and the account has none (#640),
 * since a provider signs its owner in. No password is offered, and the letter
 * holds no link that acts.
 */
export async function sendNoPasswordEmail(to: string, provider: AuthProvider | null): Promise<void> {
  const name = (provider && PROVIDER_NAMES[provider]) ?? 'Google or Apple';
  await sendLetter(to, {
    name: 'NO PASSWORD',
    subject: `You sign in with ${name}`,
    heading: `You sign in with ${name}`,
    paragraphs: [
      `Somebody asked for a new password for your account at Track Your Regions. The account has no password: you sign in to it with ${name}.`,
      `If it was you, open the site, press "Sign In" and choose ${name}.`,
      'If it was not you, there is nothing to do. Nothing has changed.',
    ],
    link: HOME,
  });
}

/** The letter where a password was asked for and no account has the address (#640): the form says nothing of it, and a person may have signed up with another. */
export async function sendNoAccountEmail(to: string): Promise<void> {
  await sendLetter(to, {
    name: 'NO ACCOUNT',
    subject: 'There is no account with this address',
    heading: 'There is no account with this address',
    paragraphs: [
      'Somebody asked for a new password at Track Your Regions with this address, and no account has it.',
      'If it was you, you may have signed up with another address. Ask again with that one, or sign up with this one.',
      'If it was not you, there is nothing to do.',
    ],
    link: HOME,
  });
}
