import { expect, test } from '@playwright/test';

test('customer signs off a job on the screen; saved with its photos', async ({ page }) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const customers = await (await page.request.get('/api/customers?q=Demo%20Farm')).json();
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title: `Sign-off ${Date.now()}` },
      headers,
    })
  ).json();

  await page.goto(`/jobs/${job.id}`);
  await page.getByRole('button', { name: 'Customer Sign-off…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Customer Sign-off' });
  const save = sheet.getByRole('button', { name: 'Save' });
  await sheet.getByLabel('Name').fill('Sam Sample');
  await expect(save).toBeDisabled(); // nothing signed yet

  const pad = sheet.getByTestId('signature-pad');
  await pad.scrollIntoViewIfNeeded();
  // A finger stroke, as pointer events (works the same on the phone and desktop projects).
  const stroke = async (points: number[][]) => {
    const box = (await pad.boundingBox())!;
    const at = ([x, y]: number[]) => ({
      clientX: box.x + x!,
      clientY: box.y + y!,
      pointerId: 7,
      bubbles: true,
    });
    await pad.dispatchEvent('pointerdown', at(points[0]!));
    for (const p of points.slice(1)) await pad.dispatchEvent('pointermove', at(p));
    await pad.dispatchEvent('pointerup', at(points.at(-1)!));
  };
  await stroke([
    [30, 120],
    [60, 60],
    [90, 130],
    [140, 50],
    [200, 110],
  ]);
  await expect(pad).toHaveAccessibleName('Signature');

  // Clear empties the pad; sign again.
  await sheet.getByRole('button', { name: 'Clear' }).click();
  await expect(pad).toHaveAccessibleName('Sign here');
  await expect(save).toBeDisabled();
  await stroke([
    [30, 100],
    [100, 80],
    [180, 60],
  ]);
  // Off unless ticked: here the job is finished, so it moves to To Invoice.
  const finish = sheet.getByRole('switch', { name: 'Move the job to To Invoice' });
  await expect(finish).not.toBeChecked();
  await finish.check();
  await save.click();

  await expect(page.getByText('Sign-off saved with the job’s photos')).toBeVisible();
  await expect(
    page
      .getByRole('list', { name: 'Job photos' })
      .getByRole('button', { name: /^Signed off by Sam Sample, / }),
  ).toBeVisible();
  await expect
    .poll(
      async () => (await (await page.request.get(`/api/jobs/${job.id}`)).json()).stage.systemKey,
    )
    .toBe('to_invoice');
});
