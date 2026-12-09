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

    // Duplicate… starts a new saved checklist with the same items, named "… copy".
    await page.goto('/checklists');
    const saved = page.getByRole('list', { name: 'Saved checklists' });
    await saved.locator('button:not(.reorder-grip)').click();
    await page
      .getByRole('dialog', { name: 'Edit Checklist' })
      .getByRole('button', { name: 'Duplicate…' })
      .click();
    const dup = page.getByRole('dialog', { name: 'New Checklist' });
    await expect(dup.getByLabel('Name')).toHaveValue('PAT testing ' + stamp + ' copy');
    await expect(dup.getByLabel('Items')).toHaveValue('Visual check\nTest\nLabel and record');
    await dup.getByLabel('Name').fill('PAT testing ' + stamp + ' (annual)');
    await dup.getByRole('button', { name: 'Save' }).click();
    const rows = saved.locator('button:not(.reorder-grip)');
    await expect(
      rows.filter({ hasText: new RegExp('PAT testing ' + stamp + ' \\(annual\\)') }),
    ).toHaveCount(1);
    await expect(rows.filter({ hasText: new RegExp('PAT testing ' + stamp) })).toHaveCount(2);

    // The owner puts the saved checklists in order with the grip (arrow keys here).
    await saved
      .getByRole('button', { name: new RegExp('Move “PAT testing ' + stamp + ' \\(annual\\)”') })
      .focus();
    await page.keyboard.press('ArrowUp');
    await expect(
      page.getByText('“PAT testing ' + stamp + ' (annual)” moved to position 1'),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await saved.locator('li').allInnerTexts()).map((t) => t.split('\n')[0]).join(' | '),
      )
      .toBe('PAT testing ' + stamp + ' (annual) | PAT testing ' + stamp);

    // Deleting a saved checklist asks first; Back keeps it.
    await page.goto('/checklists');
    await page
      .getByRole('button', { name: new RegExp('^PAT testing ' + stamp + ' Visual') })
      .click();
    const edit = page.getByRole('dialog', { name: 'Edit Checklist' });
    await edit.getByRole('button', { name: 'Delete Checklist…' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete Checklist' });
    await expect(confirm.getByText(/already added to jobs stay/)).toBeVisible();
    await confirm.getByRole('button', { name: 'Back' }).click();
    await expect(edit).toBeVisible();
    await edit.getByRole('button', { name: 'Delete Checklist…' }).click();
    await confirm.getByRole('button', { name: 'Delete Checklist' }).click();
    await expect(page.getByText('Deleted “PAT testing ' + stamp + '”')).toBeVisible();
    // The duplicate stays; only the one deleted is gone.
    await expect(saved.locator('li')).toHaveCount(1);
    await expect(saved.locator('li')).toContainText('PAT testing ' + stamp + ' (annual)');
    // The job keeps the three items that came from it.
    await page.goto('/jobs/' + job.id);
    await expect(page.getByRole('list', { name: 'Checklist' }).getByRole('checkbox')).toHaveCount(
      3,
    );
  } finally {
    // Straight to the API (not through the page), with a short limit: if the test already timed
    // out and its page is being closed, a cleanup through page.request fails too and its error
    // replaces the real one in the report (seen 9 Dec 2026, when the computer stalled for 77 s).
    try {
      const cookie = (await page.context().cookies())
        .map((c) => c.name + '=' + c.value)
        .join('; ');
      const res = await fetch('http://127.0.0.1:8787/api/checklist-templates', {
        method: 'PUT',
        headers: { ...headers, cookie, 'content-type': 'application/json' },
        body: JSON.stringify(before),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) console.warn('Saved checklists not put back (' + res.status + ')');
    } catch (e) {
      console.warn('Saved checklists not put back', e);
    }
  }
});
