import { test, expect } from '@playwright/test';

test.describe('FasoMode Animation Check', () => {
  test.setTimeout(120000);

  test('Check prefers-reduced-motion and animation styles', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // Check prefers-reduced-motion
    const reducedMotion = await page.evaluate(() => {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    });
    console.log('prefers-reduced-motion:', reducedMotion);
    
    // Check for animated elements after waiting
    await page.waitForTimeout(2000);
    
    const animatedCount = await page.evaluate(() => {
      const elements = document.querySelectorAll('*');
      let count = 0;
      elements.forEach(el => {
        const style = window.getComputedStyle(el);
        if (style.transform !== 'none' || style.opacity !== '1' || style.transitionDuration !== '0s') {
          count++;
        }
      });
      return count;
    });
    console.log('Elements with transform/opacity/transition:', animatedCount);
    
    // Check ProductCard elements specifically
    const productCards = await page.locator('[class*="ProductCard"], [class*="product-card"]').count();
    console.log('ProductCard components:', productCards);
    
    // Check all elements with style attribute containing transform
    const transformElements = await page.locator('[style*="transform"]').count();
    console.log('Elements with transform in style:', transformElements);
    
    // Check for Animated.View or similar
    const animatedViews = await page.locator('[class*="Animated"]').count();
    console.log('Elements with Animated class:', animatedViews);
  });

  test('Check Flash Sale section animations', async ({ page }) => {
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(5000);
    
    // Check if Flash Sale section exists
    const content = await page.content();
    console.log('Has Promo/Flash:', content.includes('Promo') || content.includes('Flash') || content.includes('promo'));
    
    // Look for animated elements in flash sale
    const animatedCount = await page.locator('[style*="transform"], [style*="opacity"]').count();
    console.log('Flash sale animated elements:', animatedCount);
    
    await page.screenshot({ path: 'test-results/fasomode-flash-sale.png', fullPage: true });
  });

  test('Check Category Grid animations', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // Check for category grid
    const content = await page.content();
    console.log('Has Categories:', content.includes('catégorie') || content.includes('Catégorie'));
    
    const animatedCount = await page.locator('[style*="transform"], [style*="opacity"]').count();
    console.log('Category grid animated elements:', animatedCount);
  });
});
