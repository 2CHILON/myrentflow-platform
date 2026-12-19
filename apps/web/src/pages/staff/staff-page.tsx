import { useState } from 'react';
import { api } from '../../api/client';
import type { Property, StaffMember } from '../../api/types';
import { Badge } from '../../components/badge';
import { Card, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Form } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { Rows } from '../../components/rows';
import { useProperties } from '../../components/who';
import { roleNames } from '../../lib/format';
import { useReload, useWorkspaceQuery } from '../../session/workspace';

/** For property managers: who looks after which property. */
export function StaffPage() {
  const staff = useWorkspaceQuery<{ staff: StaffMember[] }>('/staff');
  const properties = useProperties();
  const [done, setDone] = useState<string | null>(null);
  if (staff.isPending || properties.isPending) return <Loading />;
  if (staff.isError || properties.isError) {
    const error = staff.error ?? properties.error ?? new Error('Something went wrong');
    const retry = () => void Promise.all([staff.refetch(), properties.refetch()]);
    return <ErrorMessage error={error} retry={retry} />;
  }
  return (
    <>
      <PageTitle>Staff</PageTitle>
      <div aria-live="polite">{done && <Alert tone="good">{done}</Alert>}</div>
      <Card>
        <Rows>
          {staff.data.staff.map((member) => (
            <Person
              key={member.id}
              member={member}
              properties={properties.data.properties}
              onDone={setDone}
            />
          ))}
        </Rows>
      </Card>
    </>
  );
}

interface PersonProps {
  member: StaffMember;
  properties: Property[];
  onDone: (message: string) => void;
}

function Person({ member, properties, onDone }: PersonProps) {
  const { role, propertyIds, isYou, user } = member;
  const name = user?.name ?? 'Unknown';
  const everywhere = role === 'property_manager';
  const places = properties.filter(({ id }) => propertyIds.includes(id)).map((p) => p.name);
  return (
    <li className="py-4" aria-label={name}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium wrap-anywhere">
            {name}
            {isYou && ' (you)'}
          </p>
          <p className="text-sm text-muted wrap-anywhere">{user?.email}</p>
          {user?.phone && (
            <a
              href={`tel:${user.phone}`}
              className="text-sm text-brand underline underline-offset-4"
            >
              {user.phone}
            </a>
          )}
          <p className="mt-1">{everywhere ? 'All properties' : places.join(', ')}</p>
        </div>
        <Badge tone="neutral">{roleNames[role]}</Badge>
      </div>
      {!everywhere && (
        <ChooseProperties
          // After a change the ticks start from the new list.
          key={propertyIds.join()}
          member={member}
          properties={properties}
          onSaved={() => onDone(`Saved the properties of ${name}.`)}
        />
      )}
      {!isYou && (
        <Remove member={member} name={name} onRemoved={() => onDone(`Removed ${name}.`)} />
      )}
    </li>
  );
}

interface ChooseProps {
  member: StaffMember;
  properties: Property[];
  onSaved: () => void;
}

function ChooseProperties({ member, properties, onSaved }: ChooseProps) {
  const reload = useReload();
  return (
    <Reveal label="Change properties">
      <Form
        submitLabel="Save properties"
        onSubmit={async (ticked) => {
          const propertyIds = Object.keys(ticked); // each box has a property as its name
          if (propertyIds.length === 0) {
            throw new Error('Choose at least one property, or remove this person.');
          }
          await api(`/staff/${member.id}/properties`, { method: 'PUT', body: { propertyIds } });
          onSaved();
          await reload();
        }}
      >
        <fieldset>
          <legend className="mb-1 font-medium">Looks after</legend>
          {properties.map(({ id, name }) => (
            <label key={id} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                name={id}
                defaultChecked={member.propertyIds.includes(id)}
                className="size-5 shrink-0 accent-brand"
              />
              {name}
            </label>
          ))}
        </fieldset>
      </Form>
    </Reveal>
  );
}

interface RemoveProps {
  member: StaffMember;
  name: string;
  onRemoved: () => void;
}

function Remove({ member, name, onRemoved }: RemoveProps) {
  const reload = useReload();
  return (
    <Reveal label="Remove">
      <p className="text-muted">
        {name} loses access as {roleNames[member.role].toLowerCase()} at once and gets an email.
        What they did stays in the records. They can only come back with a new invitation.
      </p>
      <Form
        submitLabel={`Remove ${name}`}
        onSubmit={async () => {
          await api(`/staff/${member.id}`, { method: 'DELETE' });
          onRemoved();
          await reload();
        }}
      />
    </Reveal>
  );
}
