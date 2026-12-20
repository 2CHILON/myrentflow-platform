import { useState } from 'react';
import { api } from '../../api/client';
import type { PaymentAccount } from '../../api/types';
import { Badge, type Tone } from '../../components/badge';
import { Card, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, Select } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { Rows } from '../../components/rows';
import { useProperties } from '../../components/who';
import { useReload, useWorkspaceQuery } from '../../session/workspace';
import { TestAccount } from './test-account';

const kinds = { till: 'Till', paybill: 'Paybill' };
const modes: Record<PaymentAccount['mode'], { label: string; tone: Tone; meaning: string }> = {
  manual: {
    label: 'By code',
    tone: 'neutral',
    meaning: 'Tenants pay this number and report the M-Pesa code. You or a caretaker confirm it.',
  },
  needs_test: {
    label: 'Test needed',
    tone: 'warn',
    meaning: 'The keys are saved. Until the KES 1 test is paid, tenants pay by code.',
  },
  automatic: {
    label: 'Automatic',
    tone: 'good',
    meaning: 'Tenants get a request on their phone, and Safaricom confirms the payment.',
  },
};
const everywhereElse = 'All properties without their own';

/** Where the rent goes: for property managers. MyRentFlow itself never holds it. */
export function PaymentAccountsPage() {
  const accounts = useWorkspaceQuery<{ accounts: PaymentAccount[] }>('/payment-accounts');
  const properties = useProperties();
  const [changes, setChanges] = useState<string[]>([]);
  if (accounts.isError || properties.isError) {
    const error = accounts.error ?? properties.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([accounts.refetch(), properties.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }
  if (accounts.isPending || properties.isPending) return <Loading />;

  const names = new Map(properties.data.properties.map(({ id, name }) => [id, name]));
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? 'Unknown') : everywhereElse);
  const onDone = (message: string) => setChanges((before) => [...before, message]);
  return (
    <>
      <PageTitle>Payment accounts</PageTitle>
      <p className="text-muted">
        Rent goes straight from the tenant to your own Till or Paybill. Every change here is emailed
        to all property managers, and to the landlords whose rent it is.
      </p>
      <Card>
        {accounts.data.accounts.length === 0 && (
          <p className="text-muted">No account yet, so tenants cannot see where to pay.</p>
        )}
        <Rows>
          {accounts.data.accounts.map((account) => (
            <Account
              key={account.id}
              account={account}
              place={nameOf(account.propertyId)}
              onDone={onDone}
            />
          ))}
        </Rows>
      </Card>
      {/* Between the two, where it is seen after changing either of them. */}
      <div aria-live="polite">
        {changes.length > 0 && <Alert tone="good">{changes.at(-1)}</Alert>}
      </div>
      <Card title="Set up an account">
        <SetUp
          // A fresh form after every change, so that no key stays on the screen.
          key={changes.length}
          accounts={accounts.data.accounts}
          places={[['', everywhereElse], ...names]}
          onDone={onDone}
        />
      </Card>
    </>
  );
}

interface AccountProps {
  account: PaymentAccount;
  place: string;
  onDone: (message: string) => void;
}

function Account({ account, place, onDone }: AccountProps) {
  const reload = useReload();
  const { id, kind, number, storeNumber, mode } = account;
  const { label, tone, meaning } = modes[mode];
  const name = `${kinds[kind]} ${number}`;
  return (
    <li className="py-4" aria-label={place}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-medium wrap-anywhere">{place}</p>
          <p className="tabular-nums">
            {name}
            {storeNumber && `, store ${storeNumber}`}
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">{meaning}</p>
      {mode === 'needs_test' && <TestAccount accountId={id} />}
      <Reveal label="Remove">
        <Form
          submitLabel={`Remove ${name}`}
          onSubmit={async () => {
            await api(`/payment-accounts/${id}`, { method: 'DELETE' });
            onDone(`Removed ${name}.`);
            await reload();
          }}
        >
          <p className="text-muted">
            The account is deleted at once, together with its keys. Payments and receipts stay.
            {mode !== 'manual' && ' Revoke the keys on the Daraja portal as well.'}
          </p>
        </Form>
      </Reveal>
    </li>
  );
}

interface SetUpProps {
  accounts: PaymentAccount[];
  places: (readonly [id: string, name: string])[];
  onDone: (message: string) => void;
}

function SetUp({ accounts, places, onDone }: SetUpProps) {
  const reload = useReload();
  const [propertyId, setPropertyId] = useState('');
  const [kind, setKind] = useState<PaymentAccount['kind']>('paybill');
  const [automatic, setAutomatic] = useState(false);
  const replaced = accounts.find((account) => (account.propertyId ?? '') === propertyId);
  return (
    <Form
      submitLabel={replaced ? 'Replace account' : 'Save account'}
      onSubmit={async ({ number, storeNumber, consumerKey, consumerSecret, passkey }) => {
        await api('/payment-accounts', {
          method: 'PUT',
          body: {
            ...(propertyId ? { propertyId } : {}),
            kind,
            number,
            ...(storeNumber ? { storeNumber } : {}),
            ...(automatic ? { keys: { consumerKey, consumerSecret, passkey } } : {}),
          },
        });
        onDone(`Saved ${kinds[kind]} ${number}.`);
        await reload();
      }}
    >
      <Select
        label="For"
        name="propertyId"
        value={propertyId}
        onChange={(event) => setPropertyId(event.target.value)}
        options={places}
      />
      {replaced && (
        <Alert tone="warn">
          This replaces {kinds[replaced.kind]} {replaced.number}
          {replaced.mode !== 'manual' && ' and its keys'}.
        </Alert>
      )}
      <Select
        label="Kind"
        name="kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as PaymentAccount['kind'])}
        options={[
          ['paybill', 'Paybill'],
          ['till', 'Till (Buy Goods)'],
        ]}
      />
      <NumberField label={`${kinds[kind]} number`} name="number" />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
          className="size-5 shrink-0 accent-brand"
        />
        Automatic payments, with my Daraja keys
      </label>
      {automatic && (
        <>
          <p className="text-sm text-muted">
            The keys come from your own app on Safaricom’s Daraja portal. They are stored encrypted
            and never shown again, not even to you.
          </p>
          {kind === 'till' && (
            <NumberField
              label="Store number"
              name="storeNumber"
              hint="Safaricom gave it to you together with the Till"
            />
          )}
          <KeyField label="Consumer key" name="consumerKey" />
          <KeyField label="Consumer secret" name="consumerSecret" />
          <KeyField label="Passkey" name="passkey" />
        </>
      )}
    </Form>
  );
}

function NumberField(props: { label: string; name: string; hint?: string }) {
  return (
    <Field
      inputMode="numeric"
      pattern="\d{5,8}"
      title="5 to 8 digits"
      maxLength={8}
      required
      {...props}
    />
  );
}

/** Hidden like a password, so it is not seen over a shoulder or in a screenshot. */
function KeyField({ label, name }: { label: string; name: string }) {
  return (
    <Field label={label} name={name} type="password" autoComplete="off" maxLength={500} required />
  );
}
