import type { PriceItemDto } from '@lse/shared';
import { describe, expect, it } from 'vitest';
import { reorderCsv } from './reorderCsv';

const item = (o: Partial<PriceItemDto>): PriceItemDto => ({
  id: 'x',
  code: null,
  description: 'Item',
  unit: 'each',
  supplier: null,
  unitCostPence: 100,
  markupBp: null,
  sellPricePence: null,
  isActive: true,
  unitSellPence: 130,
  kitCount: 0,
  updatedAt: '2026-12-09T10:00:00.000Z',
  stockQtyMilli: null,
  reorderAtMilli: null,
  ...o,
});

describe('reorderCsv', () => {
  it('lists only low items, by supplier then description, quoting commas', () => {
    const csv = reorderCsv([
      item({ description: 'Not tracked' }),
      item({ description: 'Plenty', stockQtyMilli: 9000, reorderAtMilli: 2000 }),
      item({
        description: 'Gland, 20mm',
        supplier: 'B Example',
        stockQtyMilli: 1000,
        reorderAtMilli: 2000,
        unitCostPence: 1250,
      }),
      item({
        description: 'Cable',
        supplier: 'A Example',
        code: 'C1',
        unit: 'm',
        stockQtyMilli: 2500,
        reorderAtMilli: 50000,
      }),
      item({ description: 'No supplier', stockQtyMilli: 0, reorderAtMilli: 0 }),
    ]);
    expect(csv.split('\r\n')).toEqual([
      'Supplier,Code,Description,Unit,In stock,Reorder at,Last cost,To order',
      'A Example,C1,Cable,m,2.5,50,1.00,',
      'B Example,,"Gland, 20mm",each,1,2,12.50,',
      ',,No supplier,each,0,0,1.00,',
      '',
    ]);
  });
});
