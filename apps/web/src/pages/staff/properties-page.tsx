import { hasPermission, PHOTO_LIMITS } from '@myrentflow/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api/client';
import type { Property, Unit } from '../../api/types';
import { Building } from '../../components/building';
import { ButtonLink } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Form } from '../../components/form';
import { Photos } from '../../components/photos';
import { Reveal } from '../../components/reveal';
import { LinkRow, Rows } from '../../components/rows';
import { useProperties, useUnits } from '../../components/who';
import { formatMoney } from '../../lib/format';
import { byFloor, levelName, unitStatus } from '../../lib/units';
import { useReload, useWorkspace } from '../../session/workspace';
import { PropertyFields, readPropertyFields } from './property-fields';

const addressOf = ({ location }: Property) =>
  [location.address, location.city].filter(Boolean).join(', ');

export function PropertiesPage() {
  const { current } = useWorkspace();
  const list = useProperties();
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const { properties } = list.data;
  const mayAdd = current !== null && hasPermission(current.role, 'property:manage');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Properties</PageTitle>
        {mayAdd && <ButtonLink to="/properties/new">Add a property</ButtonLink>}
      </div>
      <Card>
        {properties.length === 0 && (
          <p className="text-muted">
            {mayAdd
              ? 'No properties yet. Add your first building, then invite the people who live there.'
              : 'You have no properties yet. Ask your property manager.'}
          </p>
        )}
        <Rows>
          {properties.map((property) => (
            <LinkRow
              key={property.id}
              to={`/properties/${property.id}`}
              title={property.name}
              below={addressOf(property)}
            />
          ))}
        </Rows>
      </Card>
    </>
  );
}

export function PropertyPage() {
  const { propertyId = '' } = useParams();
  const { current } = useWorkspace();
  const properties = useProperties();
  const units = useUnits(propertyId);
  if (units.isError || properties.isError) {
    const error = units.error ?? properties.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([units.refetch(), properties.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }
  if (units.isPending || properties.isPending) return <Loading />;
  const property = properties.data.properties.find(({ id }) => id === propertyId);
  if (!property || !current) {
    return <ErrorMessage error={new Error('We could not find this property.')} />;
  }

  const { defaults, utilities, rentDueDay, noticeDays } = property;
  const price = (amount: number, per: string) => (amount ? `${formatMoney(amount)} ${per}` : null);
  return (
    <>
      <div>
        <PageTitle>{property.name}</PageTitle>
        <p className="text-muted">{addressOf(property)}</p>
      </div>
      {hasPermission(current.role, 'property:view_3d') && units.data.units.length > 0 && (
        <Building key={property.id} units={units.data.units} />
      )}
      <UnitsByFloor units={units.data.units} />
      <PropertyPhotos property={property} />
      <Card title="Prices and rules">
        <Details
          rows={[
            ['Rent', `${formatMoney(defaults.rentAmount)} per month`],
            ['Deposit', formatMoney(defaults.depositAmount)],
            ['Service charge', price(defaults.serviceCharge, 'per month')],
            ['Water', price(utilities.waterRate, 'per unit')],
            ['Electricity', price(utilities.electricityRate, 'per unit')],
            ['Garbage', price(utilities.garbageFee, 'per month')],
            ['Rent is due on', `day ${rentDueDay} of the month`],
            ['Notice before moving out', `${noticeDays} days`],
          ]}
        />
        {hasPermission(current.role, 'property:manage') && <EditProperty property={property} />}
      </Card>
    </>
  );
}

function PropertyPhotos({ property }: { property: Property }) {
  const { current } = useWorkspace();
  const reload = useReload();
  const mayChange = current !== null && hasPermission(current.role, 'property:upload_media');
  if (!mayChange && property.images.length === 0) return null;
  return (
    <Card title="Photos">
      {property.images.length === 0 && (
        <p className="mb-3 text-muted">Photos help tenants see their home. Tenants see them too.</p>
      )}
      <Photos
        photos={property.images}
        {...(mayChange && {
          place: `/properties/${property.id}`,
          limit: PHOTO_LIMITS.property,
          mayDelete: () => true,
        })}
        onChange={reload}
      />
    </Card>
  );
}

function UnitsByFloor({ units }: { units: Unit[] }) {
  return (
    <Card title="Units">
      <div className="space-y-4">
        {byFloor(units)
          .reverse() // the top floor first, as when you stand in front of it
          .map(([floor, list]) => (
            <section key={floor} aria-label={levelName(floor)}>
              <h3 className="mb-2 text-sm text-muted">{levelName(floor)}</h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
                {list.map(({ id, propertyId, doorNumber, status }) => (
                  <li key={id}>
                    <Link
                      to={`/properties/${propertyId}/units/${id}`}
                      className="block rounded-lg border border-l-4 border-line px-3 py-2 hover:bg-brand-soft"
                      style={{ borderLeftColor: unitStatus[status].color }}
                    >
                      <span className="block font-medium wrap-anywhere">{doorNumber}</span>
                      <span className="text-sm text-muted">{unitStatus[status].label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </Card>
  );
}

function EditProperty({ property }: { property: Property }) {
  const reload = useReload();
  const [saved, setSaved] = useState(false);
  return (
    <>
      <Reveal label="Change this property">
        <p className="text-muted">
          A new rent, deposit or service charge is for the next tenants. People who live here keep
          paying what they agreed to; change that on their own page, under Tenants. New water,
          electricity and garbage prices count from the next bill, for everyone.
        </p>
        <Form
          submitLabel="Save property"
          onSubmit={async (values) => {
            setSaved(false);
            await api(`/properties/${property.id}`, {
              method: 'PATCH',
              body: readPropertyFields(values),
            });
            await reload();
            setSaved(true);
          }}
        >
          <PropertyFields property={property} />
        </Form>
      </Reveal>
      <div aria-live="polite">{saved && <Alert tone="good">Saved.</Alert>}</div>
    </>
  );
}
