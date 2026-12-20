import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import type { Property } from '../../api/types';
import { Card, PageTitle } from '../../components/card';
import { Field, Form, Select } from '../../components/form';
import {
  firstAndLastDoor,
  numberingFor,
  numberingOptions,
  type NumberingStyle,
} from '../../lib/door-numbers';
import { useReload } from '../../session/workspace';
import { PropertyFields, readPropertyFields } from './property-fields';

const doesNotFit = 'This way of numbering does not fit so many floors. Choose another.';

/** Creates the building together with all of its units. */
export function NewPropertyPage() {
  const navigate = useNavigate();
  const reload = useReload();
  const [floors, setFloors] = useState(1);
  const [unitsPerFloor, setUnitsPerFloor] = useState(1);
  const [style, setStyle] = useState<NumberingStyle>('hundreds');
  const numbering = numberingFor(style, floors);
  const doors = firstAndLastDoor(style, floors, unitsPerFloor);

  return (
    <>
      <PageTitle>Add a property</PageTitle>
      <Card>
        <Form
          submitLabel="Create property"
          onSubmit={async (values) => {
            if (!numbering) throw new Error(doesNotFit);
            const { property } = await api<{ property: Property }>('/properties', {
              method: 'POST',
              body: {
                ...readPropertyFields(values),
                building: { floors, unitsPerFloor },
                numbering,
              },
            });
            await reload();
            await navigate(`/properties/${property.id}`, { replace: true });
          }}
        >
          <fieldset className="space-y-4">
            <legend className="mb-2 text-sm text-muted">The building</legend>
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Floors"
                name="floors"
                type="number"
                min={1}
                max={100}
                value={floors || ''}
                onChange={(event) => setFloors(Number(event.target.value))}
                hint="With the ground floor"
                required
              />
              <Field
                label="Units per floor"
                name="unitsPerFloor"
                type="number"
                min={1}
                max={50}
                value={unitsPerFloor || ''}
                onChange={(event) => setUnitsPerFloor(Number(event.target.value))}
                required
              />
            </div>
            <Select
              label="Door numbers"
              name="numbering"
              value={style}
              onChange={(event) => setStyle(event.target.value as NumberingStyle)}
              options={numberingOptions}
            />
            <p aria-live="polite" className="rounded-lg bg-page p-3 text-sm">
              {!numbering && doesNotFit}
              {doors &&
                `${floors * unitsPerFloor} units, from ${doors[0]} to ${doors[1]}. Every door number and rent can be changed later.`}
            </p>
          </fieldset>
          <PropertyFields />
        </Form>
      </Card>
    </>
  );
}
