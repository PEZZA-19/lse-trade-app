import { expect, test } from '@playwright/test';

test('a customer’s own quote chase time: set in Edit Customer, shown on their page, cleared', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', { data: { name: `Chase ${stamp}` }, headers })
  ).json();
  await page.goto(`/customers/${cust.id}`);
  const chaseRow = page.locator('main').getByText('Chase quotes', { exact: true });
  await expect(page.locator('main').getByText('Billing address')).toBeVisible();
  await expect(chaseRow).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  let sheet = page.getByRole('dialog', { name: 'Edit Customer' });
  await expect(sheet.getByLabel('Chase after')).toHaveValue('');
  await sheet.getByLabel('Chase after').selectOption('14');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(chaseRow).toBeVisible();
  await expect(page.locator('main').getByText('After 14 days')).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/customers/${cust.id}`)).json()).chaseAfterDays,
    )
    .toBe(14);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Customer' });
  await expect(sheet.getByLabel('Chase after')).toHaveValue('14');
  await sheet.getByLabel('Chase after').selectOption({ label: 'Usual (7 days)' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(chaseRow).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/customers/${cust.id}`)).json()).chaseAfterDays,
    )
    .toBeNull();
});
