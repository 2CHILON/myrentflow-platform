import type { Property, Tenancy, Unit } from '../api/types';
import { useWorkspaceQuery } from '../session/workspace';

/**
 * The API answers with ids; these turn them into names. Many on one page share
 * one request, because React Query asks only once for the same address.
 */
export const useProperties = () => useWorkspaceQuery<{ properties: Property[] }>('/properties');
export const useTenancies = () => useWorkspaceQuery<{ tenancies: Tenancy[] }>('/tenancies');
export const useUnits = (propertyId: string) =>
  useWorkspaceQuery<{ units: Unit[] }>(`/properties/${propertyId}/units`, {
    enabled: propertyId !== '',
  });

function PropertyName({ id }: { id: string }) {
  const { data } = useProperties();
  return data?.properties.find((property) => property.id === id)?.name ?? '…';
}

function DoorNumber({ propertyId, unitId }: { propertyId: string; unitId: string }) {
  const { data } = useUnits(propertyId);
  return data?.units.find((unit) => unit.id === unitId)?.doorNumber ?? '…';
}

/** "Sunrise Apartments, 101", or "Sunrise Apartments, shared area". */
export function Place({ propertyId, unitId }: { propertyId: string; unitId: string | null }) {
  return (
    <>
      <PropertyName id={propertyId} />,{' '}
      {unitId ? <DoorNumber propertyId={propertyId} unitId={unitId} /> : 'shared area'}
    </>
  );
}

/** "Tom Mwangi, Sunrise Apartments, 101". */
export function Who({ tenancyId }: { tenancyId: string }) {
  const { data } = useTenancies();
  const tenancy = data?.tenancies.find(({ id }) => id === tenancyId);
  if (!tenancy) return '…';
  return (
    <>
      {tenancy.tenant?.name ?? 'Unknown'}, <PropertyName id={tenancy.propertyId} />,{' '}
      {tenancy.doorNumber}
    </>
  );
}
