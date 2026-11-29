import { test, expect, devices } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { docsRoutes } from '../src/navigation.mjs';

test('all documentation routes render, legacy routes retain query and fragment', async ({ page, request }) => {
  for (const route of docsRoutes) {
    const response = await request.get(route);
    expect(response.ok(), route).toBe(true);
    expect(await response.text()).toContain('<h1');
  }
  await page.goto('/concepts/models?from=legacy#terminal-views');
  await expect(page).toHaveURL(/\/docs\/concepts\/models\/\?from=legacy#terminal-views$/);
  await expect(page.getByRole('heading', { name: 'Terminal views', exact: true })).toBeVisible();
  for (const removed of ['/examples/orders-demo', '/docs/examples/orders-demo/']) {
    await page.goto(removed);
    await expect(page).toHaveURL(/\/docs\/cli\/playground\/$/);
  }
});

test('keyboard navigation, copying, search and cross-page theme persistence', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.getByRole('button', { name: 'Copy install command' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('pip install sqltide');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Docs', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeEnabled();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('textbox', { name: 'Search', exact: true });
  await expect(search).toBeFocused();
  await search.fill('cap_at_column');
  await expect(page.locator('.pagefind-ui__result-link').first()).toBeVisible();
  await expect(page.locator('.pagefind-ui__results')).toContainText('Retention');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.getByRole('link', { name: 'SQLTide home' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

for (const theme of ['light', 'dark']) {
  for (const mobile of [false, true]) {
    test(`${theme} ${mobile ? 'touch' : 'desktop'} layout and accessibility`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({
        baseURL, colorScheme: theme,
        ...(mobile ? devices['Pixel 7'] : { viewport: { width: 1440, height: 1000 } }),
      });
      const page = await context.newPage();
      for (const route of ['/', '/docs/quickstart/', '/docs/concepts/models/', '/docs/examples/staged-workflow/']) {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
        await expect(page.getByRole('link', { name: 'by SQLStack', exact: true })).toHaveAttribute('href', 'https://sqlstack.io');
        await expect(page.getByRole('navigation', { name: 'SQLStack tools' }).getByRole('link')).toHaveText(['SQLBuild', 'SQLClean', 'SQLBabel', 'SQLLoad', 'SQLTide', 'Fensu']);
        const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(result.violations, route).toEqual([]);
      }
      if (mobile) {
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
        await page.getByRole('button', { name: 'Menu', exact: true }).tap();
        await expect(page.getByRole('link', { name: 'Retention policies', exact: true })).toBeVisible();
        await page.getByRole('link', { name: 'Retention policies', exact: true }).tap();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Retention policies');
      }
      await context.close();
    });
  }
}

test('blocked storage and clipboard remain usable and honest', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Unavailable'); } });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('Denied')) } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Copy install command' }).click();
  await expect(page.getByRole('status')).toContainText('Copy unavailable');
  await page.getByRole('button', { name: /Switch to .* theme/ }).click();
  await expect(page.getByRole('button', { name: /Switch to .* theme/ })).toBeVisible();
});

test('homepage shows promotion and rollback without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Change streaming pipelines without downtime.');
  const hero = page.locator('.hero .actions').getByRole('link');
  await expect(hero).toHaveText(['Try the demo', 'Read the docs']);
  await expect(hero.first()).toHaveAttribute('href', '/demo/');
  await expect(hero.last()).toHaveAttribute('href', '/docs/quickstart/');
  await expect(page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Demo', exact: true })).toHaveAttribute('href', '/demo/');
  await expect(page.locator('.closing').getByRole('link', { name: 'Try the demo', exact: true })).toHaveAttribute('href', '/demo/');
  await expect(page.locator('.hero-terminal')).toContainText('sqt deployment promote --latest');
  await expect(page.locator('.hero-terminal')).toContainText('sqt deployment rollback --previous');
  await expect(page.locator('.step-number')).toHaveText(['01 · Write', '02 · Build', '03 · Check', '04 · Promote', '05 · Roll back']);
  await context.close();
});
