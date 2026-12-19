import { useState } from 'react';
import type { RefundTo } from '../../api/types';
import { Field } from '../../components/form';

const methods = [
  ['mpesa', 'M-Pesa'],
  ['bank', 'Bank'],
] as const;

/** M-Pesa or bank: only the fields of the chosen one are shown and sent. */
export function RefundToFields({ saved }: { saved: RefundTo }) {
  const [method, setMethod] = useState(saved.method);
  const bank = saved.method === 'bank' ? saved : undefined;
  return (
    <>
      <fieldset>
        <legend className="mb-1 font-medium">Send my deposit refund by</legend>
        <div className="flex gap-6">
          {methods.map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="method"
                value={value}
                checked={method === value}
                onChange={() => setMethod(value)}
                className="size-5 accent-brand"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {method === 'mpesa' ? (
        <Field
          label="M-Pesa phone number"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={saved.method === 'mpesa' ? saved.phone : ''}
          required
        />
      ) : (
        <>
          <Field
            label="Bank"
            name="bankName"
            defaultValue={bank?.bankName}
            minLength={2}
            maxLength={80}
            required
          />
          <Field
            label="Name on the account"
            name="accountName"
            defaultValue={bank?.accountName}
            minLength={2}
            maxLength={80}
            required
          />
          <Field
            label="Account number"
            name="accountNumber"
            autoComplete="off"
            defaultValue={bank?.accountNumber}
            minLength={4}
            maxLength={34}
            required
          />
        </>
      )}
    </>
  );
}

/** The fields above, as the API expects them. */
export function readRefundTo(values: Record<string, string>): RefundTo {
  const { method, phone = '', bankName = '', accountName = '', accountNumber = '' } = values;
  return method === 'bank'
    ? { method, bankName, accountName, accountNumber }
    : { method: 'mpesa', phone };
}
