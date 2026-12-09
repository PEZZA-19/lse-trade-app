import { expect, test } from '@playwright/test';

test('a note typed but not added is kept on the phone through closing and reloading', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title: 'Draft note ' + Date.now() },
      headers,
    })
  ).json();

  await page.goto('/jobs/' + job.id);
  await page.getByRole('button', { name: 'Add Note…' }).click();
  let sheet = page.getByRole('dialog', { name: 'Add Note' });
  await sheet.getByLabel('Note').fill('Key is in the meter box');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();

  await page.getByRole('button', { name: 'Add Note…' }).click();
  sheet = page.getByRole('dialog', { name: 'Add Note' });
  await expect(sheet.getByLabel('Note')).toHaveValue('Key is in the meter box');
  await expect(sheet.getByTestId('draft-hint')).toContainText('Not added yet');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Note added')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Job notes' })).toContainText(
    'Key is in the meter box',
  );

  // Added, so the next note starts empty.
  await page.getByRole('button', { name: 'Add Note…' }).click();
  sheet = page.getByRole('dialog', { name: 'Add Note' });
  await expect(sheet.getByLabel('Note')).toHaveValue('');
  await expect(sheet.getByTestId('draft-hint')).toHaveCount(0);
  // Clear throws a kept draft away.
  await sheet.getByLabel('Note').fill('Not needed');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Add Note…' }).click();
  sheet = page.getByRole('dialog', { name: 'Add Note' });
  await sheet.getByRole('button', { name: 'Clear' }).click();
  await expect(sheet.getByLabel('Note')).toHaveValue('');
});

test('a phone enquiry being typed is kept through closing the sheet, and cleared once added', async ({
  page,
}) => {
  const name = 'Draft Caller ' + Date.now();
  await page.goto('/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).click();
  let sheet = page.getByRole('dialog', { name: 'New Enquiry' });
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('Phone').fill('07700 900123');
  await sheet.getByLabel('What they need').fill('Outside light keeps tripping');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'New enquiry' }).click();
  sheet = page.getByRole('dialog', { name: 'New Enquiry' });
  await expect(sheet.getByLabel('Name')).toHaveValue(name);
  await expect(sheet.getByLabel('What they need')).toHaveValue('Outside light keeps tripping');
  await expect(sheet.getByTestId('draft-hint')).toBeVisible();
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page).toHaveURL(/\/enquiries\/[0-9a-f-]+$/);
  await page.goto('/enquiries');
  await page.getByRole('button', { name: 'New enquiry' }).click();
  sheet = page.getByRole('dialog', { name: 'New Enquiry' });
  await expect(sheet.getByLabel('Name')).toHaveValue('');
  await expect(sheet.getByTestId('draft-hint')).toHaveCount(0);
});

test('a new customer being typed is kept through a reload, and cleared once added', async ({
  page,
}) => {
  const name = 'Draft Customer ' + Date.now();
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Add customer' }).click();
  let sheet = page.getByRole('dialog', { name: 'New Customer' });
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('Phone').fill('07700 900456');
  await page.reload();
  await page.getByRole('button', { name: 'Add customer' }).click();
  sheet = page.getByRole('dialog', { name: 'New Customer' });
  await expect(sheet.getByLabel('Name')).toHaveValue(name);
  await expect(sheet.getByLabel('Phone')).toHaveValue('07700 900456');
  await expect(sheet.getByTestId('draft-hint')).toBeVisible();
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(name + ' added')).toBeVisible();
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Add customer' }).click();
  sheet = page.getByRole('dialog', { name: 'New Customer' });
  await expect(sheet.getByLabel('Name')).toHaveValue('');
});
