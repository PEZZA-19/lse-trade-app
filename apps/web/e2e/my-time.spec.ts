import { expect, test } from '@playwright/test';

test('My Time shows my hours for the week, per day, and moves between weeks', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const title = `My time ${Date.now()}`;
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title },
      headers,
    })
  ).json();
  // A random 1 h 45 min slot last week (local time), so runs don't clash with each other.
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 + Math.floor(Math.random() * 7));
  d.setHours(0, 15 * Math.floor(Math.random() * 80), 0, 0);
  const hm = (x: Date) =>
    `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
  const r = await page.request.post(`/api/jobs/${job.id}/timesheets`, {
    data: {
      startedAt: d.toISOString(),
      endedAt: new Date(+d + 105 * 60_000).toISOString(),
      note: 'Survey',
    },
    headers,
  });
  expect(r.status()).toBe(201);

  await page.goto('/more');
  await page.getByRole('link', { name: /My Time/ }).click();
  await expect(page.getByRole('heading', { name: 'My Time' })).toBeVisible();
  await expect(page.getByText('This week')).toBeVisible();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByText(/^Week of /)).toBeVisible();
  const row = page.getByRole('link', { name: new RegExp(title) });
  await expect(row).toContainText(`${hm(d)}–${hm(new Date(+d + 105 * 60_000))}`);
  await expect(row).toContainText('Survey');
  await expect(row).toContainText('1 h 45 min');
  await page.getByRole('button', { name: 'Back to this week' }).click();
  await expect(page.getByText('This week')).toBeVisible();
  // Tidy up, so the next run can log the same slot again.
  const ts = (await r.json()).timesheets[0].id;
  await page.request.delete(`/api/timesheets/${ts}`, { headers });
});
