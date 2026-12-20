import type { Property } from '../api/types';

const PREFIX = 'property:';

interface Props {
  properties: Property[];
  checked?: string[];
}

/** One box per property, to tick which ones someone looks after. */
export function PropertyChecks({ properties, checked = [] }: Props) {
  return (
    <fieldset>
      <legend className="mb-1 font-medium">Looks after</legend>
      {properties.map(({ id, name }) => (
        <label key={id} className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name={PREFIX + id}
            defaultChecked={checked.includes(id)}
            className="size-5 shrink-0 accent-brand"
          />
          {name}
        </label>
      ))}
    </fieldset>
  );
}

/** The ids of the ticked boxes: a form only sends the boxes that are ticked. */
export const tickedProperties = (values: Record<string, string>) =>
  Object.keys(values)
    .filter((name) => name.startsWith(PREFIX))
    .map((name) => name.slice(PREFIX.length));
