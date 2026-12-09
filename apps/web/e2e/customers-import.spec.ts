import { expect, test } from '@playwright/test';

test('import customers from a spreadsheet: preview first, people already here are left out', async ({
  page,
}) => {
  const name = 'Imported Example ' + Date.now();
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Import from a Spreadsheet…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Import Customers' });
  // A blank template with the usual headings.
  const [tpl] = await Promise.all([
    page.waitForEvent('download'),
    sheet.getByRole('button', { name: 'Get a Blank Template' }).click(),
  ]);
  expect(tpl.suggestedFilename()).toBe('Customers template.csv');
  await sheet
    .getByRole('textbox', { name: 'CSV' })
    .fill(
      [
        'First name,Surname,Email,Town',
        name + ',Person,,Sark',
        'Demo Farm Ltd,,,',
        ',,nobody@example.test,',
      ].join('\n'),
    );
  await sheet.getByRole('button', { name: 'Preview' }).click();
  await expect(sheet.getByText('Nothing is saved yet')).toBeVisible();
  await expect(sheet.getByRole('list', { name: 'Import summary' })).toContainText(
    '1 to add · 2 left out',
  );
  await expect(sheet.getByRole('list', { name: 'Customers to add' })).toContainText(
    name + ' Person',
  );
  const left = sheet.getByRole('list', { name: 'Lines left out' });
  await expect(left).toContainText('Already in the app: Demo Farm Ltd');
  await expect(left).toContainText('Line 4 · No name');
  await sheet.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByText('Imported 1 customer · 1 already in the app')).toBeVisible();
  await page.getByPlaceholder('Search name, phone, email or address').fill(name);
  await expect(page.getByRole('link', { name: new RegExp(name + ' Person') })).toBeVisible();
});
