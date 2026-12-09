import { expect, test, type Page } from '@playwright/test';

async function jobWithChecklist(page: Page) {
  const session = await (await page.request.get('/api/auth/session')).json();
  const headers = { 'x-csrf-token': session.csrfToken as string };
  const post = async (p: string, data: unknown) =>
    (await page.request.post(`/api${p}`, { data, headers })).json();
  const stamp = Date.now();
  const cust = await post('/customers', { name: `Drag ${stamp}` });
  const job = await post('/jobs', { customerId: cust.id, title: `Board ${stamp}` });
  await post(`/jobs/${job.id}/tasks`, { text: 'Isolate\nSwap board\nTest\nLabel' });
  const order = async () =>
    ((await (await page.request.get(`/api/jobs/${job.id}/tasks`)).json()) as { text: string }[])
      .map((t) => t.text)
      .join(',');
  await page.goto(`/jobs/${job.id}`);
  const list = page.getByRole('list', { name: 'Checklist' });
  await expect(list.getByRole('checkbox')).toHaveCount(4);
  const texts = async () => (await list.getByRole('checkbox').allInnerTexts()).join(',');
  return { list, order, texts };
}

test('drag a checklist item by its grip (mouse, or a finger on the phone)', async ({
  page,
  isMobile,
}) => {
  const { list, order, texts } = await jobWithChecklist(page);
  const grip = list.getByRole('button', { name: /Move “Label”, position 4 of 4/ });
  await grip.scrollIntoViewIfNeeded();
  const box = (await grip.boundingBox())!;
  const rowH = (await list.locator('li').first().boundingBox())!.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const target = y - rowH * 3; // to the top
  if (isMobile) {
    // Real touch events, as an iPhone sends them.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ty: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: ty }],
      });
    await touch('touchStart', y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', y + ((target - y) * i) / 8);
    await touch('touchEnd', target);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, target, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.getByText('“Label” moved to position 1')).toBeVisible();
  await expect.poll(texts).toMatch(/^Label/);
  await expect.poll(order).toBe('Label,Isolate,Swap board,Test');
});

test('move a checklist item with the arrow keys on its grip; Move Up stays in Edit', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'keyboard');
  const { list, order } = await jobWithChecklist(page);
  await list.getByRole('button', { name: /Move “Isolate”, position 1 of 4/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(order).toBe('Swap board,Isolate,Test,Label');
  // Focus stays on the moved item's grip, with its new position read out.
  await expect(list.getByRole('button', { name: /Move “Isolate”, position 2 of 4/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect.poll(order).toBe('Swap board,Test,Isolate,Label');

  // Move Up / Move Down are still there for anyone who prefers buttons.
  await list.getByRole('button', { name: 'Edit task: Label' }).click();
  await page.getByRole('dialog', { name: 'Edit Checklist Item' }).getByText('Move Up').click();
  await expect.poll(order).toBe('Swap board,Test,Label,Isolate');
});

test('with no signal a drag puts the order back and says nothing was changed', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'mouse');
  const { list, order, texts } = await jobWithChecklist(page);
  await context.setOffline(true);
  await list.getByRole('button', { name: /Move “Test”, position 3 of 4/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText(/Order not changed/)).toBeVisible();
  await expect.poll(texts).toBe('Isolate,Swap board,Test,Label');
  await context.setOffline(false);
  expect(await order()).toBe('Isolate,Swap board,Test,Label');
});
