import { expect, test } from '@playwright/test';

test('search from Today finds customers by site, jobs, quotes and invoices', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now().toString(36);
  const cust = await (
    await page.request.post('/api/customers', {
      data: { name: `Findme ${stamp}`, sites: [{ address: `Lane ${stamp}, Sark` }] },
      headers,
    })
  ).json();
  await page.request.post('/api/jobs', {
    data: { customerId: cust.id, siteId: cust.sites[0].id, title: `Porch light ${stamp}` },
    headers,
  });

  await page.goto('/home');
  const box = page.getByRole('searchbox', { name: /Search customers, jobs/ });
  // By the site's address: the customer and the job at that address.
  await box.fill(`Lane ${stamp}`);
  await expect(
    page.getByRole('list', { name: 'Customers found' }).getByText(`Findme ${stamp}`),
  ).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Jobs found' }).getByText(new RegExp(`Porch light ${stamp}`)),
  ).toBeVisible();
  // Today's own sections are hidden while searching, and come back when cleared.
  await expect(page.getByRole('group', { name: 'Create' })).toHaveCount(0);
  await box.fill('');
  await expect(page.getByRole('group', { name: 'Create' })).toBeVisible();

  // Quotes and invoices from the demo data.
  await box.fill('Demo Farm');
  await expect(page.getByRole('list', { name: 'Quotes found' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Invoices found' })).toBeVisible();

  await box.fill(`nothing-${stamp}`);
  await expect(page.getByText(`Nothing found for “nothing-${stamp}”`)).toBeVisible();

  // Open a result.
  await box.fill(`Findme ${stamp}`);
  await page.getByRole('list', { name: 'Customers found' }).getByText(`Findme ${stamp}`).click();
  await expect(page.getByRole('heading', { name: `Findme ${stamp}` })).toBeVisible();
});
