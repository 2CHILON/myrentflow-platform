import { useState } from 'react';
import { api } from '../../api/client';
import type { StaffMoveOut } from '../../api/types';
import { Button } from '../../components/button';
import { Card } from '../../components/card';
import { RefundToDetails, SettlementDetails } from '../../components/deposit';
import { Field, Form, MoneyField, Select } from '../../components/form';
import { formatMoney, today } from '../../lib/format';
import { useReload } from '../../session/workspace';

/** After the tenant left: take off what is broken, pay the rest back, and record it. */
export function SettleDeposit({ moveOut }: { moveOut: StaffMoveOut }) {
  const reload = useReload();
  const { id, settlement, refundTo } = moveOut;
  if (!settlement || !refundTo) return null;
  const { refund, deductions } = settlement;
  return (
    <>
      <Card title="1. Check the amounts">
        <SettlementDetails settlement={settlement} />
      </Card>
      <Card title="2. Take off what must be repaired">
        {/* A new form after each save, so it starts from what is saved. */}
        <Deductions key={JSON.stringify(deductions)} id={id} settlement={settlement} />
      </Card>
      <Card title={refund > 0 ? '3. Pay the refund, then record it' : '3. Finish'}>
        {refund > 0 ? (
          <>
            <p className="mb-2">
              Send <strong>{formatMoney(refund)}</strong> from your own M-Pesa or bank to:
            </p>
            <RefundToDetails refundTo={refundTo} />
          </>
        ) : (
          <p>There is nothing to pay back.</p>
        )}
        <p className="my-3 text-muted">
          MyRentFlow does not send money. After this step the amounts cannot change, and the tenant
          gets the last message with the breakdown.
        </p>
        <Form
          submitLabel={
            refund > 0 ? `I have paid ${formatMoney(refund)}` : 'Finish without a refund'
          }
          onSubmit={async ({ method, transactionCode, paidOn }) => {
            await api(`/move-outs/${id}/complete`, {
              method: 'POST',
              body:
                refund > 0 ? { amount: refund, method, transactionCode, paidOn } : { amount: 0 },
            });
            await reload();
          }}
        >
          {refund > 0 && (
            <>
              <Select
                label="Paid by"
                name="method"
                defaultValue={refundTo.method}
                options={[
                  ['mpesa', 'M-Pesa'],
                  ['bank', 'Bank'],
                ]}
              />
              <Field
                label="Transaction code"
                name="transactionCode"
                autoComplete="off"
                autoCapitalize="characters"
                minLength={4}
                maxLength={40}
                required
              />
              <Field
                label="Paid on"
                name="paidOn"
                type="date"
                max={today()}
                defaultValue={today()}
                required
              />
            </>
          )}
        </Form>
      </Card>
    </>
  );
}

function Deductions({
  id,
  settlement: { deductions, depositAssumed, lines },
}: {
  id: string;
  settlement: NonNullable<StaffMoveOut['settlement']>;
}) {
  const reload = useReload();
  const [rows, setRows] = useState(
    deductions.map(({ reason, amount }, key): { key: number; reason: string; amount?: number } => ({
      key,
      reason,
      amount,
    })),
  );
  const add = () => setRows([...rows, { key: (rows.at(-1)?.key ?? -1) + 1, reason: '' }]);
  return (
    <Form
      submitLabel="Save and tell the tenant"
      onSubmit={async (values) => {
        await api(`/move-outs/${id}/deductions`, {
          method: 'PUT',
          body: {
            deductions: rows.map(({ key }) => ({
              reason: values[`reason-${key}`],
              amount: Number(values[`amount-${key}`]),
            })),
            ...(depositAssumed ? { depositHeld: Number(values.depositHeld) } : {}),
          },
        });
        await reload();
      }}
    >
      {depositAssumed && (
        <MoneyField
          label="Deposit the tenant really paid (KES)"
          name="depositHeld"
          min={0}
          defaultValue={lines[0]?.amount}
          hint="It was paid before MyRentFlow, so please check it."
          required
        />
      )}
      {rows.map(({ key, reason, amount }, index) => (
        <fieldset key={key} className="space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm text-muted">Deduction {index + 1}</legend>
          <Field
            label="What for?"
            name={`reason-${key}`}
            defaultValue={reason}
            placeholder="Broken wall switches"
            minLength={3}
            maxLength={200}
            required
          />
          <MoneyField label="Amount (KES)" name={`amount-${key}`} defaultValue={amount} required />
          <Button
            variant="link"
            onClick={() => setRows(rows.filter((row) => row.key !== key))}
            aria-label={`Remove deduction ${index + 1}`}
          >
            Remove
          </Button>
        </fieldset>
      ))}
      <Button variant="secondary" onClick={add}>
        Add a deduction
      </Button>
    </Form>
  );
}
