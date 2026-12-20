import { hasPermission } from '@myrentflow/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api/client';
import type { Property, Unit } from '../../api/types';
import { Badge } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, MoneyField } from '../../components/form';
import { useProperties, useTenancies, useUnits } from '../../components/who';
import { formatMoney } from '../../lib/format';
import { levelName, tenancyIn, unitStatus } from '../../lib/units';
import { useReload, useWorkspace } from '../../session/workspace';

const linkStyle = 'text-brand underline underline-offset-4';

export function UnitPage() {
  const { propertyId = '', unitId } = useParams();
  const { current } = useWorkspace();
  const units = useUnits(propertyId);
  const properties = useProperties();
  const tenancies = useTenancies();
  const failed = [units, properties, tenancies].find(({ isError }) => isError);
  if (failed?.error) {
    return <ErrorMessage error={failed.error} retry={() => void failed.refetch()} />;
  }
  if (!units.data || !properties.data || !tenancies.data) return <Loading />;

  const unit = units.data.units.find(({ id }) => id === unitId);
  const property = properties.data.properties.find(({ id }) => id === propertyId);
  if (!unit || !property || !current) {
    return <ErrorMessage error={new Error('We could not find this unit.')} />;
  }
  const tenancy = tenancyIn(unit, tenancies.data.tenancies);
  const { label, tone } = unitStatus[unit.status];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageTitle>{unit.doorNumber}</PageTitle>
          <Link to={`/properties/${property.id}`} className={linkStyle}>
            {property.name}
          </Link>
        </div>
        {unit.status === 'vacant' && hasPermission(current.role, 'tenant:invite') && (
          <ButtonLink to={`/invitations/new?property=${property.id}&unit=${unit.id}`}>
            Invite a tenant
          </ButtonLink>
        )}
      </div>
      <Card>
        <Details
          rows={[
            [
              'Status',
              <Badge key="status" tone={tone}>
                {label}
              </Badge>,
            ],
            [
              'Tenant',
              tenancy && (
                <Link to={`/tenants/${tenancy.id}`} className={linkStyle}>
                  {tenancy.tenant?.name ?? 'Unknown'}
                </Link>
              ),
            ],
            ['Floor', levelName(unit.floor)],
            ['Rent for a new tenant', formatMoney(unit.rent.amount)],
            ['Deposit', formatMoney(unit.deposit.amount)],
            ['Service charge', formatMoney(unit.serviceCharge.amount)],
          ]}
        />
      </Card>
      {hasPermission(current.role, 'property:manage') && (
        <EditUnit
          key={unit.id}
          unit={unit}
          defaults={property.defaults}
          occupied={tenancy !== undefined}
        />
      )}
    </>
  );
}

interface EditProps {
  unit: Unit;
  defaults: Property['defaults'];
  occupied: boolean;
}

function EditUnit({ unit, defaults, occupied }: EditProps) {
  const reload = useReload();
  const [saved, setSaved] = useState(false);
  const own = ({ amount, custom }: Unit['rent']) => (custom ? amount : undefined);
  const follow = (amount: number) => `Leave empty for ${formatMoney(amount)}, like the rest`;
  // Empty means "no amount of its own", which the API writes as null.
  const read = (value: string | undefined) => (value ? Number(value) : null);
  return (
    <Card title="Change this unit">
      <Form
        submitLabel="Save unit"
        onSubmit={async ({ doorNumber, rentAmount, depositAmount, serviceCharge }) => {
          setSaved(false);
          await api(`/units/${unit.id}`, {
            method: 'PATCH',
            body: {
              doorNumber,
              rentAmount: read(rentAmount),
              depositAmount: read(depositAmount),
              serviceCharge: read(serviceCharge),
            },
          });
          await reload();
          setSaved(true);
        }}
      >
        <Field
          label="Door number"
          name="doorNumber"
          defaultValue={unit.doorNumber}
          maxLength={30}
          required
        />
        <MoneyField
          label="Rent per month"
          name="rentAmount"
          min={0}
          defaultValue={own(unit.rent)}
          hint={follow(defaults.rentAmount)}
        />
        <MoneyField
          label="Deposit"
          name="depositAmount"
          min={0}
          defaultValue={own(unit.deposit)}
          hint={follow(defaults.depositAmount)}
        />
        <MoneyField
          label="Service charge per month"
          name="serviceCharge"
          min={0}
          defaultValue={own(unit.serviceCharge)}
          hint={follow(defaults.serviceCharge)}
        />
        {occupied && (
          <p className="text-sm text-muted">
            These amounts are for the next tenant. What the person living here pays is changed on
            their own page.
          </p>
        )}
        {saved && <Alert tone="good">Saved.</Alert>}
      </Form>
    </Card>
  );
}
