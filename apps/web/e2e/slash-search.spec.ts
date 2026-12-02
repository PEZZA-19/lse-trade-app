import { expect, test } from '@playwright/test';

test('pressing / jumps to the search box', async ({ page }) => {
  await page.goto('/jobs');
  await expect(page.getByRole('heading', { name: 'Jobs', level: 1 })).toBeVisible();
  await page.keyboard.press('/');
  const box = page.getByRole('searchbox');
  await expect(box).toBeFocused();
  await page.keyboard.type('barn');
  await expect(box).toHaveValue('barn'); // the "/" itself isn't typed
});
