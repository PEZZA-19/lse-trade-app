import { expect, test } from '@playwright/test';

test('Today shows money overdue and opens the overdue invoices', async ({ page }) => {
  const inv = (id: string, balancePence: number) => ({
    id,
    number: `INV-${id}`,
    jobId: id,
    jobNumber: '1',
    jobTitle: 'Test',
    customerName: 'Test',
    status: 'issued',
    displayStatus: 'overdue',
    source: 'job',
    quoteMode: null,
    issueDate: '2026-10-01',
    dueDate: '2026-10-31',
    totalPence: balancePence,
    paidPence: 0,
    creditedPence: 0,
    balancePence,
    createdAt: '2026-10-01T09:00:00.000Z',
    version: 1,
  });
  await page.route('**/api/invoices?filter=overdue', (r) =>
    r.fulfill({ json: [inv('a', 12000), inv('b', 3050)] }),
  );
  await page.goto('/home');
  const tile = page.getByRole('link', { name: /£150\.50\s*Overdue on 2 invoices/ });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(page).toHaveURL(/\/invoices\?filter=overdue/);
  await expect(page.getByRole('button', { name: 'Overdue', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
