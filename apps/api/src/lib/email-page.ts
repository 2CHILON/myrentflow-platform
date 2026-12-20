import type { Email } from './mailer.js';

/** Names and comments are typed by people, so they must never be read as HTML. */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(
      (part) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:#17211b">${escapeHtml(part).replaceAll('\n', '<br>')}</p>`,
    )
    .join('\n');
}

/** Large and without spaces between the digits, so that copying gives only the code. */
const codeBox = (code: string) =>
  `<p style="margin:8px 0 24px;padding:20px 8px;border-radius:12px;background:#e8f3ec;text-align:center;font-family:Consolas,Menlo,monospace;font-size:38px;line-height:44px;font-weight:700;letter-spacing:6px;color:#14532d">${escapeHtml(code)}</p>`;

/**
 * The designed version of an email. Mail apps ignore style sheets and much of
 * modern CSS, so it is an old-fashioned table with the styles on every element.
 * It has no images or links: those are often blocked, and people learn that a
 * real MyRentFlow email never asks them to click.
 */
export function emailPage({ subject, text, code }: Email): string {
  // "Your login code is 123456. It expires..." becomes: words, a big code, words.
  const [before = '', after = ''] = code ? text.split(code, 2) : [text];
  const body = code
    ? [paragraphs(before), codeBox(code), paragraphs(after.replace(/^\./, ''))].join('\n')
    : paragraphs(before);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f8f6">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(text.slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8f6">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td style="padding:20px 28px;border-radius:14px 14px 0 0;background:#14532d;font-size:20px;font-weight:700;color:#ffffff">MyRentFlow</td></tr>
<tr><td style="padding:28px 28px 12px;border:1px solid #d9e0db;border-top:0;border-radius:0 0 14px 14px;background:#ffffff">
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;color:#17211b">${escapeHtml(subject)}</h1>
${body}
</td></tr>
<tr><td align="center" style="padding:20px 28px;font-size:13px;line-height:20px;color:#56635b">
<strong>MyRentFlow</strong><br>
Rent, bills and repairs in one place<br>
Nairobi, Kenya<br><br>
This is an automatic email. We never ask for your password or M-Pesa PIN by email.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
