import { expect, test } from '@playwright/test';

test('a customer with many jobs shows the newest five, then all on a tap', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const stamp = Date.now();
  const customer = await (
    await page.request.post('/api/customers', { data: { name: `Regular ${stamp}` }, headers })
  ).json();
  for (let i = 1; i <= 6; i++)
    await page.request.post('/api/jobs', {
      data: { customerId: customer.id, title: `Visit ${i}` },
      headers,
    });

  await page.goto(`/customers/${customer.id}`);
  const jobs = page.locator('section', { has: page.getByRole('heading', { name: 'Jobs' }) });
  await expect(jobs.getByRole('link')).toHaveCount(5);
  await expect(jobs.getByRole('link', { name: /Visit 6/ })).toBeVisible();
  await jobs.getByRole('button', { name: 'Show All 6 Jobs' }).click();
  await expect(jobs.getByRole('link')).toHaveCount(6);
  await expect(jobs.getByRole('link', { name: /Visit 1/ })).toBeVisible();
});
