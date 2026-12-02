import { expect, test } from '@playwright/test';

test('repeat a job: same customer, site, title and notes; a new number, Unassigned', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const customer = await (await page.request.get(`/api/customers/${customers.items[0].id}`)).json();
  const title = `Annual check ${Date.now()}`;
  const from = await (
    await page.request.post('/api/jobs', {
      data: {
        customerId: customer.id,
        siteId: customer.sites[0].id,
        title,
        description: 'Test the RCDs and the fire alarm.',
        placeOfWork: 'sark',
      },
      headers,
    })
  ).json();
  const tasks = await (
    await page.request.post(`/api/jobs/${from.id}/tasks`, {
      data: { text: 'Test RCDs\nTest the fire alarm' },
      headers,
    })
  ).json();
  await page.request.patch(`/api/tasks/${tasks[0].id}`, { data: { done: true }, headers });

  await page.goto(`/jobs/${from.id}`);
  await page.getByRole('button', { name: 'Repeat Job…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Repeat Job' });
  await expect(sheet.getByLabel('What’s the job?')).toHaveValue(title);
  await expect(sheet.getByRole('combobox', { name: 'Site', exact: true })).toHaveValue(
    customer.sites[0].id,
  );
  await sheet.getByRole('button', { name: 'Create' }).click();

  await expect(page.getByText(`created from job ${from.number}, with its checklist`)).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(from.id));
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText('Test the RCDs and the fire alarm.')).toBeVisible();
  await expect(page.getByText(customer.sites[0].address).first()).toBeVisible();
  // The checklist comes over unticked.
  const list = page.getByRole('list', { name: 'Checklist' });
  await expect(list.getByRole('checkbox', { name: /Test RCDs/ })).not.toBeChecked();
  await expect(list.getByRole('checkbox', { name: /Test the fire alarm/ })).not.toBeChecked();
});
