import { readFileSync } from 'node:fs';
import { readStoredZip } from '@lse/shared';
import { expect, test } from '@playwright/test';

test('Settings › Download All Data saves one ZIP of spreadsheets', async ({ page, isMobile }) => {
  test.skip(isMobile, 'On a phone it opens the share sheet; the download is checked on desktop.');
  await page.goto('/settings');
  const button = page.getByRole('button', { name: 'Download All Data' });
  await button.scrollIntoViewIfNeeded();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(
    /^Little Sark Electric data \d{4}-\d{2}-\d{2}\.zip$/,
  );
  await expect(page.getByText(/^Saved Little Sark Electric data/)).toBeVisible();
  await expect(page.getByText(/Last downloaded .+ by /)).toBeVisible();
  const files = readStoredZip(new Uint8Array(readFileSync(await download.path())));
  const names = files.map((f) => f.name.split('/').pop());
  expect(names).toEqual(
    expect.arrayContaining(['README.txt', 'customers.csv', 'jobs.csv', 'invoices.csv']),
  );
  const customers = new TextDecoder().decode(
    files.find((f) => f.name.endsWith('/customers.csv'))!.data as Uint8Array,
  );
  expect(customers).toContain('Demo Farm');
});
