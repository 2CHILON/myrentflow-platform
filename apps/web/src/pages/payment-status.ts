import type { Payment } from '../api/types';
import type { Tone } from '../components/badge';

/** What each payment status means, in words for the tenant and for staff. */
export const paymentStatus: Record<
  Payment['status'],
  { label: string; tone: Tone; explanation: string; forStaff: string }
> = {
  pending: {
    label: 'Waiting for the PIN',
    tone: 'warn',
    explanation: 'Look at your phone and enter your M-Pesa PIN. This page updates by itself.',
    forStaff: 'The tenant got a request on their phone. This page updates by itself.',
  },
  unconfirmed: {
    label: 'Checking with M-Pesa',
    tone: 'warn',
    explanation:
      'M-Pesa has not answered yet, and we keep asking. If you entered your PIN, do not pay again.',
    forStaff: 'M-Pesa has not answered yet. MyRentFlow keeps asking for 24 hours.',
  },
  confirmed: {
    label: 'Paid',
    tone: 'good',
    explanation: 'Thank you. This is your receipt.',
    forStaff: 'The tenant has this receipt too.',
  },
  failed: {
    label: 'Not paid',
    tone: 'bad',
    explanation: 'This payment did not go through.',
    forStaff: 'This payment did not go through.',
  },
  reported: {
    label: 'Waiting for confirmation',
    tone: 'warn',
    explanation:
      'We told your landlord or caretaker. The bill stays open until they find the payment.',
    forStaff: 'The tenant says this was paid. The bill stays open until you confirm it.',
  },
  rejected: {
    label: 'Not found',
    tone: 'bad',
    explanation: 'Your landlord or caretaker could not find this payment. Check the code.',
    forStaff: 'The money was not found, and the tenant has been told.',
  },
  reversed: {
    label: 'Cancelled',
    tone: 'bad',
    explanation: 'This payment was confirmed by mistake. The bills it had paid are open again.',
    forStaff: 'This was confirmed by mistake. The bills it had paid are open again.',
  },
  reversal: {
    label: 'Correction',
    tone: 'neutral',
    explanation: 'This entry cancels an earlier payment that was confirmed by mistake.',
    forStaff: 'This entry cancels an earlier payment that was confirmed by mistake.',
  },
};
