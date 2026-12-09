import { expect, test } from '@playwright/test';

test('statements for everyone: from Invoices, one per customer who owes, and all in one PDF', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const post = async (p: string, data: unknown = {}) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const stamp = Date.now();
  const cust = await post('/customers', {
    name: `All Owe ${stamp}`,
    email: `all-owe-${stamp}@example.com`,
  });
  const q = await post('/quotes', {
    customerId: cust.id,
    title: `Lights ${stamp}`,
    lines: [{ kind: 'labour', description: 'Work', qtyMilli: 1000, unitPricePence: 7123 }],
  });
  await post(`/quotes/${q.id}/send`);
  await post(`/quotes/${q.id}/accept`, { acceptedOptions: [] });
  const job = await post(`/quotes/${q.id}/convert`);
  const inv = await post(`/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' });
  const approved = await page.request.post(`/api/invoices/${inv.id}/approve`, { headers });
  expect(approved.status()).toBe(200);

  await page.goto('/invoices');
  await page.getByRole('link', { name: /Statements for Everyone/ }).click();
  await expect(page.getByRole('heading', { name: 'Statements', level: 1 })).toBeVisible();
  const list = page.getByRole('list', { name: 'Customers who owe money' });
  const row = list.getByRole('button', { name: new RegExp(`All Owe ${stamp}`) });
  await expect(row).toContainText('1 invoice');
  await expect(row).toContainText('£71.23');

  await row.click();
  const sheet = page.getByRole('dialog', { name: `Statement · All Owe ${stamp}` });
  await expect(sheet.getByText('1 unpaid invoice')).toBeVisible();
  await expect(sheet.getByText('Total owed')).toBeVisible();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);

  // Not on a phone that can share files (as in this browser): the PDF is saved instead.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'All Statements in One PDF' }).click();
  expect((await download).suggestedFilename()).toMatch(/^Statements \d{4}-\d{2}-\d{2}\.pdf$/);
  await expect(page.getByText(/Saved Statements/)).toBeVisible();

  // Paid or draft views don't offer statements.
  await page.goto('/invoices');
  await page.getByRole('button', { name: 'Drafts', exact: true }).click();
  await expect(page.getByRole('link', { name: /Statements for Everyone/ })).toHaveCount(0);
});
