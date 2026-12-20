import { useState } from 'react';
import { ErrorMessage } from './feedback';
import { Select } from './form';
import { useProperties, useUnits } from './who';

/** Which property a form is about. With only one, it is already chosen. */
export function usePropertyChoice(first: string | null = null) {
  const { data, error } = useProperties();
  const [chosen, setChosen] = useState(first);
  const properties = data?.properties ?? [];
  const only = properties.length === 1 ? properties[0]!.id : '';
  return { properties, error, propertyId: chosen ?? only, choose: setChosen };
}

export function PropertySelect({ choice }: { choice: ReturnType<typeof usePropertyChoice> }) {
  const { properties, error, propertyId, choose } = choice;
  if (error) return <ErrorMessage error={error} />;
  return (
    <Select
      label="Property"
      name="propertyId"
      value={propertyId}
      onChange={(event) => choose(event.target.value)}
      options={[
        ['', 'Choose a property'],
        ...properties.map(({ id, name }) => [id, name] as const),
      ]}
      required
    />
  );
}

/** `none` is the choice for "no particular unit"; without it a unit must be chosen. */
export function UnitSelect({ propertyId, none }: { propertyId: string; none?: string }) {
  const { data, error } = useUnits(propertyId);
  if (error) return <ErrorMessage error={error} />;
  const units = data?.units ?? [];
  return (
    <Select
      key={propertyId} // another property: choose again
      label="Unit"
      name="unitId"
      disabled={!data}
      options={[
        ['', none ?? 'Choose a unit'],
        ...units.map(
          ({ id, doorNumber, status }) =>
            [id, status === 'vacant' ? `${doorNumber} (empty)` : doorNumber] as const,
        ),
      ]}
      required={none === undefined}
    />
  );
}
