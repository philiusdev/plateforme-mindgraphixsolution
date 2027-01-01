import { test, expect } from '@playwright/test';

test.describe('FasoMode Web App Check', () => {
  test('Homepage loads and shows products', async ({ page }) => {
    await page.goto('http://localhost:8081');
    await page.waitForLoadState('networkidle');
    
    // Take screenshot
    await page.screenshot({ path: 'test-results/fasomode-homepage.png', fullPage: true });
    
    // Check for key elements
    const title = await page.title();
    console.log('Page title:', title);
    
    // Check for hero banner or product sections
    const content = await page.content();
    console.log('Content length:', content.length);
    console.log('Has "Faso":', content.includes('Faso'));
    console.log('Has "Koko":', content.includes('Koko'));
    console.log('Has "Faso Danfani":', content.includes('Faso Danfani'));
  });

  test('Shop page loads product listings', async ({ page }) => {
    await page.goto('http://localhost:8081/shop');
    await page.waitForLoadState('networkidle');
    
    await page.screenshot({ path: 'test-results/fasomode-shop.png', fullPage: true });
    
    const content = await page.content();
    console.log('Shop content length:', content.length);
  });

  test('Cart page loads', async ({ page }) => {
    await page.goto('http://localhost:8081/cart');
    await page.waitForLoadState('networkidle');
    
    await page.screenshot({ path: 'test-results/fasomode-cart.png', fullPage: true });
    
    const content = await page.content();
    console.log('Cart content length:', content.length);
  });

  test('Mobile responsiveness - homepage', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('http://localhost:8081');
    await page.waitForLoadState('networkidle');
    
    await page.screenshot({ path: 'test-results/fasomode-mobile-home.png', fullPage: true });
    
    const content = await page.content();
    console.log('Mobile content length:', content.length);
  });
});
