-- S2 (session 11): simple stock levels. A price list item can carry how many are in stock and a
-- reorder level; null means stock isn't tracked for it. Quantities in thousandths, like line qty.
ALTER TABLE price_list_items
  ADD COLUMN stock_qty_milli bigint CHECK (stock_qty_milli >= 0),
  ADD COLUMN reorder_at_milli bigint CHECK (reorder_at_milli >= 0);
