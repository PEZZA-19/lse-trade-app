import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('Quote vs Actual › Job Costs Spreadsheet saves every time entry and line as a CSV', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'On a phone it opens the share sheet; the download is checked on desktop.');
  await page.goto('/reports');
  await page.getByRole('button', { name: 'This Year' }).click();
  await page
    .getByRole('list', { name: 'Profit per job' })
    .getByRole('link', { name: /Barn rewire/ })
    .click();
  const button = page.getByRole('button', { name: /Job Costs Spreadsheet/ });
  await button.scrollIntoViewIfNeeded();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^.+ costs\.csv$/);
  const csv = readFileSync(await download.path(), 'utf8');
  expect(csv).toContain('Barn rewire');
  expect(csv).toContain('Section,Date,Item,Quantity,Unit,Cost each,Cost,Sell each,Sell');
  expect(csv).toMatch(/\r\nTime,\d{4}-\d{2}-\d{2},/);
  expect(csv).toContain('Total,,Expected profit,');
});
