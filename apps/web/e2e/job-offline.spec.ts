import { expect, test } from '@playwright/test';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** A day long ago, different per run, so manual time never overlaps an earlier run's entries. */
const longAgo = () => {
  const d = new Date();
  d.setDate(d.getDate() - (300 + Math.floor(Math.random() * 2000)));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('log time, add a material, a note and a photo with no signal: waiting on the job, synced later', async ({
  page,
  context,
  isMobile,
}) => {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const get = async (p: string) => (await page.request.get(`/api${p}`)).json();
  const customers = await get('/customers?q=Demo%20Farm');
  const job = await (
    await page.request.post('/api/jobs', {
      data: { customerId: customers.items[0].id, title: `Offline adds ${Date.now()}` },
      headers,
    })
  ).json();

  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await context.setOffline(true);

  // Time by hand.
  const time = page.getByRole('list', { name: 'Timesheet entries' });
  await time.getByRole('button', { name: 'Log Time…' }).click();
  let sheet = page.getByRole('dialog', { name: 'Log Time' });
  await sheet.getByLabel('Date').fill(longAgo());
  await sheet.getByLabel('Start').fill(isMobile ? '01:00' : '03:00');
  await sheet.getByLabel('End').fill(isMobile ? '02:30' : '04:30');
  await sheet.getByLabel('Note').fill('E2E offline time');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByText(`No signal: 1 h 30 min on job ${job.number} is saved on this phone`),
  ).toBeVisible();
  const waitingTime = time.getByTestId('pending-row').filter({ hasText: 'E2E offline time' });
  await expect(waitingTime).toContainText('Waiting');
  await expect(waitingTime).toContainText('1 h 30 min');

  // A material.
  const mats = page.getByRole('list', { name: 'Materials and extras' });
  await mats.getByRole('button', { name: 'Add Material…' }).click();
  sheet = page.getByRole('dialog', { name: 'Add Material' });
  await sheet.getByLabel('Item').fill('E2E offline RCBO');
  await sheet.getByLabel('Quantity').fill('2');
  await sheet.getByLabel('Cost each (£)').fill('10.00');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(
    page.getByText(/No signal: “E2E offline RCBO” is saved on this phone/),
  ).toBeVisible();
  await expect(
    mats.getByTestId('pending-row').filter({ hasText: 'E2E offline RCBO' }),
  ).toContainText('Waiting');

  // A note.
  const notes = page.getByRole('list', { name: 'Job notes' });
  await notes.getByRole('button', { name: 'Add Note…' }).click();
  sheet = page.getByRole('dialog', { name: 'Add Note' });
  await sheet.getByLabel('Note').fill('E2E offline note: key in the shed');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(notes.getByTestId('pending-row')).toContainText('E2E offline note');

  // A photo: it waits on the phone, shown with a Waiting badge.
  await page
    .getByTestId('photo-input')
    .setInputFiles({ name: 'board.png', mimeType: 'image/png', buffer: PNG });
  sheet = page.getByRole('dialog', { name: 'Add Photo' });
  await sheet.getByLabel('Caption').fill('E2E offline board');
  await sheet.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText(/the photo for job .* is saved on this phone/)).toBeVisible();
  const grid = page.getByRole('list', { name: 'Job photos' });
  await expect(grid.getByTestId('pending-photo')).toHaveCount(1);
  await expect(grid.getByRole('img', { name: /E2E offline board: Waiting/ })).toBeVisible();

  // Nothing on the server yet (the API helper isn't affected by the emulated offline).
  const before = await get(`/jobs/${job.id}`);
  expect(before.timesheets).toHaveLength(0);
  expect(await get(`/jobs/${job.id}/notes`)).toHaveLength(0);
  expect(await get(`/jobs/${job.id}/photos`)).toHaveLength(0);

  // The Sync screen names them.
  await page.evaluate(() => {
    history.pushState({}, '', '/sync');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText('Time logged')).toBeVisible();
  await expect(page.getByText('Material added')).toBeVisible();
  await expect(page.getByText('Note added')).toBeVisible();
  await expect(page.getByText('Photo added')).toBeVisible();
  await page.goBack();

  await context.setOffline(false);
  await expect
    .poll(async () => (await get(`/jobs/${job.id}/notes`)).length, { timeout: 15_000 })
    .toBe(1);
  const after = await get(`/jobs/${job.id}`);
  expect(after.timesheets).toHaveLength(1);
  expect(after.timesheets[0].minutes).toBe(90);
  const line = after.lines.find(
    (l: { description: string }) => l.description === 'E2E offline RCBO',
  );
  expect(line.totalPence).toBe(2600); // cost × the 30% markup, priced by the server
  // Once sent, they are ordinary rows (no "Waiting"), each added exactly once.
  await expect(page.getByTestId('pending-row')).toHaveCount(0);
  await expect(time.getByRole('button', { name: /E2E offline time/ })).toHaveCount(1);
  await expect(mats.getByRole('button', { name: /E2E offline RCBO/ })).toContainText('£26.00');
  await expect(notes.getByRole('button', { name: /E2E offline note/ })).toHaveCount(1);
  await expect
    .poll(async () => (await get(`/jobs/${job.id}/photos`)).length, { timeout: 15_000 })
    .toBe(1);
  await expect(grid.getByTestId('pending-photo')).toHaveCount(0);
  await expect(grid.getByRole('button', { name: 'E2E offline board' })).toHaveCount(1);
});
