import { describe, expect, it } from 'vitest';
import type { JobCostingDto, JobDetailDto } from '@lse/shared';
import { jobCostsCsv } from './jobCostsCsv';

const job = {
  number: 'J-0122',
  title: 'Barn rewire',
  customerName: 'Demo Farm Ltd',
  timesheets: [
    {
      id: 't1',
      userId: 'u1',
      userName: 'Sam Spark',
      startedAt: new Date(2026, 10, 30, 9, 0).toISOString(),
      endedAt: new Date(2026, 10, 30, 10, 30).toISOString(),
      minutes: 90,
      source: 'timer',
      note: 'First fix, kitchen',
      invoiced: false,
    },
  ],
  lines: [
    {
      id: 'l2',
      position: 2,
      kind: 'material',
      description: 'Twin and earth 2.5mm',
      qtyMilli: 1500,
      unitCostPence: 1000,
      unitSellPence: 1300,
      totalPence: 1950,
      source: 'supplier_bill',
      invoiced: false,
    },
    {
      id: 'l1',
      position: 1,
      kind: 'labour',
      description: 'Labour',
      qtyMilli: 2000,
      unitCostPence: null,
      unitSellPence: 4500,
      totalPence: 9000,
      source: 'quote',
      invoiced: false,
    },
  ],
} as unknown as JobDetailDto;

const costing = {
  profit: {
    quotedPence: 9000,
    revenuePence: 9000,
    labourPence: 3000,
    chargeOutPence: 6750,
    materialsCostPence: 1500,
    invoicedPence: 0,
    creditUsedPence: 0,
    profitPence: -4500,
    expectedCostPence: 4500,
    expectedProfitPence: 4500,
  },
  quoted: { labourMinutes: 120, labourPence: 9000, materialsPence: 0, otherPence: 0 },
  labour: [
    {
      userId: 'u1',
      name: 'Sam Spark',
      minutes: 90,
      ratePence: 2000,
      rateIsDefault: false,
      costPence: 3000,
      chargeOutRatePence: 4500,
      chargeOutPence: 6750,
    },
  ],
  extraMaterialsSellPence: 1950,
  allRatesSet: true,
} as unknown as JobCostingDto;

describe('jobCostsCsv', () => {
  it('lists time and lines with cost and sell, then the totals', () => {
    const rows = jobCostsCsv(job, costing).split('\r\n');
    expect(rows.slice(0, 6)).toEqual([
      'J-0122 Barn rewire,,Demo Farm Ltd',
      '',
      'Section,Date,Item,Quantity,Unit,Cost each,Cost,Sell each,Sell',
      'Time,2026-11-30,"Sam Spark (First fix, kitchen)",1.50,h,20.00,30.00,45.00,67.50',
      'Quoted · Labour,,Labour,2,,,,45.00,90.00',
      'Supplier bill · Material,,Twin and earth 2.5mm,1.5,,10.00,15.00,13.00,19.50',
    ]);
    expect(rows).toContain('Total,,Profit so far,,,,-45.00');
    expect(rows).toContain('Total,,Expected profit,,,,45.00');
    expect(rows.some((r) => r.includes('credit'))).toBe(false);
  });
});
