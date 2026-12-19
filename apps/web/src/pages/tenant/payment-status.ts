import type { Payment } from '../../api/types';
import type { Tone } from '../../components/badge';

/** What each payment status means for the tenant, in words. */
export const paymentStatus: Record<
  Payment['status'],
  { label: string; tone: Tone; explanation: string }
> = {
  pending: {
    label: 'Waiting for your PIN',
    tone: 'warn',
    explanation: 'Look at your phone and enter your M-Pesa PIN. This page updates by itself.',
  },
  unconfirmed: {
    label: 'Checking with M-Pesa',
    tone: 'warn',
    explanation:
      'M-Pesa has not answered yet, and we keep asking. If you entered your PIN, do not pay again.',
  },
  confirmed: { label: 'Paid', tone: 'good', explanation: 'Thank you. This is your receipt.' },
  failed: { label: 'Not paid', tone: 'bad', explanation: 'This payment did not go through.' },
  reported: {
    label: 'Waiting for confirmation',
    tone: 'warn',
    explanation:
      'We told your landlord or caretaker. The bill stays open until they find the payment.',
  },
  rejected: {
    label: 'Not found',
    tone: 'bad',
    explanation: 'Your landlord or caretaker could not find this payment. Check the code.',
  },
  reversed: {
    label: 'Cancelled',
    tone: 'bad',
    explanation: 'This payment was confirmed by mistake. The bills it had paid are open again.',
  },
  reversal: {
    label: 'Correction',
    tone: 'neutral',
    explanation: 'This entry cancels an earlier payment that was confirmed by mistake.',
  },
};
