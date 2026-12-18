import { env, isProd } from "./env";

export interface Email { to: string; subject: string; text: string; html: string }

export const emailConfigured = () => !!env().SMTP_HOST;

/**
 * Email checks (confirm email, reset by email) are on when emails can actually be sent.
 * On your own computer they are always on (links are shown on screen). On the live site they
 * stay off until SMTP settings are added, so nobody gets stuck waiting for an email that never comes.
 */
export const emailChecksOn = () => emailConfigured() || !isProd();

/**
 * Sends an email through SMTP. Returns true when it was handed to the mail server.
 * Without SMTP settings nothing is sent (locally the caller shows the link on screen instead).
 */
export async function sendEmail(m: Email): Promise<boolean> {
  const e = env();
  if (!e.SMTP_HOST) {
    if (!isProd()) console.info(`[email not sent: SMTP not set] to=${m.to} subject="${m.subject}"\n${m.text}`);
    else console.error("Email not sent: SMTP_HOST is not set");
    return false;
  }
  try {
    const nodemailer = (await import("nodemailer")).default;
    const t = nodemailer.createTransport({
      host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_PORT === 465,
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
    });
    await t.sendMail({ from: e.EMAIL_FROM || e.SMTP_USER, to: m.to, subject: m.subject, text: m.text, html: m.html });
    return true;
  } catch (err) {
    console.error("Email failed", m.subject, (err as Error).message);
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain, readable email with one button. */
function layout(heading: string, lines: string[], button?: { label: string; url: string }, footer?: string): Pick<Email, "text" | "html"> {
  const text = [heading, "", ...lines, ...(button ? ["", `${button.label}: ${button.url}`] : []), ...(footer ? ["", footer] : []), "", "LeadRadar"].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1a1a1a">
<h2 style="margin:0 0 16px">${esc(heading)}</h2>
${lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${esc(l)}</p>`).join("\n")}
${button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="background:#1f6f5c;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(button.label)}</a></p>
<p style="font-size:13px;color:#666;line-height:1.5">If the button doesn't work, copy this link into your browser:<br>${esc(button.url)}</p>` : ""}
${footer ? `<p style="font-size:13px;color:#666;line-height:1.5">${esc(footer)}</p>` : ""}
<p style="font-size:13px;color:#666">LeadRadar</p></div>`;
  return { text, html };
}

export const verifyEmailMessage = (to: string, url: string): Email => ({
  to, subject: "Confirm your email for LeadRadar",
  ...layout("Confirm your email", ["Thanks for signing up to LeadRadar. Please confirm this is your email address.", "The link works for 24 hours."],
    { label: "Confirm my email", url }, "If you didn't create a LeadRadar account, you can ignore this email."),
});

export const resetPasswordMessage = (to: string, url: string): Email => ({
  to, subject: "Reset your LeadRadar password",
  ...layout("Reset your password", ["Someone (hopefully you) asked to reset the password for this LeadRadar account.", "The link works for 1 hour and can be used once."],
    { label: "Choose a new password", url }, "If you didn't ask for this, ignore this email. Your password stays the same."),
});

export const passwordChangedMessage = (to: string): Email => ({
  to, subject: "Your LeadRadar password was changed",
  ...layout("Your password was changed", ["The password for your LeadRadar account was just changed, and other devices were signed out.",
    "If this wasn't you, use \"Forgot password\" on the login page right away to take your account back."]),
});
