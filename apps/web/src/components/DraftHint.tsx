import { formatDateTime } from '../screens/syncFormat';

/** "Not added yet: kept on this phone from …" with Clear, shown when a sheet reopens a draft. */
export function DraftHint({ at, onClear }: { at: number | null; onClear: () => void }) {
  if (at === null) return null;
  return (
    <p className="sheet-hint" role="note" data-testid="draft-hint">
      Not added yet: kept on this phone from {formatDateTime(new Date(at).toISOString())}.{' '}
      <button type="button" className="link-button" onClick={onClear}>
        Clear
      </button>
    </p>
  );
}
