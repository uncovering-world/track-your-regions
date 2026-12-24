# Email Setup

This document covers email infrastructure for Track Your Regions. A person who signs up with an email address gets a letter whose link leads to choosing a name and a password, and one who forgot the password gets a letter whose link leads to choosing another (`docs/tech/authentication.md` § Signing Up, § A Forgotten Password).

## Development

**No setup needed.** When SMTP is not configured, emails are printed to the backend console:

```
📧 SIGN-UP EMAIL (dev mode)
Finish signing up
…
http://localhost:5173/verify-email#token=abc123...
```

Copy the link from the terminal and paste it into your browser.

## Production Setup

A production server does not start without `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` (`collectEnvIssues` in `backend/src/config/validateEnv.ts`): the console stand-in would print each one-time link into the log, and on a server that sends nothing no one could sign up with an email address or replace a forgotten password.

### Option 1: Resend (Recommended)

[Resend](https://resend.com) offers a generous free tier (100 emails/day) and excellent deliverability.

1. Sign up at [resend.com](https://resend.com)
2. Add your domain → Resend gives you DNS records to add
3. Add the DNS records in your DNS provider (Cloudflare, etc.)
4. Create an API key
5. Set environment variables:

```bash
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USER=resend
SMTP_PASS=re_XXXXXXXXXXXX  # Your Resend API key
EMAIL_FROM=noreply@yourdomain.com
```

### Option 2: SendGrid

1. Sign up at [sendgrid.com](https://sendgrid.com)
2. Verify your sender domain
3. Create an API key with "Mail Send" permission
4. Set environment variables:

```bash
SMTP_HOST=smtp.sendgrid.net
SMTP_PORT=587
SMTP_USER=apikey
SMTP_PASS=SG.XXXXXXXXXXXX  # Your SendGrid API key
EMAIL_FROM=noreply@yourdomain.com
```

### Option 3: Any SMTP Provider

Any SMTP-capable email provider works (Mailgun, Postmark, Amazon SES, etc.):

```bash
SMTP_HOST=smtp.yourprovider.com
SMTP_PORT=587    # or 465 for SSL
SMTP_USER=your-username
SMTP_PASS=your-password
EMAIL_FROM=noreply@yourdomain.com
```

## DNS Records

For production email deliverability, configure these DNS records:

| Record | Type | Purpose |
|--------|------|---------|
| **SPF** | TXT | Tells receiving servers which IPs can send email for your domain |
| **DKIM** | TXT | Cryptographic signature proving the email wasn't tampered with |
| **DMARC** | TXT | Policy for handling emails that fail SPF/DKIM checks |

Your email provider will give you the exact records to add. In Cloudflare:
1. Go to DNS → Records
2. Add each TXT record provided by your email service
3. Wait for DNS propagation (usually minutes, sometimes up to 48h)

## Environment Variables Reference

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SMTP_HOST` | Production only | — | SMTP server hostname |
| `SMTP_PORT` | No | `587` | SMTP port (587 for STARTTLS, 465 for SSL) |
| `SMTP_USER` | Production only | — | SMTP authentication username |
| `SMTP_PASS` | Production only | — | SMTP authentication password or API key |
| `EMAIL_FROM` | No | `noreply@localhost` | Sender email address |
| `FRONTEND_URL` | No | `http://localhost:5173` | Used to construct the links in the letters |

## The letters

All are sent by `backend/src/services/emailService.ts`, as text and as HTML, and the console prints them where no SMTP is set.

| Letter | Sent to | Its link |
|---|---|---|
| `sendSignUpEmail` | An address somebody asked to sign up with, which has no account (#3408) | Leads to choosing a name and a password. It works for 24 hours, until one of the address's links is used |
| `sendAccountExistsEmail` | An address somebody asked to sign up with, which has an account already | The home page: it acts on nothing |
| `sendPasswordResetEmail` | An address somebody asked for a new password with, whose account has a password (#640) | Leads to choosing another. It works for 1 hour, until the account's password changes |
| `sendNoPasswordEmail` | The same, where the account signs in with Google or Apple, which the letter names | The home page: it acts on nothing |
| `sendNoAccountEmail` | The same, where the address has no account | The home page: it acts on nothing |
| `sendDeletionEmail` | A person who asked for their account to be deleted (#1176), with the day it is erased and how to keep it | The home page: it acts on nothing |

The sign-up's letters and the forgotten password's are why both forms answer the same for every address. Which one was sent is told in the mailbox alone, and each request sends one.

## Troubleshooting

### Emails landing in spam
- Ensure SPF, DKIM, and DMARC DNS records are configured
- Use a reputable email provider (Resend, SendGrid)
- Avoid sending from free email domains (gmail.com, etc.)

### Connection refused
- Check `SMTP_HOST` and `SMTP_PORT` are correct
- Verify your server can reach the SMTP host (firewall rules)
- Try port 465 with SSL if 587 with STARTTLS fails

### Authentication errors
- Double-check `SMTP_USER` and `SMTP_PASS`
- For Resend: user is literally `resend`, pass is the API key
- For SendGrid: user is literally `apikey`, pass is the API key

### No emails in development
- Check the backend console output — emails are printed there
- Ensure the backend is running (`npm run dev:backend`)
