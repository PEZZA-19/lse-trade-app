import { expect, test } from '@playwright/test';

test('stock levels: track a count, see it under Low Stock, stop tracking', async ({ page }) => {
  await page.goto('/price-list');
  await page.getByPlaceholder('Search item, code or supplier').fill('GLD20');
  await page.getByRole('link', { name: /20mm SWA gland kit/ }).click();
  await expect(page.getByRole('heading', { name: '20mm SWA gland kit' })).toBeVisible();

  const sheet = page.getByRole('dialog', { name: 'Stock' });
  // Left tracked by an interrupted run: start from untracked.
  const change = page.getByRole('button', { name: 'Change Stock…' });
  if (await change.isVisible()) {
    await change.click();
    await sheet.getByRole('button', { name: 'Stop Tracking Stock' }).click();
  }
  await page.getByRole('button', { name: 'Track Stock…' }).click();
  await sheet.getByLabel('In stock').fill('-1');
  await expect(sheet.getByText('Enter a number, 0 or more')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('In stock').fill('3');
  await sheet.getByRole('button', { name: 'Used 1' }).click();
  await expect(sheet.getByLabel('In stock')).toHaveValue('2');
  await sheet.getByLabel('Reorder at').fill('5');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Stock saved')).toBeVisible();
  const stock = page.getByRole('list', { name: 'Stock' });
  await expect(stock).toContainText('Time to reorder');
  await expect(stock).toContainText('2 each');
  await expect(stock).toContainText('5 each');

  await page.goto('/more');
  await expect(page.getByRole('list', { name: 'Pricing' })).toContainText(/\d+ items? to reorder/);
  // Today says something needs reordering; it opens the Price List's Low Stock.
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Inbox' })
    .getByRole('link', { name: /to reorder/ })
    .click();
  await expect(page.getByRole('button', { name: /^Low Stock/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const list = page.getByRole('list', { name: 'Price list' });
  await expect(list).toContainText('20mm SWA gland kit');
  await expect(list).toContainText('2 in stock, reorder');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Reorder List Spreadsheet' }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('Reorder list.csv');

  // Topped up above the level: no longer low. Then stop tracking (leaves the seed as it was).
  await list.getByRole('link', { name: /20mm SWA gland kit/ }).click();
  await page.getByRole('button', { name: 'Change Stock…' }).click();
  await sheet.getByLabel('In stock').fill('12.5');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(stock).toContainText('12.5 each');
  await expect(stock).not.toContainText('Time to reorder');
  await page.getByRole('button', { name: 'Change Stock…' }).click();
  await sheet.getByRole('button', { name: 'Stop Tracking Stock' }).click();
  await expect(page.getByText('Stock no longer tracked')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Track Stock…' })).toBeVisible();
});
