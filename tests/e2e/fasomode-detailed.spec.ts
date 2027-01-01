import { test, expect } from '@playwright/test';

test.describe('FasoMode Detailed Check', () => {
  test.setTimeout(120000);

  test('Homepage - check hero, products, animations', async ({ page }) => {
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    
    // Wait for content to render
    await page.waitForTimeout(3000);
    
    // Check page title
    await expect(page).toHaveTitle(/FasoMode/);
    
    // Check for hero banner
    const heroExists = await page.locator('text=FasoMode').first().isVisible({ timeout: 5000 }).catch(() => false);
    console.log('Hero visible:', heroExists);
    
    // Check for product sections
    const content = await page.content();
    
    // Check for product titles
    console.log('Has "Recommandés":', content.includes('Recommandés'));
    console.log('Has "Nouveautés":', content.includes('Nouveautés'));
    console.log('Has "Meilleures":', content.includes('Meilleures'));
    console.log('Has "Flash":', content.includes('Flash') || content.includes('promo'));
    
    // Check for animated elements (look for transform styles)
    const animatedElements = await page.locator('[style*="transform"]').count();
    console.log('Animated elements (transform):', animatedElements);
    
    // Check for opacity animations
    const opacityElements = await page.locator('[style*="opacity"]').count();
    console.log('Elements with opacity:', opacityElements);
    
    await page.screenshot({ path: 'test-results/fasomode-homepage-detailed.png', fullPage: true });
  });

  test('Shop page - product grid, filters, animations', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const content = await page.content();
    console.log('Shop - Has search:', content.includes('recherche') || content.includes('Recherche'));
    console.log('Shop - Has filters:', content.includes('Filtre') || content.includes('Trier'));
    console.log('Shop - Has products:', content.includes('article') || content.includes('Produit'));
    
    // Check for product cards
    const productCards = await page.locator('[class*="product"]').count();
    console.log('Product cards count:', productCards);
    
    // Check for animated elements
    const animatedElements = await page.locator('[style*="transform"]').count();
    console.log('Shop animated elements:', animatedElements);
    
    await page.screenshot({ path: 'test-results/fasomode-shop-detailed.png', fullPage: true });
  });

  test('Cart page - items, checkout flow', async ({ page }) => {
    await page.goto('http://localhost:8081/cart', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const content = await page.content();
    console.log('Cart - Empty state:', content.includes('vide') || content.includes('Votre panier'));
    console.log('Cart - Has checkout:', content.includes('commander') || content.includes('Commander'));
    console.log('Cart - Has subtotal:', content.includes('Sous-total') || content.includes('sous-total'));
    
    // Check for animated elements
    const animatedElements = await page.locator('[style*="transform"]').count();
    console.log('Cart animated elements:', animatedElements);
    
    await page.screenshot({ path: 'test-results/fasomode-cart-detailed.png', fullPage: true });
  });

  test('Checkout page - delivery, payment', async ({ page }) => {
    await page.goto('http://localhost:8081/checkout', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const content = await page.content();
    console.log('Checkout - Has delivery:', content.includes('Livraison') || content.includes('livraison'));
    console.log('Checkout - Has payment:', content.includes('Paiement') || content.includes('paiement'));
    console.log('Checkout - Has steps:', content.includes('Panier') && content.includes('Infos') && content.includes('Confirmation'));
    
    await page.screenshot({ path: 'test-results/fasomode-checkout.png', fullPage: true });
  });

  test('Mobile viewport - homepage responsive', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    // Check if content fits
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    console.log('Mobile body width:', bodyWidth);
    
    // Check for horizontal overflow
    const hasHorizontalScroll = await page.evaluate(() => document.body.scrollWidth > window.innerWidth);
    console.log('Has horizontal scroll:', hasHorizontalScroll);
    
    // Check hero section
    const heroHeight = await page.locator('text=FasoMode').first().boundingBox().catch(() => null);
    console.log('Hero position:', heroHeight);
    
    await page.screenshot({ path: 'test-results/fasomode-mobile-detailed.png', fullPage: true });
  });

  test('Tablet viewport - shop page', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    console.log('Tablet body width:', bodyWidth);
    
    const hasHorizontalScroll = await page.evaluate(() => document.body.scrollWidth > window.innerWidth);
    console.log('Tablet has horizontal scroll:', hasHorizontalScroll);
    
    await page.screenshot({ path: 'test-results/fasomode-tablet-shop.png', fullPage: true });
  });

  test('Desktop viewport - wide layout', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);
    
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    console.log('Desktop body width:', bodyWidth);
    
    const hasHorizontalScroll = await page.evaluate(() => document.body.scrollWidth > window.innerWidth);
    console.log('Desktop has horizontal scroll:', hasHorizontalScroll);
    
    await page.screenshot({ path: 'test-results/fasomode-desktop.png', fullPage: true });
  });

  test('Animation verification - useRevealOrchestrator', async ({ page }) => {
    await page.goto('http://localhost:8081/shop', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(2000);
    
    // Check for animated product cards (they use useRevealOrchestrator)
    const animatedCards = await page.locator('[style*="translateY"], [style*="translate3d"], [style*="opacity"]').count();
    console.log('Animated cards/elements:', animatedCards);
    
    // Check for stagger delays
    const styles = await page.evaluate(() => {
      const elements = document.querySelectorAll('[style*="transition"], [style*="transform"]');
      return Array.from(elements).slice(0, 5).map(el => el.getAttribute('style'));
    });
    console.log('Sample animated styles:', styles);
    
    // Reload and check if animations replay
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    const animatedAfterReload = await page.locator('[style*="translateY"], [style*="translate3d"], [style*="opacity"]').count();
    console.log('Animated after reload:', animatedAfterReload);
  });
});
