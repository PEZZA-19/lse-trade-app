import { expect, test } from '@playwright/test';

test('a customer’s page shows their unpaid invoices and what they owe', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const post = async (p: string, data: unknown = {}) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const stamp = Date.now();
  const cust = await post('/customers', {
    name: `Owes ${stamp}`,
    email: `owes-${stamp}@example.com`,
  });
  const q = await post('/quotes', {
    customerId: cust.id,
    title: `Rewire ${stamp}`,
    lines: [{ kind: 'labour', description: 'Work', qtyMilli: 1000, unitPricePence: 12000 }],
  });
  await post(`/quotes/${q.id}/send`);
  await post(`/quotes/${q.id}/accept`, { acceptedOptions: [] });
  const job = await post(`/quotes/${q.id}/convert`);
  const inv = await post(`/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' });
  await post(`/invoices/${inv.id}/approve`);

  await page.goto(`/customers/${cust.id}`);
  const owed = page.getByRole('list', { name: 'Unpaid invoices' });
  await expect(owed.getByRole('link', { name: new RegExp(`Rewire ${stamp}`) })).toBeVisible();
  await expect(page.getByText('£120.00 owed, none overdue.')).toBeVisible();

  // The statement puts them on one page, ready to share.
  await owed.getByRole('button', { name: /Statement/ }).click();
  const sheet = page.getByRole('dialog', { name: `Statement · Owes ${stamp}` });
  await expect(sheet.getByText('1 unpaid invoice')).toBeVisible();
  await expect(sheet.getByRole('cell', { name: /Invoice .*Rewire/ })).toBeVisible();
  await expect(sheet.getByText('Total owed')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Share' })).toBeEnabled();
});
