import { test, expect } from '@playwright/test';

test.describe('FasoMode DOM Check', () => {
  test.setTimeout(120000);

  test('Check all elements and class names on shop page', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // Get all class names
    const classNames = await page.evaluate(() => {
      const elements = document.querySelectorAll('*');
      const classes = new Set<string>();
      elements.forEach(el => {
        if (el.className && typeof el.className === 'string') {
          el.className.split(' ').forEach(c => classes.add(c));
        }
      });
      return Array.from(classes).filter(c => c.length > 0);
    });
    console.log('All class names:', classNames.slice(0, 100));
    
    // Check for ProductCard related classes
    const productClasses = classNames.filter(c => c.toLowerCase().includes('product') || c.toLowerCase().includes('card'));
    console.log('Product/Card classes:', productClasses);
    
    // Check for animated classes
    const animatedClasses = classNames.filter(c => c.toLowerCase().includes('animat') || c.toLowerCase().includes('reveal') || c.toLowerCase().includes('fade') || c.toLowerCase().includes('slide'));
    console.log('Animation classes:', animatedClasses);
  });

  test('Check home page elements', async ({ page }) => {
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const classNames = await page.evaluate(() => {
      const elements = document.querySelectorAll('*');
      const classes = new Set<string>();
      elements.forEach(el => {
        if (el.className && typeof el.className === 'string') {
          el.className.split(' ').forEach(c => classes.add(c));
        }
      });
      return Array.from(classes).filter(c => c.length > 0);
    });
    console.log('Home class names:', classNames.slice(0, 100));
    
    // Check for specific text
    const textContent = await page.evaluate(() => document.body.textContent);
    console.log('Has FasoMode:', textContent?.includes('FasoMode'));
    console.log('Has Textiles:', textContent?.includes('Textiles'));
    console.log('Has Burkina:', textContent?.includes('Burkina'));
  });

  test('Check product detail page', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // Try to click on a product
    const productLinks = await page.locator('a[href*="/product/"]').count();
    console.log('Product links:', productLinks);
    
    if (productLinks > 0) {
      await page.locator('a[href*="/product/"]').first().click();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(3000);
      
      await page.screenshot({ path: 'test-results/fasomode-product-detail.png', fullPage: true });
      
      const content = await page.content();
      console.log('Product detail - Has gallery:', content.includes('gallery') || content.includes('Gallery'));
      console.log('Product detail - Has price:', content.includes('FCFA') || content.includes('price'));
      console.log('Product detail - Has add to cart:', content.includes('Ajouter') || content.includes('Panier'));
    }
  });
});
