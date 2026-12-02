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
];

for (const scheme of ['light', 'dark'] as const) {
  test(`no accessibility failures on the main screens (${scheme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    const failures: string[] = [];
    for (const path of PAGES) {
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
