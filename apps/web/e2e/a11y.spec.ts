import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The main screens, light and dark: no WCAG A/AA failures (contrast, names, labels, roles).
const PAGES = [
  '/home',
  '/jobs',
  '/schedule',
  '/quotes',
  '/more',
  '/customers',
  '/invoices',
  '/invoices/statements',
  '/my-time',
  '/team-time',
  '/checklists',
  '/business',
  '/settings',
  '/approvals',
  '/enquiries',
  '/bills',
  '/suppliers',
  '/price-list',
  '/kits',
  '/reports',
  '/business/expenses',
  '/business/bank',
  '/business/reports/profit-and-loss',
  '/sync',
  '/calendar',
];

for (const scheme of ['light', 'dark'] as const) {
  test(`no accessibility failures on the main screens (${scheme})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: scheme });
    const failures: string[] = [];
    // And one of each detail page.
    const first = async (list: string) => {
      const r = await (await page.request.get(`/api/${list}`)).json();
      return (Array.isArray(r) ? r : (r.items ?? []))[0]?.id as string | undefined;
    };
    const details = [
      ['jobs', '/jobs'],
      ['customers', '/customers'],
      ['quotes', '/quotes'],
      ['invoices', '/invoices'],
      ['bills', '/bills'],
    ] as const;
    const extra: string[] = [];
    for (const [list, base] of details) {
      const id = await first(list);
      if (id) extra.push(`${base}/${id}`);
    }
    for (const path of [...PAGES, ...extra]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      for (const v of r.violations)
        failures.push(
          `${path} ${v.id} (${v.impact}): ${v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(' '))
            .join(' | ')}`,
        );
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
}

// Sheets (dialogs) opened from the common places.
test('no accessibility failures in the common sheets', async ({ page }) => {
  test.setTimeout(120_000);
  const jobs = await (await page.request.get('/api/jobs?active=true')).json();
  const failures: string[] = [];
  const check = async (name: string) => {
    const dialog = page.getByRole('dialog').last();
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(400); // let it finish sliding in
    const r = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    for (const v of r.violations)
      failures.push(`${name} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    await page.keyboard.press('Escape');
  };
  await page.goto('/home');
  for (const b of ['New job', 'New quote', 'Customer', 'Book']) {
    await page.getByRole('group', { name: 'Create' }).getByRole('button', { name: b }).click();
    await check(`Today › ${b}`);
  }
  await page.goto(`/jobs/${jobs.items[0].id}`);
  for (const b of ['Customer Sign-off…', 'Repeat Job…', 'Add to Checklist…', 'Add Note…']) {
    await page.getByRole('button', { name: b }).click();
    await check(`Job › ${b}`);
  }
  // Import Customers, and its preview (nothing is imported).
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Import from a Spreadsheet…' }).click();
  await check('Customers › Import');
  await page.getByRole('button', { name: 'Import from a Spreadsheet…' }).click();
  const imp = page.getByRole('dialog', { name: 'Import Customers' });
  await imp
    .getByRole('textbox', { name: 'CSV' })
    .fill('Name,Email\nDemo Farm Ltd,\nA11y Example,\n');
  await imp.getByRole('button', { name: 'Preview' }).click();
  await expect(imp.getByText('Nothing is saved yet')).toBeVisible();
  await check('Customers › Import preview');
  // Stock on a price list item (nothing is saved).
  await page.goto('/price-list');
  await page.getByRole('link', { name: /20mm SWA gland kit/ }).click();
  await page.getByRole('button', { name: /(Track|Change) Stock…/ }).click();
  await check('Price item › Stock');
  expect(failures, failures.join('\n')).toEqual([]);
});
