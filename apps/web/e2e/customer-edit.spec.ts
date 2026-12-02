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

test('add a site and contact, change one and delete another with no signal; synced once later', async ({
  page,
  context,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `Offline Parts ${stamp}`,
        sites: [{ address: 'Rue du Moulin, Sark' }],
        contacts: [
          { name: 'Sam Keep', role: 'site_contact' },
          { name: 'Lee Gone', role: 'site_contact' },
        ],
      },
      headers,
    })
  ).json();
  const read = async () => (await page.request.get(`/api/customers/${cust.id}`)).json();
  await page.goto(`/customers/${cust.id}`);
  await expect(page.getByRole('heading', { name: `Offline Parts ${stamp}` })).toBeVisible();
  await context.setOffline(true);

  // Add a site.
  await page.getByRole('button', { name: 'Add site' }).click();
  let sheet = page.getByRole('dialog', { name: 'New Site' });
  await sheet.getByLabel('Address').fill('Le Port, Sark');
  await sheet.getByLabel('Name').fill('Boat shed');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(/No signal: Site added on this phone/)).toBeVisible();
  await expect(page.getByTestId('pending-row').filter({ hasText: 'Boat shed' })).toContainText(
    'Waiting',
  );

  // Add a contact.
  await page.getByRole('button', { name: 'Add contact' }).click();
  sheet = page.getByRole('dialog', { name: 'New Contact' });
  await sheet.getByLabel('Name').fill('Jo New');
  await sheet.getByLabel('Phone').fill('07781 000111');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('pending-row').filter({ hasText: 'Jo New' })).toBeVisible();

  // Change the site and one contact; delete the other.
  await page.getByRole('button', { name: /Rue du Moulin/ }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Site' });
  await sheet.getByLabel('Access notes').fill('Gate code 1234');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /Rue du Moulin/ })).toContainText('Waiting');
  await expect(page.getByRole('button', { name: /Rue du Moulin/ })).toContainText('Gate code 1234');
  await page.getByRole('button', { name: /Sam Keep/ }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Contact' });
  await sheet.getByLabel('Phone').fill('07781 222333');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /Sam Keep/ })).toContainText('07781 222333');
  await page.getByRole('button', { name: /Lee Gone/ }).click();
  await page.getByRole('button', { name: 'Delete Contact…' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Contact' })
    .getByRole('button', { name: 'Delete Lee Gone' })
    .click();
  await expect(page.getByRole('button', { name: /Lee Gone/ })).toHaveCount(0);

  // Nothing has reached the server yet.
  const before = await read();
  expect(before.sites).toHaveLength(1);
  expect(before.contacts).toHaveLength(2);

  await context.setOffline(false);
  // Everything is sent in the order it was done (the delete is last).
  await expect
    .poll(
      async () =>
        (await read()).contacts
          .map((p: { name: string }) => p.name)
          .sort()
          .join(),
      { timeout: 15_000 },
    )
    .toBe('Jo New,Sam Keep');
  const after = await read();
  expect(after.sites.find((s: { label: string }) => s.label === 'Boat shed')).toBeTruthy();
  expect(after.sites.find((s: { notes: string }) => s.notes === 'Gate code 1234')).toBeTruthy();
  expect(after.contacts.map((p: { name: string }) => p.name).sort()).toEqual([
    'Jo New',
    'Sam Keep',
  ]);
  expect(after.contacts.find((p: { name: string }) => p.name === 'Sam Keep').phone).toBe(
    '07781 222333',
  );
  await expect(page.getByTestId('pending-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Boat shed/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Jo New/ })).toBeVisible();
});
