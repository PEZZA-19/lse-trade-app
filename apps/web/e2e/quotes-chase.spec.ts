import { expect, test } from '@playwright/test';

test('Today lists sent quotes waiting a week or more', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const title = `Chase me ${Date.now()}`;
  const q = await (
    await page.request.post('/api/quotes', {
      data: {
        customerId: customers.items[0].id,
        title,
        lines: [{ kind: 'material', description: 'Fused spur', unitPricePence: 1250 }],
      },
      headers,
    })
  ).json();
  await page.request.post(`/api/quotes/${q.id}/send`, { data: {}, headers });
  const list = await (
    await page.request.get(`/api/quotes?status=sent&q=${encodeURIComponent(title)}`)
  ).json();
  expect(list.items[0].sentAt).toBeTruthy();

  // Today, it's too soon to chase this one.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);

  // Eight days on, it's waiting (oldest first, so older test quotes may come before it).
  await page.clock.setFixedTime(Date.now() + 8 * 86_400_000);
  await page.goto('/');
  const chase = page.getByRole('list', { name: 'Quotes to chase' });
  await expect(chase).toBeVisible();
  await expect(chase.getByText(/sent \d+ days ago/).first()).toBeVisible();

  // On the quote itself: one tap to ring whoever pays the bills.
  await page.goto(`/quotes/${q.id}`);
  const call = page.getByRole('link', { name: /^Call / });
  await expect(call).toHaveAttribute('href', /^tel:/);
  await expect(call).toContainText('Sent 8 days ago');
});
