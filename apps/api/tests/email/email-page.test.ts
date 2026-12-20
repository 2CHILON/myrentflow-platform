import { describe, expect, it } from 'vitest';
import { emailPage } from '../../src/lib/email-page.js';

const to = 'tom@example.com';

/** What a reader sees: no tags, no hidden preview line, single spaces. */
const visible = (html: string) =>
  html
    .replace(/<head>.*<\/head>/s, '')
    .replace(/<div style="display:none.*?<\/div>/s, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

describe('emailPage', () => {
  it('shows the code once, alone in its own box, so it is easy to copy', () => {
    const html = emailPage({
      to,
      subject: 'Your login code',
      text: 'Your login code is 509150. It expires in 10 minutes.',
      code: '509150',
    });

    expect(html).toMatch(/<p [^>]*font-size:38px[^>]*>509150<\/p>/);
    expect(visible(html)).toContain('Your login code is 509150 It expires in 10 minutes.');
  });

  it('keeps the paragraphs of other emails and ends with who sent it', () => {
    const html = emailPage({ to, subject: 'Receipt', text: 'You paid KES 10000.\n\nThank you.' });

    expect(html).toMatch(/>You paid KES 10000\.<\/p>\s*<p [^>]*>Thank you\.<\/p>/);
    expect(visible(html)).toContain('Nairobi, Kenya');
  });

  it('never treats what people typed as HTML', () => {
    const html = emailPage({
      to,
      subject: '<b>Acme</b> & Sons invited you',
      text: '<a href="https://bad.example">Click here</a>',
    });

    expect(html).not.toMatch(/<a |<b>/);
    expect(html).toContain('&lt;b&gt;Acme&lt;/b&gt; &amp; Sons invited you');
  });
});
