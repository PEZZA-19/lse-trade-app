import { expect, test } from '@playwright/test';

test('a sent invoice offers a call to the bill payer to chase it', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const post = async (p: string, data: unknown = {}) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const stamp = Date.now();
  const cust = await post('/customers', {
    name: `Chase ${stamp}`,
    phone: '01481 830111',
    email: `chase-${stamp}@example.com`,
    contacts: [
      { name: 'Sam Payer', role: 'bill_payer', phone: '07781 555222', email: 'sam@example.com' },
    ],
  });
  const q = await post('/quotes', {
    customerId: cust.id,
    title: `Lights ${stamp}`,
    lines: [{ kind: 'labour', description: 'Work', qtyMilli: 1000, unitPricePence: 9000 }],
  });
  await post(`/quotes/${q.id}/send`);
  await post(`/quotes/${q.id}/accept`, { acceptedOptions: [] });
  const job = await post(`/quotes/${q.id}/convert`);
  const inv = await post(`/jobs/${job.id}/invoices`, { source: 'quote', mode: 'whole' });
  await post(`/invoices/${inv.id}/approve`);

  // Approved but not sent yet: nothing to chase.
  await page.goto(`/invoices/${inv.id}`);
  await expect(page.getByRole('heading', { name: /Invoice/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Call Sam Payer/ })).toHaveCount(0);

  await post(`/invoices/${inv.id}/mark-sent`);
  await page.reload();
  const call = page.getByRole('link', { name: /Call Sam Payer/ });
  await expect(call).toHaveAttribute('href', 'tel:07781 555222');
  await expect(call).toContainText(/Due \d+ \w+/);
});
