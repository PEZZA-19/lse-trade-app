import { expect, test } from '@playwright/test';

test('save a checklist, then add it to a job in one tap', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  // Start from none, and put them back afterwards (other tests share the business).
  const before = await (await page.request.get('/api/checklist-templates')).json();
  await page.request.put('/api/checklist-templates', { data: [], headers });
  try {
    const stamp = Date.now();
    await page.goto('/more');
    await page.getByRole('link', { name: /Saved Checklists/ }).click();
    await expect(page.getByText('No saved checklists yet')).toBeVisible();
    await page.getByRole('button', { name: 'Add Checklist' }).click();
    const sheet = page.getByRole('dialog', { name: 'New Checklist' });
    await sheet.getByLabel('Name').fill(`PAT testing ${stamp}`);
    await sheet.getByLabel('Items').fill('1. Visual check\n2. Test\n3. Label and record');
    await expect(sheet.getByText('3 items.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`Saved “PAT testing ${stamp}”`)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Visual check · Test · Label and record/ }),
    ).toBeVisible();

    const cust = await (
      await page.request.post('/api/customers', { data: { name: `Saved ${stamp}` }, headers })
    ).json();
    const job = await (
      await page.request.post('/api/jobs', {
        data: { customerId: cust.id, title: `Office PAT ${stamp}` },
        headers,
      })
    ).json();
    await page.goto(`/jobs/${job.id}`);
    await page.getByRole('button', { name: 'Add to Checklist…' }).click();
    const add = page.getByRole('dialog', { name: 'Add to Checklist' });
    await add.getByRole('button', { name: new RegExp(`PAT testing ${stamp}`) }).click();
    await expect(add.getByLabel('Items')).toHaveValue('Visual check\nTest\nLabel and record');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('3 items added to the checklist')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Checklist' }).getByRole('checkbox')).toHaveCount(
      3,
    );
  } finally {
    await page.request.put('/api/checklist-templates', { data: before, headers });
  }
});
