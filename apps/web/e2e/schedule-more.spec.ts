import { expect, test, type Page } from '@playwright/test';

async function setup(page: Page, title: string) {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const api = {
    get: async (p: string) => (await page.request.get(`/api${p}`)).json(),
    post: async (p: string, data?: unknown) =>
      (await page.request.post(`/api${p}`, { data: data ?? {}, headers })).json(),
    put: async (p: string, data?: unknown) =>
      (await page.request.put(`/api${p}`, { data: data ?? {}, headers })).json(),
  };
  const customers = await api.get('/customers?q=Demo%20Farm');
  const job = await api.post('/jobs', { customerId: customers.items[0].id, title });
  return { api, job };
}
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Tomorrow at a given hour (local), so "now" never gets in the way. */
const tomorrowAt = (h: number) => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(h, 0, 0, 0);
  return d;
};

test('drag the bottom edge of an appointment to change when it ends (mouse)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Mouse drag; phones use the same handle with a finger, or the sheet.');
  const title = `Resize test ${Date.now()}`;
  const { api, job } = await setup(page, title);
  const start = tomorrowAt(9);
  await api.post(`/jobs/${job.id}/appointments`, {
    startsAt: start.toISOString(),
    endsAt: new Date(+start + 3600_000).toISOString(),
  });
  await page.goto(`/schedule?view=day&date=${ymd(start)}`);
  const event = page.getByRole('button', {
    name: new RegExp(`${job.number} · ${title} 09:00–10:00`),
  });
  await event.scrollIntoViewIfNeeded();
  const handle = event.getByTestId('resize-handle');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 3 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 56 * 1.5, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText(`Job ${job.number} now ends at 11:30`)).toBeVisible();
  await expect(
    page.getByRole('button', { name: new RegExp(`${job.number} · ${title} 09:00–11:30`) }),
  ).toBeVisible();
  const a = (await api.get(`/jobs/${job.id}`)).appointments[0];
  expect(new Date(a.startsAt).getHours()).toBe(9); // the start didn't move
  expect((Date.parse(a.endsAt) - Date.parse(a.startsAt)) / 60_000).toBe(150);
});

test('filter the Schedule by person', async ({ page }) => {
  const title = `Filter test ${Date.now()}`;
  const { api, job } = await setup(page, title);
  const members: { userId: string; name: string }[] = await api.get('/members');
  const sam = members.find((m) => m.name === 'Sam Spark')!;
  const start = tomorrowAt(14);
  await api.post(`/jobs/${job.id}/appointments`, {
    startsAt: start.toISOString(),
    endsAt: new Date(+start + 3600_000).toISOString(),
    userId: sam.userId,
  });
  const other = (await setup(page, `${title} unassigned`)).job;
  await api.post(`/jobs/${other.id}/appointments`, {
    startsAt: start.toISOString(),
    endsAt: new Date(+start + 3600_000).toISOString(),
  });
  await page.goto(`/schedule?view=day&date=${ymd(start)}`);
  const mine = page.getByRole('button', { name: new RegExp(`${job.number} · `) });
  const theirs = page.getByRole('button', { name: new RegExp(`${other.number} · `) });
  await expect(mine).toBeVisible();
  await expect(theirs).toBeVisible();

  const who = page.getByLabel('Show appointments for');
  await who.selectOption({ label: 'Sam Spark' });
  await expect(mine).toBeVisible();
  await expect(theirs).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`who=${sam.userId}`));
  // The choice stays when changing view or day.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(who).toHaveValue(sam.userId);

  await who.selectOption({ label: 'Not given to anyone' });
  await expect(theirs).toBeVisible();
  await expect(mine).toHaveCount(0);
  await who.selectOption({ label: 'Everyone' });
  await expect(mine).toBeVisible();
  await expect(theirs).toBeVisible();
});

