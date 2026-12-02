import { expect, test } from '@playwright/test';

test('a job checklist: paste a list, tick items (with no signal too), reword and remove', async ({
  page,
  context,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const post = async (p: string, data: unknown = {}) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const stamp = Date.now();
  const cust = await post('/customers', { name: `Checklist ${stamp}` });
  const job = await post('/jobs', { customerId: cust.id, title: `Board swap ${stamp}` });

  await page.goto(`/jobs/${job.id}`);
  await page.getByRole('button', { name: 'Add to Checklist…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add to Checklist' });
  await sheet
    .getByLabel('Items')
    .fill('- Isolate the supply\n- Fit the new board\n- Test and certify');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('3 items added to the checklist')).toBeVisible();
  const list = page.getByRole('list', { name: 'Checklist' });
  const isolate = list.getByRole('checkbox', { name: /Isolate the supply/ });
  await expect(isolate).not.toBeChecked();
  await expect(page.getByText('0 of 3 done.')).toBeVisible();

  // Moving it to To Invoice with items open is allowed, with a reminder.
  await page.getByRole('button', { name: /^Stage / }).click();
  await page
    .getByRole('listbox', { name: 'Stage' })
    .getByRole('option', { name: 'To Invoice', exact: true })
    .click();
  await expect(
    page.getByText(`3 checklist items not ticked yet on job ${job.number}.`),
  ).toBeVisible();

  await isolate.click();
  await expect(isolate).toBeChecked();
  await expect(page.getByText('1 of 3 done.')).toBeVisible();
  await expect(isolate).toContainText(/Joe|Owner/);

  // No signal: the tick shows at once, marked as waiting, and is sent when back online.
  await context.setOffline(true);
  const fit = list.getByRole('checkbox', { name: /Fit the new board/ });
  await fit.click();
  await expect(page.getByText('No signal: the tick is saved on this phone')).toBeVisible();
  await expect(fit).toBeChecked();
  await expect(fit).toContainText('Waiting');
  await context.setOffline(false);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/jobs/${job.id}/tasks`)).json()).filter(
          (t: { doneAt: string | null }) => t.doneAt,
        ).length,
      { timeout: 15_000 },
    )
    .toBe(2);
  await expect(fit).not.toContainText('Waiting');

  // Put the last item first-but-one.
  await list.getByRole('button', { name: 'Edit task: Test and certify' }).click();
  await page
    .getByRole('dialog', { name: 'Edit Checklist Item' })
    .getByRole('button', { name: 'Move Up' })
    .click();
  await expect(list.getByRole('checkbox').nth(1)).toContainText('Test and certify');

  // Reword, then remove.
  await list.getByRole('button', { name: 'Edit task: Test and certify' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Checklist Item' });
  await edit.getByLabel('Item').fill('Test, certify and label');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('checkbox', { name: /Test, certify and label/ })).toBeVisible();
  await list.getByRole('button', { name: 'Edit task: Test, certify and label' }).click();
  await page.getByRole('button', { name: 'Remove from Checklist' }).click();
  await expect(page.getByText('All 2 done.')).toBeVisible();

  // The Jobs list shows how far through the checklist each job is.
  await page.goto(`/jobs?q=${encodeURIComponent(`Board swap ${stamp}`)}`);
  await expect(page.getByRole('link', { name: new RegExp(`Board swap ${stamp}`) })).toContainText(
    'Checklist 2/2',
  );
});
