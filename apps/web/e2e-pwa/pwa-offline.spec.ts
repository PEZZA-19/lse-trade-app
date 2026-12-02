import { expect, test } from '@playwright/test';
import { signInThroughUi } from '../e2e/sign-in';

test('production build: app reopens offline with cached jobs', async ({ page, context }) => {
  await signInThroughUi(page);
  await page.goto('/jobs?q=Barn%20rewire'); // first page, however many test jobs
  await expect(page.getByText('Barn rewire and LED lighting', { exact: true })).toBeVisible();
  // Let the service worker take control and the cache persist.
  await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 })
    .catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 15000,
  });
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Jobs', level: 1 })).toBeVisible();
  await expect(page.getByText('You’re offline.')).toBeVisible();
  await expect(page.getByText('Barn rewire and LED lighting', { exact: true })).toBeVisible();
});

test('after a reload with no signal, unsent changes still show: stage on the list, booking on the Schedule', async ({
  page,
  context,
}) => {
  await signInThroughUi(page);
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const title = `PWA overlay ${Date.now()}`;
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title },
      headers,
    })
  ).json();
  await page.goto('/jobs');
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.waitForTimeout(1500); // the list is written to the device about once a second
  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 })
    .catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 15000,
  });
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();

  await context.setOffline(true);
  // Stage change and a booking, both with no signal.
  await page.getByRole('button', { name: /^Stage / }).click();
  await page
    .getByRole('listbox', { name: 'Stage' })
    .getByRole('option', { name: 'On Hold' })
    .click();
  await expect(page.getByText(/on this device\. It will sync/)).toBeVisible();
  const day = new Date();
  day.setDate(day.getDate() + 1);
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  await page.getByRole('button', { name: 'Book appointment…' }).click();
  const sheet = page.getByRole('dialog', { name: `Book job ${job.number}` });
  await sheet.getByLabel('Date').fill(ymd);
  await sheet.getByLabel('Starts').fill('15:00');
  await sheet.getByLabel('Ends').fill('16:00');
  await sheet.getByRole('button', { name: 'Book' }).click();
  await expect(page.getByText(/will be booked when you’re back online/)).toBeVisible();
  await page.waitForTimeout(1500); // the cache is written to the device about once a second

  // Reload with no signal: the app comes back from the device with the changes on top.
  await page.reload();
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stage On Hold' })).toBeVisible();
  await expect(page.getByText('Waiting to sync').first()).toBeVisible();
  await page.goto('/jobs');
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(row.getByText('On Hold', { exact: true })).toBeVisible();
  await expect(row.getByText(/Waiting to sync/)).toBeVisible();
  await page.goto(`/schedule?view=day&date=${ymd}`);
  await expect(
    page.getByRole('button', {
      name: new RegExp(`${job.number} · ${title} 15:00–16:00.*waiting to sync`),
    }),
  ).toBeVisible();

  await context.setOffline(false);
  await expect
    .poll(async () => {
      const j = await (await page.request.get(`/api/jobs/${job.id}`)).json();
      return `${j.stage.name}/${j.appointments.length}`;
    })
    .toBe('On Hold/1');
});

test('after a reload with no signal, a changed site and a waiting photo still show', async ({
  page,
  context,
}) => {
  await signInThroughUi(page);
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const cust = await (
    await page.request.post('/api/customers', {
      data: {
        name: `PWA Site ${stamp}`,
        sites: [{ address: 'La Rue, Sark' }, { label: 'Shed', address: 'Le Port, Sark' }],
      },
      headers,
    })
  ).json();
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: cust.id, siteId: cust.sites[0].id, title: 'Shed lights' },
      headers,
    })
  ).json();
  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 })
    .catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 15000,
  });
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit Job' });
  await sheet.locator('select').first().selectOption({ label: 'Shed · Le Port, Sark' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/is saved on this phone/)).toBeVisible();
  await page.getByTestId('photo-input').setInputFiles({
    name: 'board.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  const add = page.getByRole('dialog', { name: 'Add Photo' });
  await add.getByLabel('Caption').fill('Board');
  await add.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByTestId('pending-photo')).toHaveCount(1);
  await page.waitForTimeout(1500); // the cache is written to the device about once a second

  await page.reload();
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await expect(page.getByText(`PWA Site ${stamp} · Le Port, Sark`)).toBeVisible();
  await expect(page.getByRole('img', { name: /Board: Waiting/ })).toBeVisible();

  await context.setOffline(false);
  await expect
    .poll(async () => (await (await page.request.get(`/api/jobs/${job.id}/photos`)).json()).length)
    .toBe(1);
  expect((await (await page.request.get(`/api/jobs/${job.id}`)).json()).siteId).toBe(
    cust.sites[1].id,
  );
});
