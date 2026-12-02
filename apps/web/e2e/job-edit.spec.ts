import { expect, test } from '@playwright/test';

test('edit a job’s title, site, place and description; offline it waits and syncs', async ({
  page,
  context,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `Job Edit ${stamp}`,
        sites: [{ address: 'La Rue, Sark' }, { label: 'Shed', address: 'Le Port, Sark' }],
      },
      headers,
    })
  ).json();
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: cust.id, siteId: cust.sites[0].id, title: 'Fault find' },
      headers,
    })
  ).json();

  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  let sheet = page.getByRole('dialog', { name: 'Edit Job' });
  await sheet.getByLabel('Title', { exact: true }).fill('');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('Title', { exact: true }).fill('Fault find: shed lights');
  await sheet.locator('select').first().selectOption({ label: 'Shed · Le Port, Sark' });
  await sheet.locator('select').nth(1).selectOption({ label: 'Guernsey' });
  await sheet.getByLabel('Description').fill('Trips when it rains');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`Job ${job.number} saved`)).toBeVisible();
  await expect(page.getByText('Fault find: shed lights').first()).toBeVisible();
  await expect(page.getByText(`Job Edit ${stamp} · Le Port, Sark · Guernsey`)).toBeVisible();
  await expect(page.getByText('Trips when it rains')).toBeVisible();

  // No signal: saved on the phone, shown at once, sent when back online.
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  sheet = page.getByRole('dialog', { name: 'Edit Job' });
  await sheet.getByLabel('Title', { exact: true }).fill('Fault find: shed and barn');
  await sheet.locator('select').first().selectOption({ label: 'La Rue, Sark' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`No signal: job ${job.number} is saved on this phone`)).toBeVisible();
  await expect(page.getByText('Fault find: shed and barn').first()).toBeVisible();
  await expect(page.getByText(`Job Edit ${stamp} · La Rue, Sark · Guernsey`)).toBeVisible();
  let saved = await (await page.request.get(`/api/jobs/${job.id}`)).json();
  expect(saved.title).toBe('Fault find: shed lights');
  await context.setOffline(false);
  await expect
    .poll(async () => (await (await page.request.get(`/api/jobs/${job.id}`)).json()).title, {
      timeout: 15_000,
    })
    .toBe('Fault find: shed and barn');
  saved = await (await page.request.get(`/api/jobs/${job.id}`)).json();
  expect(saved).toMatchObject({
    siteId: cust.sites[0].id,
    placeOfWork: 'guernsey',
    description: 'Trips when it rains',
  });
});

test('the job shows the site’s access notes, the customer’s notes and who to call', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `Call Test ${stamp}`,
        phone: '01481 830999',
        notes: 'Dog in the yard: knock first',
        sites: [{ address: 'La Rue, Sark', notes: 'Gate code 4321' }],
        contacts: [{ name: 'Pat Tenant', role: 'site_contact', phone: '07781 555000' }],
      },
      headers,
    })
  ).json();
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: cust.id, siteId: cust.sites[0].id, title: 'No power' },
      headers,
    })
  ).json();
  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByText('Gate code 4321')).toBeVisible();
  await expect(page.getByText('Dog in the yard: knock first')).toBeVisible();
  await expect(page.getByRole('link', { name: /Call Pat Tenant/ })).toHaveAttribute(
    'href',
    'tel:07781 555000',
  );
  await expect(
    page.getByRole('link', { name: new RegExp(`Call Call Test ${stamp}`) }),
  ).toHaveAttribute('href', 'tel:01481 830999');
  // Directions to the site: Apple Maps on an iPhone, Google Maps elsewhere.
  await expect(page.getByRole('link', { name: /Directions/ })).toHaveAttribute(
    'href',
    /^https:\/\/(maps\.apple\.com\/\?daddr=|www\.google\.com\/maps\/dir\/\?api=1&destination=)La%20Rue%2C%20Sark$/,
  );
});
