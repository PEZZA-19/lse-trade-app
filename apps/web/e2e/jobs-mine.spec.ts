import { expect, test } from '@playwright/test';

test('Jobs › Mine lists the active jobs assigned to me', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const me = await (await page.request.get('/api/me')).json();
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const stamp = Date.now();
  const make = async (title: string) =>
    (
      await page.request.post('/api/jobs', {
        data: { customerId: customers.items[0].id, title },
        headers,
      })
    ).json();
  const mine = await make(`Mine ${stamp}`);
  await make(`Someone else ${stamp}`);
  await page.request.post(`/api/jobs/${mine.id}/assignees`, {
    data: { userId: me.user.id },
    headers,
  });

  await page.goto('/jobs');
  await page.getByRole('button', { name: 'Mine', exact: true }).click();
  await page.getByRole('searchbox').fill(String(stamp));
  await expect(page.getByText(`Mine ${stamp}`)).toBeVisible();
  await expect(page.getByText(`Someone else ${stamp}`)).toHaveCount(0);
});
