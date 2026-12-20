import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CodeField } from '../src/components/form';

async function pasteAfterCopying(copied: string) {
  const person = userEvent.setup(); // also gives the test a clipboard
  await navigator.clipboard.writeText(copied);
  render(<CodeField />);
  await person.click(screen.getByRole('button', { name: 'Paste' }));
}

const typed = () => screen.getByLabelText<HTMLInputElement>('6-digit code').value;

/** The clipboard answers a moment after the click. */
const expectProblem = () =>
  waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^No code found/));

describe('CodeField', () => {
  it.each([
    ['only the code', '818660'],
    ['the code with spaces around it', ' 818660\n'],
    ['the whole email', 'Your login code is 818660. It expires in 10 minutes.'],
  ])('fills in the code after copying %s', async (_what, copied) => {
    await pasteAfterCopying(copied);
    await waitFor(() => expect(typed()).toBe('818660'));
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it.each([
    ['something else was copied', 'Call me on 0712345678'],
    ['nothing was copied', ''],
  ])('says what to do when %s', async (_what, copied) => {
    await pasteAfterCopying(copied);
    await expectProblem();
    expect(typed()).toBe('');
  });

  it('says what to do when the browser may not read what was copied', async () => {
    const person = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'readText').mockRejectedValue(new Error('Not allowed'));
    render(<CodeField />);
    await person.click(screen.getByRole('button', { name: 'Paste' }));
    await expectProblem();
  });
});
