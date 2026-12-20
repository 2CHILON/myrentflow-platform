import type { ReactNode } from 'react';
import type { Property } from '../../api/types';
import { Field, MoneyField } from '../../components/form';

const wholeAmount = { min: 0, required: true };

/** The fields that can be filled in for a new property and changed later. */
export function PropertyFields({ property }: { property?: Property }) {
  const { location, defaults, utilities } = property ?? {};
  return (
    <>
      <Field
        label="Name"
        name="name"
        defaultValue={property?.name}
        placeholder="Sunrise Apartments"
        maxLength={120}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Street or area (optional)"
          name="address"
          defaultValue={location?.address}
          maxLength={200}
        />
        <Field
          label="Town or city"
          name="city"
          defaultValue={location?.city}
          maxLength={80}
          required
        />
      </div>
      <Group title="What a tenant pays">
        <MoneyField
          label="Rent per month"
          name="rentAmount"
          defaultValue={defaults?.rentAmount}
          {...wholeAmount}
        />
        <MoneyField
          label="Deposit"
          name="depositAmount"
          defaultValue={defaults?.depositAmount}
          {...wholeAmount}
        />
        <MoneyField
          label="Service charge per month"
          name="serviceCharge"
          defaultValue={defaults?.serviceCharge ?? 0}
          {...wholeAmount}
        />
      </Group>
      <Group title="Water, electricity and garbage (0 if not billed here)">
        <RateField label="Water, per unit" name="waterRate" value={utilities?.waterRate} />
        <RateField
          label="Electricity, per unit"
          name="electricityRate"
          value={utilities?.electricityRate}
        />
        <MoneyField
          label="Garbage per month"
          name="garbageFee"
          defaultValue={utilities?.garbageFee ?? 0}
          {...wholeAmount}
        />
      </Group>
      <Group title="Rules">
        <Field
          label="Rent is due on day"
          name="rentDueDay"
          type="number"
          min={1}
          max={28}
          defaultValue={property?.rentDueDay ?? 5}
          hint="Of the month, 1 to 28"
          required
        />
        <Field
          label="Notice before moving out"
          name="noticeDays"
          type="number"
          min={0}
          max={180}
          defaultValue={property?.noticeDays ?? 30}
          hint="In days"
          required
        />
      </Group>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm text-muted">{title}</legend>
      <div className="grid items-end gap-4 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}

function RateField({ label, name, value }: { label: string; name: string; value?: number }) {
  return (
    <Field
      label={label}
      name={name}
      type="number"
      inputMode="decimal"
      min={0}
      step={0.01}
      defaultValue={value ?? 0}
      required
    />
  );
}

/** What the API expects from these fields. */
export const readPropertyFields = (values: Record<string, string>) => ({
  name: values.name,
  location: { city: values.city, ...(values.address ? { address: values.address } : {}) },
  defaults: {
    rentAmount: Number(values.rentAmount),
    depositAmount: Number(values.depositAmount),
    serviceCharge: Number(values.serviceCharge),
  },
  utilities: {
    waterRate: Number(values.waterRate),
    electricityRate: Number(values.electricityRate),
    garbageFee: Number(values.garbageFee),
  },
  rentDueDay: Number(values.rentDueDay),
  noticeDays: Number(values.noticeDays),
});