test('book and assign with no signal: saved on the phone, shown as waiting, synced later', async ({
  page,
  context,
}) => {
  const title = `Offline booking ${Date.now()}`;
  const { api, job } = await setup(page, title);
  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByRole('heading', { name: `Job ${job.number}` })).toBeVisible();
  await page.getByRole('button', { name: 'Assign someone…' }).click(); // loads the people list
  await expect(page.getByRole('dialog', { name: 'Assign' }).getByText('Sam Spark')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Assign someone…' }).click();
  await page
    .getByRole('dialog', { name: 'Assign' })
    .getByRole('button', { name: /Sam Spark/ })
    .click();
  await expect(page.getByText(/No signal: Sam Spark will be assigned to job/)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.getByRole('list', { name: 'Assigned to' }).getByText('Sam Spark'),
  ).toBeVisible();

  const day = tomorrowAt(10);
  await page.getByRole('button', { name: 'Book appointment…' }).click();
  const sheet = page.getByRole('dialog', { name: `Book job ${job.number}` });
  await sheet.getByLabel('Date').fill(ymd(day));
  await sheet.getByLabel('Starts').fill('10:00');
  await sheet.getByLabel('Ends').fill('11:00');
  await sheet.getByRole('button', { name: 'Book' }).click();
  await expect(
    page.getByText(/No signal: job .* is saved on this phone and will be booked/),
  ).toBeVisible();
  const appts = page.getByRole('list', { name: 'Appointments' });
  await expect(appts.getByText('Waiting')).toBeVisible();
  // Honest: nothing on the server yet (the API helper isn't affected by the emulated offline).
  expect((await api.get(`/jobs/${job.id}`)).appointments).toHaveLength(0);

  // On the Schedule (opened without a reload) it shows as waiting to sync.
  await page.evaluate(
    (url) => {
      history.pushState({}, '', url);
      dispatchEvent(new PopStateEvent('popstate'));
    },
    `/schedule?view=day&date=${ymd(day)}`,
  );
  await expect(
    page.getByRole('button', {
      name: new RegExp(`${job.number} · ${title} 10:00–11:00.*waiting to sync`),
    }),
  ).toBeVisible();

  await context.setOffline(false);
  await expect
    .poll(async () => (await api.get(`/jobs/${job.id}`)).appointments.length, { timeout: 15_000 })
    .toBe(1);
  const server = await api.get(`/jobs/${job.id}`);
  expect(server.assignees.map((a: { name: string }) => a.name)).toEqual(['Sam Spark']);
  expect(server.stage.systemKey).toBe('scheduled');
  await expect(
    page.getByRole('button', { name: new RegExp(`${job.number} · ${title} 10:00–11:00`) }),
  ).not.toHaveAccessibleName(/waiting to sync/);
});

test('drag to reorder job stages in Settings (keyboard on the grip)', async ({ page }) => {
  const { api } = await setup(page, `Reorder ${Date.now()}`);
  const before: { id: string; name: string }[] = await api.get('/job-stages');
  try {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Change order' }).click();
    const list = page.getByRole('list', { name: 'Job stages, in order' });
    await expect(list).toBeVisible();
    const grip = page.getByRole('button', { name: /^Move Assigned, position 2 of/ });
    await grip.focus();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByText('“Assigned” moved to position 1')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Move Assigned, position 1 of/ })).toBeFocused();
    const after: { name: string }[] = await api.get('/job-stages');
    expect(after.slice(0, 2).map((s) => s.name)).toEqual(['Assigned', 'Unassigned']);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Change order' })).toBeVisible();
  } finally {
    await api.put('/job-stages/order', { ids: before.map((s) => s.id) });
  }
});

test('drag a stage by its grip with the mouse', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Mouse drag; the keyboard test covers phones’ logic.');
  const { api } = await setup(page, `Reorder drag ${Date.now()}`);
  const before: { id: string; name: string }[] = await api.get('/job-stages');
  try {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Change order' }).click();
    const grip = page.getByRole('button', { name: /^Move Unassigned, position 1 of/ });
    // Keep the drag well inside the window, away from the edges that scroll the page.
    await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await grip.boundingBox())!;
    const row = (await page
      .getByRole('list', { name: 'Job stages, in order' })
      .getByRole('listitem')
      .first()
      .boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + row.height * 2, {
      steps: 8,
    });
    await page.mouse.up();
    await expect(page.getByText('“Unassigned” moved to position 3')).toBeVisible();
    const after: { name: string }[] = await api.get('/job-stages');
    expect(after.slice(0, 3).map((s) => s.name)).toEqual([
      before[1]!.name,
      before[2]!.name,
      'Unassigned',
    ]);
  } finally {
    await api.put('/job-stages/order', { ids: before.map((s) => s.id) });
  }
});
