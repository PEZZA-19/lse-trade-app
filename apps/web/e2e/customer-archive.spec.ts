import { expect, test } from '@playwright/test';

test('archive a customer, find them under Archived Customers, and restore them', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const name = `Archive Me ${Date.now()}`;
  const cust = await (
    await page.request.post('/api/customers', { data: { name }, headers })
  ).json();

  await page.goto(`/customers/${cust.id}`);
  await page.getByRole('button', { name: 'Archive Customer…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Archive Customer' });
  await sheet.getByRole('button', { name: `Archive ${name}` }).click();
  await expect(page.getByText(`${name} archived`)).toBeVisible();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();

  // Gone from the list and its search; listed under Archived Customers.
  await page.goto('/customers');
  await page.getByRole('searchbox').fill(name);
  await expect(page.getByText(`No customer matches “${name}”.`)).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.getByRole('link', { name: 'Archived Customers' }).click();
  await expect(page.getByRole('heading', { name: 'Archived Customers' })).toBeVisible();
  await page.getByRole('searchbox').fill(name);
  await page.getByRole('link', { name: new RegExp(name) }).click();

  await page.getByRole('button', { name: 'Restore Customer' }).click();
  await expect(page.getByText(`${name} restored`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archive Customer…' })).toBeVisible();
  const saved = await (await page.request.get(`/api/customers/${cust.id}`)).json();
  expect(saved.archivedAt).toBeNull();
});
