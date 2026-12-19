import { ChevronRight } from 'lucide-react';
import { Card, PageTitle } from '../components/card';
import { LinkRow, Rows } from '../components/rows';
import { menuFor } from '../layout/menu';
import { useWorkspace } from '../session/workspace';

/** On phones: the pages that do not fit in the menu at the bottom. */
export function MorePage() {
  const { current } = useWorkspace();
  return (
    <>
      <PageTitle>More</PageTitle>
      <Card>
        <Rows>
          {menuFor(current?.role)
            .filter(({ inMore }) => inMore)
            .map(({ to, label }) => (
              <LinkRow
                key={to}
                to={to}
                title={label}
                beside={<ChevronRight aria-hidden className="size-5" />}
              />
            ))}
        </Rows>
      </Card>
    </>
  );
}
