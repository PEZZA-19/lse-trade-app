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
  '/my-time',
  '/team-time',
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
