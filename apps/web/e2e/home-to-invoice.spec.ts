import { expect, test } from '@playwright/test';

test('Today lists finished jobs ready to invoice', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const title = `Ready ${Date.now()}`;
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title },
      headers,
    })
  ).json();
  const moved = await page.request.patch(`/api/jobs/${job.id}`, {
    data: { stageKey: 'to_invoice' },
    headers: { ...headers, 'if-match': String(job.version) },
  });
  expect(moved.ok()).toBe(true);

  await page.goto('/');
  const list = page.getByRole('list', { name: 'Jobs ready to invoice' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('link', { name: new RegExp(title) })).toBeVisible();

  // Once invoiced and complete, it leaves the list.
  await page.request.patch(`/api/jobs/${job.id}`, {
    data: { stageKey: 'complete' },
    headers: { ...headers, 'if-match': String(job.version + 1) },
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);
});
