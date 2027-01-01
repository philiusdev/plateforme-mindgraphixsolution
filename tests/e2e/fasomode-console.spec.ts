import { test, expect } from '@playwright/test';

test.describe('FasoMode Console Errors', () => {
  test.setTimeout(60000);

  test('Capture console errors on homepage', async ({ page }) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
      if (msg.type() === 'warning') warnings.push(msg.text());
    });

    page.on('pageerror', error => {
      errors.push(`Page error: ${error.message}`);
    });

    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(5000);

    console.log('Console errors:', errors);
    console.log('Console warnings:', warnings);

    // Also check network requests
    const failedRequests: string[] = [];
    page.on('response', response => {
      if (!response.ok() && response.url().includes('mindgraphixsolution')) {
        failedRequests.push(`${response.status()} ${response.url()}`);
      }
    });

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(3000);

    console.log('Failed MGS requests:', failedRequests);
  });

  test('Capture console errors on shop page', async ({ page }) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
      if (msg.type() === 'warning') warnings.push(msg.text());
    });

    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(5000);

    console.log('Shop Console errors:', errors);
    console.log('Shop Console warnings:', warnings);
  });
});