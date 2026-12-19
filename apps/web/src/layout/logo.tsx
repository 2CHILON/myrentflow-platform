/** `compact` leaves out the name where space is tight. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold">
      <img src="/icon.svg" alt={compact ? 'MyRentFlow' : ''} className="size-8 shrink-0" />
      {!compact && 'MyRentFlow'}
    </span>
  );
}
