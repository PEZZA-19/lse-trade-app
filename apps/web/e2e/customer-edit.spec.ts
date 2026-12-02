import { expect, test } from '@playwright/test';

test('edit a customer, a site and a contact, then delete the contact', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `Edit Test ${stamp}`,
        sites: [{ address: 'La Rue, Sark' }],
        contacts: [{ name: 'Pat Example', role: 'site_contact' }],
      },
      headers,
    })
  ).json();

  await page.goto(`/customers/${cust.id}`);
  await expect(page.getByRole('heading', { name: `Edit Test ${stamp}` })).toBeVisible();

  // Customer details.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  let sheet = page.getByRole('dialog', { name: 'Edit Customer' });
  await sheet.getByLabel('Name').fill(`Edit Test ${stamp} Ltd`);
  await sheet.getByLabel('Phone').fill('01481 832000');
  await sheet.getByLabel('Markup (%)').fill('1000');
  await expect(sheet.getByText('Between 0% and 900%')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('Markup (%)').fill('25');
  await sheet.getByLabel('Notes').fill('Dog in the garden');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: `Edit Test ${stamp} Ltd` })).toBeVisible();
  await expect(page.getByText('01481 832000')).toBeVisible();
  await expect(page.getByText('1.25×')).toBeVisible();
  await expect(page.getByText('Dog in the garden')).toBeVisible();

  // A site.
  await page.getByRole('button', { name: /La Rue, Sark/ }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Site' });
  await sheet.getByLabel('Name', { exact: true }).fill('Workshop');
  await sheet.getByLabel('Access notes').fill('Key in the shed');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  const site = page.getByRole('button', { name: /Workshop/ });
  await expect(site).toContainText('La Rue, Sark · Key in the shed');

  // A contact.
  await page.getByRole('button', { name: /Pat Example/ }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Contact' });
  await sheet.getByLabel('Phone').fill('07781 123456');
  await sheet.locator('select').nth(1).selectOption({ label: 'Workshop' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: /Pat Example/ })).toContainText(
    '07781 123456 · Workshop',
  );

  // Delete it, with a confirmation step.
  await page.getByRole('button', { name: /Pat Example/ }).click();
  await page.getByRole('button', { name: 'Delete Contact…' }).click();
  sheet = page.getByRole('dialog', { name: 'Delete Contact' });
  await sheet.getByRole('button', { name: 'Delete Pat Example' }).click();
  await expect(page.getByText('Pat Example deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: /Pat Example/ })).toHaveCount(0);

  const saved = await (await page.request.get(`/api/customers/${cust.id}`)).json();
  expect(saved).toMatchObject({
    phone: '01481 832000',
    markupBp: 12500,
    notes: 'Dog in the garden',
  });
  expect(saved.sites[0]).toMatchObject({ label: 'Workshop', notes: 'Key in the shed' });
  expect(saved.contacts).toHaveLength(0);
});

test('change a customer’s details with no signal: waiting, then synced', async ({
  page,
  context,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', { data: { name: `Offline Edit ${stamp}` }, headers })
  ).json();
  await page.goto(`/customers/${cust.id}`);
  await expect(page.getByRole('heading', { name: `Offline Edit ${stamp}` })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit Customer' });
  await sheet.getByLabel('Phone').fill('01481 832111');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/No signal: Offline Edit .* is saved on this phone/)).toBeVisible();
  await expect(page.getByText('01481 832111')).toBeVisible();
  await expect(page.getByText('Waiting to sync')).toBeVisible();
  expect((await (await page.request.get(`/api/customers/${cust.id}`)).json()).phone).toBeNull();
  await context.setOffline(false);
  await expect
    .poll(async () => (await (await page.request.get(`/api/customers/${cust.id}`)).json()).phone, {
      timeout: 15_000,
    })
    .toBe('01481 832111');
  await expect(page.getByText('Waiting to sync')).toHaveCount(0);
});
