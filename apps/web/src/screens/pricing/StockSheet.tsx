import { formatQty, parseQty, type PriceItemDetailDto } from '@lse/shared';
import { useState } from 'react';
import { useSavePriceItem } from '../../api/billing';
import { ApiError } from '../../api/client';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, TextField } from '../../components/ui';

/** How many are in stock and when to reorder (S2). Blank reorder level = no reminder. */
export function StockSheet(props: { item: PriceItemDetailDto; onClose: () => void }) {
  const it = props.item;
  const save = useSavePriceItem(it.id);
  const toast = useToast();
  const [qty, setQty] = useState(it.stockQtyMilli == null ? '' : formatQty(it.stockQtyMilli));
  const [reorder, setReorder] = useState(
    it.reorderAtMilli == null ? '' : formatQty(it.reorderAtMilli),
  );
  const qtyMilli = qty.trim() ? parseQty(qty.trim()) : null;
  const reorderMilli = reorder.trim() ? parseQty(reorder.trim()) : null;
  const qtyBad = !qty.trim() || qtyMilli == null || qtyMilli < 0;
  const reorderBad = !!reorder.trim() && (reorderMilli == null || reorderMilli < 0);
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  const tracked = it.stockQtyMilli != null || it.reorderAtMilli != null;

  // Quick adjustments to the typed count (saved with Save).
  const step = (by: number) => setQty(formatQty(Math.max(0, (qtyMilli ?? 0) + by)));
  const submit = () =>
    save.mutate(
      { stockQtyMilli: qtyMilli, reorderAtMilli: reorderMilli },
      {
        onSuccess: () => {
          toast.show('Stock saved');
          props.onClose();
        },
      },
    );

  return (
    <Sheet
      open
      title="Stock"
      onClose={props.onClose}
      action={
        <Button
          variant="plain"
          onClick={submit}
          disabled={qtyBad || reorderBad}
          loading={save.isPending}
          style={{ fontWeight: 600 }}
        >
          Save
        </Button>
      }
    >
      <Section
        header={it.description}
        footer={`Counted in ${it.unit}. The Price List shows it under Low Stock once the count is at or below the reorder level.`}
      >
        <List className="form-list">
          <TextField
            label="In stock"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="decimal"
            placeholder="e.g. 12"
            error={qty.trim() && qtyBad ? 'Enter a number, 0 or more' : fields.stockQtyMilli}
            data-autofocus
          />
          <TextField
            label="Reorder at"
            value={reorder}
            onChange={(e) => setReorder(e.target.value)}
            inputMode="decimal"
            placeholder="Optional, e.g. 5"
            error={reorderBad ? 'Enter a number, 0 or more' : fields.reorderAtMilli}
          />
        </List>
      </Section>
      <div className="button-pair button-pair--even" role="group" aria-label="Adjust the count">
        <Button
          variant="secondary"
          disabled={qtyMilli == null || qtyMilli < 1000}
          onClick={() => step(-1000)}
        >
          Used 1
        </Button>
        <Button
          variant="secondary"
          disabled={qtyMilli == null && !!qty.trim()}
          onClick={() => step(1000)}
        >
          Add 1
        </Button>
      </div>
      {tracked && (
        <Button
          variant="secondary"
          block
          disabled={save.isPending}
          onClick={() =>
            save.mutate(
              { stockQtyMilli: null, reorderAtMilli: null },
              {
                onSuccess: () => {
                  toast.show('Stock no longer tracked');
                  props.onClose();
                },
              },
            )
          }
        >
          Stop Tracking Stock
        </Button>
      )}
      {save.isError && !Object.keys(fields).length && (
        <p className="field-error" role="alert">
          {save.error.message}
        </p>
      )}
    </Sheet>
  );
}
