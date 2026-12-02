import { expect, test } from '@playwright/test';

test('copy a quote to a new draft for another customer', async ({ page }) => {
  const get = async (p: string) => (await page.request.get(`/api${p}`)).json();
  const list = await get('/quotes?q=Barn%20rewire');
  const from = await get(`/quotes/${list.items[0].id}`);
  const other = (await get('/customers?q=Harbour%20View')).items[0];

  await page.goto(`/quotes/${from.id}`);
  await expect(page.getByRole('heading', { name: from.displayNumber })).toBeVisible();
  await page.getByRole('button', { name: 'Copy to a New Quote…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Copy Quote' });
  await expect(sheet.getByText(`${from.current.lines.length} lines and the notes`)).toBeVisible();
  await sheet.locator('select').first().selectOption(other.id);
  await sheet.getByLabel('Title').fill(`Copy test ${Date.now()}`);
  await sheet.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByText(new RegExp(`copied from ${from.displayNumber}`))).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(from.id));

  const id = page.url().split('/quotes/')[1]!;
  const made = await get(`/quotes/${id}`);
  expect(made).toMatchObject({ status: 'draft', customerId: other.id });
  expect(made.current.revision).toBe(1);
  expect(made.current.lines.map((l: { description: string }) => l.description)).toEqual(
    from.current.lines.map((l: { description: string }) => l.description),
  );
  // The original is untouched.
  const again = await get(`/quotes/${from.id}`);
  expect(again.status).toBe(from.status);
});
