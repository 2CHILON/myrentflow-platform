import { hasPermission } from '@myrentflow/shared';
import { Navigate, useNavigate } from 'react-router';
import { api } from '../../api/client';
import type { Bills, Payment, PaymentOptions } from '../../api/types';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form } from '../../components/form';
import { formatMoney, today } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';

const MPESA_LIMIT = 250_000; // for one payment

export function PayPage() {
  const { current } = useWorkspace();
  // Someone who moved out settles what is left through the deposit.
  if (!current || !hasPermission(current.role, 'payment:create')) {
    return <Navigate to="/bills" replace />;
  }
  return (
    <>
      <PageTitle>Pay rent</PageTitle>
      <PayOptions />
    </>
  );
}

function PayOptions() {
  const options = useWorkspaceQuery<PaymentOptions>('/payments/options');
  const bills = useWorkspaceQuery<Bills>('/me/bills');
  if (options.isPending || bills.isPending) return <Loading />;
  if (options.isError || bills.isError) {
    const error = options.error ?? bills.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([options.refetch(), bills.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }

  const { owed, awaitingConfirmation } = bills.data;
  // What was reported already should not be paid twice.
  const toPay = Math.max(0, owed - awaitingConfirmation);
  return (
    <>
      <p>
        You owe <strong>{formatMoney(owed)}</strong>. You can also pay a part, or pay ahead.
      </p>
      {awaitingConfirmation > 0 && (
        <Alert tone="warn">
          {formatMoney(awaitingConfirmation)} that you reported is still waiting for confirmation.
        </Alert>
      )}
      {options.data.mode === 'prompt' && <PayByPrompt toPay={toPay} />}
      {options.data.mode === 'manual' && <PayByNumber toPay={toPay} options={options.data} />}
      {options.data.mode === 'none' && (
        <Alert tone="info">
          Your landlord has not set up payments here yet. Ask them how to pay; they can record your
          payment, and the receipt then appears under Bills.
        </Alert>
      )}
    </>
  );
}

function AmountField({ label, toPay }: { label: string; toPay: number }) {
  return (
    <Field
      label={label}
      name="amount"
      type="number"
      inputMode="numeric"
      min={1}
      max={MPESA_LIMIT}
      step={1}
      defaultValue={toPay > 0 ? Math.min(toPay, MPESA_LIMIT) : undefined}
      required
    />
  );
}

/** Sends the payment, then opens the page that follows it. */
function useSend(path: string) {
  const navigate = useNavigate();
  return async (body: object) => {
    const { payment } = await api<{ payment: Payment }>(path, { method: 'POST', body });
    // Replaces this page, so "back" does not lead to paying a second time.
    await navigate(`/payments/${payment.id}`, { replace: true });
  };
}

function PayByPrompt({ toPay }: { toPay: number }) {
  const { user } = useWorkspace();
  const send = useSend('/payments');
  return (
    <Card title="Pay with M-Pesa">
      <Form
        submitLabel="Send request to my phone"
        onSubmit={({ amount, phone }) => send({ amount: Number(amount), phone })}
      >
        <AmountField label="Amount in KES" toPay={toPay} />
        <Field
          label="M-Pesa phone number"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={user.phone ?? ''}
          hint="You enter your PIN on this phone, never here."
          required
        />
      </Form>
    </Card>
  );
}

type NumberOptions = Exclude<PaymentOptions, { mode: 'none' }>;

function PayByNumber({ toPay, options }: { toPay: number; options: NumberOptions }) {
  const { kind, number, accountNumber } = options;
  const send = useSend('/payments/reports');
  return (
    <>
      <Card title="1. Pay with M-Pesa on your phone">
        <Details
          rows={[
            [kind === 'paybill' ? 'Paybill (business number)' : 'Till (Buy Goods)', number],
            ['Account number', accountNumber],
          ]}
        />
      </Card>
      <Card title="2. Tell us about it">
        <Form
          submitLabel="I have paid"
          onSubmit={({ mpesaCode, amount, paidOn }) =>
            send({ mpesaCode, amount: Number(amount), paidOn })
          }
        >
          <Field
            label="M-Pesa code"
            name="mpesaCode"
            autoComplete="off"
            autoCapitalize="characters"
            pattern="\s*[A-Za-z0-9]{10}\s*"
            title="10 letters and digits"
            hint="The 10 characters at the start of the message from M-Pesa"
            required
          />
          <AmountField label="Amount you paid in KES" toPay={toPay} />
          <Field
            label="Paid on"
            name="paidOn"
            type="date"
            defaultValue={today()}
            max={today()}
            required
          />
        </Form>
      </Card>
    </>
  );
}
