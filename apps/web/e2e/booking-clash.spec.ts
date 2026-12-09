import { expect, test } from '@playwright/test';

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('booking someone who is already booked then warns, but still books', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const get = async (p: string) => (await page.request.get(`/api${p}`)).json();
  const post = async (p: string, data: unknown) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const customers = await get('/customers?q=Demo%20Farm');
  const sam = (await get('/members')).find((m: { name: string }) => m.name === 'Sam Spark');
  const first = await post('/jobs', { customerId: customers.items[0].id, title: 'Clash A' });
  const second = await post('/jobs', { customerId: customers.items[0].id, title: 'Clash B' });
  // A day far ahead, different per run, so earlier runs' bookings never get in the way.
  const day = new Date();
  day.setDate(day.getDate() + 400 + Math.floor(Math.random() * 3000));
  day.setHours(9, 0, 0, 0);
  await post(`/jobs/${first.id}/appointments`, {
    startsAt: day.toISOString(),
    endsAt: new Date(+day + 2 * 3600_000).toISOString(),
    userId: sam.userId,
  });

  await page.goto(`/jobs/${second.id}`);
  await page.getByRole('button', { name: 'Book appointment…' }).click();
  const sheet = page.getByRole('dialog', { name: `Book job ${second.number}` });
  await sheet.getByLabel('Date').fill(ymd(day));
  await sheet.getByLabel('Starts').fill('11:00');
  await sheet.getByLabel('Ends').fill('12:00');
  await sheet.getByLabel('Who').selectOption({ label: 'Sam Spark' });
  // Touching (09:00–11:00 then 11:00–12:00) is fine.
  await expect(sheet.getByTestId('clash-warning')).toHaveCount(0);
  await sheet.getByLabel('Starts').fill('10:00');
  const warning = sheet.getByTestId('clash-warning');
  await expect(warning).toContainText(
    `Sam Spark is already booked 09:00–11:00 on job ${first.number} (Clash A)`,
  );
  await expect(warning).toContainText('You can still book it.');
  // Nobody chosen: no warning.
  await sheet.getByLabel('Who').selectOption({ label: 'Anyone' });
  await expect(warning).toHaveCount(0);
  await sheet.getByLabel('Who').selectOption({ label: 'Sam Spark' });
  await sheet.getByRole('button', { name: 'Book' }).click();
  await expect(page.getByText(`Job ${second.number} booked`)).toBeVisible();
  expect((await get(`/jobs/${second.id}`)).appointments).toHaveLength(1);
});

test('with Stop double bookings on (Settings › Schedule), a clash cannot be booked', async ({
  page,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const get = async (p: string) => (await page.request.get('/api' + p)).json();
  const post = async (p: string, data: unknown) => page.request.post('/api' + p, { data, headers });
  const customers = await get('/customers?q=Demo%20Farm');
  const sam = (await get('/members')).find((m: { name: string }) => m.name === 'Sam Spark');
  const first = await (
    await post('/jobs', { customerId: customers.items[0].id, title: 'Lock A' })
  ).json();
  const second = await (
    await post('/jobs', { customerId: customers.items[0].id, title: 'Lock B' })
  ).json();
  const day = new Date();
  day.setDate(day.getDate() + 400 + Math.floor(Math.random() * 3000));
  day.setHours(9, 0, 0, 0);
  await post('/jobs/' + first.id + '/appointments', {
    startsAt: day.toISOString(),
    endsAt: new Date(+day + 2 * 3600_000).toISOString(),
    userId: sam.userId,
  });
  try {
    await page.goto('/settings');
    const lock = page.getByRole('switch', { name: 'Stop double bookings' });
    await expect(lock).not.toBeChecked();
    await lock.check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    expect((await get('/settings')).stopDoubleBooking).toBe(true);

    await page.goto('/jobs/' + second.id);
    await page.getByRole('button', { name: 'Book appointment…' }).click();
    const sheet = page.getByRole('dialog', { name: 'Book job ' + second.number });
    await sheet.getByLabel('Date').fill(ymd(day));
    await sheet.getByLabel('Starts').fill('10:00');
    await sheet.getByLabel('Ends').fill('12:00');
    await sheet.getByLabel('Who').selectOption({ label: 'Sam Spark' });
    await expect(sheet.getByTestId('clash-warning')).toContainText('Double bookings are stopped');
    await expect(sheet.getByRole('button', { name: 'Book' })).toBeDisabled();
    // The server refuses it too (e.g. a booking made on another phone).
    const r = await post('/jobs/' + second.id + '/appointments', {
      startsAt: new Date(+day + 3600_000).toISOString(),
      endsAt: new Date(+day + 3 * 3600_000).toISOString(),
      userId: sam.userId,
    });
    expect(r.status()).toBe(409);
    // Moving to a free time is fine.
    await sheet.getByLabel('Starts').fill('11:00');
    await sheet.getByRole('button', { name: 'Book' }).click();
    await expect(page.getByText('Job ' + second.number + ' booked')).toBeVisible();
  } finally {
    await page.request.patch('/api/settings', { data: { stopDoubleBooking: false }, headers });
  }
});
