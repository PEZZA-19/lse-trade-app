import { expect, test } from '@playwright/test';

test('Team Time: everyone’s week, then one person’s entries on the same week', async ({ page }) => {
  await page.goto('/more');
  await page.getByRole('link', { name: /Team Time/ }).click();
  await expect(page.getByRole('heading', { name: 'Team Time' })).toBeVisible();
  const people = page.getByRole('list', { name: 'Hours per person' });
  await expect(people.getByRole('link').first()).toBeVisible();

  // Last week, then into the first person: their page opens on that same week.
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByText(/^Week of /)).toBeVisible();
  const label = await page.getByText(/^Week of /).textContent();
  await people.getByRole('link').first().click();
  await expect(page.getByRole('heading', { name: /’s Time$/ })).toBeVisible();
  await expect(page.getByText(label!)).toBeVisible();
  await page.getByRole('button', { name: 'Team Time' }).click();
  await expect(page.getByText(label!)).toBeVisible();
});
