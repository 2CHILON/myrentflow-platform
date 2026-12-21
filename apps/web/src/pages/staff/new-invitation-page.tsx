import { hasPermission, type Role } from '@myrentflow/shared';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { Card, PageTitle } from '../../components/card';
import { ErrorMessage, Loading } from '../../components/feedback';
import { Button } from '../../components/button';
import { Field, Form, MoneyField, Select } from '../../components/form';
import { PropertySelect, usePropertyChoice } from '../../components/place-fields';
import { PropertyChecks, tickedProperties } from '../../components/property-checks';
import { useProperties, useUnits } from '../../components/who';
import { roleNames, today } from '../../lib/format';
import { useReload, useWorkspace } from '../../session/workspace';

/** Landlords invite tenants; property managers invite staff as well. */
export function NewInvitationPage() {
  const { current } = useWorkspace();
  const [role, setRole] = useState<Role>('tenant');
  const roles: Role[] =
    current && hasPermission(current.role, 'membership:manage')
      ? ['tenant', 'caretaker', 'landlord', 'property_manager']
      : ['tenant'];
  return (
    <>
      <PageTitle>{roles.length > 1 ? 'Invite someone' : 'Invite a tenant'}</PageTitle>
      <Card>
        <div className="space-y-4">
          <p className="text-muted">
            They get an email, and join by logging in or signing up with that email address.
          </p>
          {roles.length > 1 && (
            <Select
              label="Who is it?"
              name="role"
              value={role}
              onChange={(event) => setRole(event.target.value as Role)}
              options={roles.map((one) => [one, roleNames[one]] as const)}
            />
          )}
          {role === 'tenant' ? <InviteTenant /> : <InviteStaff key={role} role={role} />}
        </div>
      </Card>
    </>
  );
}

/** Afterwards it opens the list with a message, so it is clear that the invitation left. */
function useInvite(kind: 'tenants' | 'staff') {
  const navigate = useNavigate();
  const reload = useReload();
  return async (body: { email: string | undefined } & Record<string, unknown>) => {
    await api(`/invitations/${kind}`, { method: 'POST', body });
    await reload();
    await navigate('/invitations', { replace: true, state: { invited: body.email } });
  };
}

const EmailField = () => (
  <Field
    label="Their email"
    name="email"
    type="email"
    autoComplete="off"
    maxLength={254}
    required
  />
);

function InviteTenant() {
  const [params] = useSearchParams();
  const choice = usePropertyChoice(params.get('property'));
  const units = useUnits(choice.propertyId);
  const [chosen, setChosen] = useState(params.get('unit'));
  const invite = useInvite('tenants');
  const empty = units.data?.units.filter(({ status }) => status === 'vacant') ?? [];
  const unit = empty.find(({ id }) => id === chosen);
  const [startDate, setStartDate] = useState(today());
  // Follows the first day until the landlord types their own.
  const [dueDay, setDueDay] = useState<string | null>(null);
  const [fees, setFees] = useState<number[]>([]);
  const [nextFee, setNextFee] = useState(0);
  return (
    <Form
      submitLabel="Send invitation"
      onSubmit={(values) => {
        const { email, unitId, rentAmount, depositAmount, serviceCharge, rentDueDay } = values;
        return invite({
          email,
          unitId,
          startDate,
          rentAmount: Number(rentAmount),
          depositAmount: Number(depositAmount),
          serviceCharge: Number(serviceCharge),
          rentDueDay: Number(rentDueDay),
          fees: fees.map((key) => ({
            label: values[`feeLabel${key}`],
            amount: Number(values[`feeAmount${key}`]),
          })),
        });
      }}
    >
      <EmailField />
      <PropertySelect choice={choice} />
      {units.isError && <ErrorMessage error={units.error} />}
      <Select
        label="Unit"
        name="unitId"
        value={unit?.id ?? ''}
        onChange={(event) => setChosen(event.target.value)}
        disabled={!units.data}
        options={[
          ['', units.data && empty.length === 0 ? 'No empty units here' : 'Choose an empty unit'],
          ...empty.map(({ id, doorNumber }) => [id, doorNumber] as const),
        ]}
        required
      />
      <Field
        label="First day"
        name="startDate"
        type="date"
        value={startDate}
        onChange={(event) => setStartDate(event.target.value)}
        hint="May be in the past, for someone who already lives there"
        required
      />
      <Field
        label="Rent due on day"
        name="rentDueDay"
        type="number"
        inputMode="numeric"
        min={1}
        max={28}
        step={1}
        value={dueDay ?? dueDayFor(startDate)}
        onChange={(event) => setDueDay(event.target.value)}
        hint="Of every month, 1 to 28. It starts as the first day; after the 28th it is the 28th, so every month has it"
        required
      />
      {unit && (
        // Another unit: start again from that unit's own amounts.
        <fieldset key={unit.id}>
          <legend className="mb-2 text-sm text-muted">
            What they pay. They see this before they accept.
          </legend>
          <div className="grid items-end gap-4 sm:grid-cols-3">
            <MoneyField
              label="Rent per month"
              name="rentAmount"
              min={0}
              defaultValue={unit.rent.amount}
              required
            />
            <MoneyField
              label="Deposit"
              name="depositAmount"
              min={0}
              defaultValue={unit.deposit.amount}
              required
            />
            <MoneyField
              label="Service charge per month"
              name="serviceCharge"
              min={0}
              defaultValue={unit.serviceCharge.amount}
              required
            />
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend className="mb-2 text-sm text-muted">
          One-off fees, paid with the first payment, such as a key fee. Optional.
        </legend>
        <div className="space-y-3">
          {fees.map((key, index) => (
            <div key={key} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field
                label={`Fee ${index + 1}`}
                name={`feeLabel${key}`}
                placeholder="Key fee"
                maxLength={60}
                required
              />
              <MoneyField label="Amount" name={`feeAmount${key}`} required />
              <Button
                type="button"
                variant="secondary"
                onClick={() => setFees(fees.filter((one) => one !== key))}
              >
                Remove
              </Button>
            </div>
          ))}
          {fees.length < 10 && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setFees([...fees, nextFee]);
                setNextFee(nextFee + 1);
              }}
            >
              Add a fee
            </Button>
          )}
        </div>
      </fieldset>
    </Form>
  );
}

/** Moving in on the 29th, 30th or 31st makes the 28th the due day. */
const dueDayFor = (startDate: string) => String(Math.min(Number(startDate.slice(8, 10)) || 1, 28));

const powers: Partial<Record<Role, string>> = {
  caretaker: 'Confirms payments, records meters and handles repairs. Sees no reports.',
  landlord:
    'Does what a caretaker does, and also approves costs, settles deposits, sees reports and invites tenants.',
  property_manager:
    'Can do everything in every property: change where the rent goes, invite staff, and remove staff, including you. Only for someone you trust completely.',
};

function InviteStaff({ role }: { role: Role }) {
  const properties = useProperties();
  const invite = useInvite('staff');
  if (properties.isPending) return <Loading />;
  if (properties.isError) return <ErrorMessage error={properties.error} />;
  const everywhere = role === 'property_manager';
  return (
    <Form
      submitLabel="Send invitation"
      onSubmit={async (values) => {
        const { email } = values;
        if (everywhere) return invite({ email, role });
        const propertyIds = tickedProperties(values);
        if (propertyIds.length === 0) throw new Error('Choose at least one property.');
        return invite({ email, role, propertyIds });
      }}
    >
      <p className="text-sm text-muted">{powers[role]}</p>
      <EmailField />
      {!everywhere && <PropertyChecks properties={properties.data.properties} />}
    </Form>
  );
}
