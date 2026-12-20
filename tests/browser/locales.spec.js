import { expect, test } from '@playwright/test';
import { SUPPORTED_LANGS } from '../../src/language.js';
import { TLS_MESSAGES } from '../../src/tlsrpt-i18n.js';

test.use({ locale: 'de-DE', viewport: { width: 360, height: 820 } });

test('Auto uses browser preference and the reader keeps the report while switching all locales', async ({ page }) => {
	await page.goto('/tlsrpt_analyzer.html');
	const menu = page.locator('#language-menu');
	await expect(menu).toHaveValue('auto');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await page.locator('#sample').click();
	for (const lang of SUPPORTED_LANGS) {
		await menu.selectOption(lang);
		const strings = TLS_MESSAGES[lang];
		await expect(page.locator('h1')).toHaveText(strings.title);
		await expect(page.locator('#status')).toHaveText(strings.example);
		await expect(page.locator('#report')).toContainText(strings.reasons['certificate-expired']);
		await expect(page.locator('[data-success]')).toHaveAttribute('data-success', '35');
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), lang).toBeLessThanOrEqual(1);
	}
	await menu.selectOption('ja');
	await page.reload();
	await expect(menu).toHaveValue('ja');
	await page.goto('/index.html?lang=auto');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await page.locator('[href*="tlsrpt_analyzer"]').click();
	await expect(menu).toHaveValue('auto');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await menu.selectOption('en');
	await menu.selectOption('auto');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	expect(await page.evaluate(() => localStorage.getItem('dmarc4all-language'))).toBeNull();
});

test('the score shows confirmed DNS deductions and keeps the policy local', async ({ page }) => {
	const unexpected = [];
	await page.route('https://**/*', async route => {
		const url = new URL(route.request().url());
		if (!url.searchParams.has('type') || url.href.includes('private-marker')) {
			unexpected.push(url.hostname);
			return route.abort();
		}
		const owner = url.searchParams.get('name');
		const type = url.searchParams.get('type');
		const txt = {
			'example.com': ['v=spf1 -all', 'unrelated=1'],
			'_dmarc.example.com': ['v=DMARC1; p=reject; sp=reject; rua=mailto:d@example.com'],
			'_mta-sts.example.com': ['v=STSv1; id=abc']
		};
		const Answer = type === 'TXT' ? (txt[owner] || []).map(data => ({ type: 16, data }))
			: type === 'MX' ? [{ type: 15, data: '10 mx.example.com.' }] : [];
		await route.fulfill({ json: { Status: 0, AD: true, Answer }, headers: { 'access-control-allow-origin': '*' } });
	});
	await page.goto('/index.html?lang=ja');
	await page.locator('#domain').fill('example.com');
	await page.locator('.advanced-options > summary').click();
	await page.locator('#policy-label').click();
	await page.locator('#policy-text').fill('version: STSv1\nmode: testing\nmx: mx.example.com\nmax_age: 86400\next: private-marker');
	await page.locator('#go-deep-btn').click();
	const sts = page.locator('[data-dns-check="MTA-STS"]');
	await expect(sts).toHaveAttribute('data-manual', 'true');
	await expect(sts).toHaveAttribute('data-dns-state', 'testing');
	await expect(sts).toHaveAttribute('data-deduction', '3');
	await expect(page.locator('.dns-scores')).toContainText('testing');
	await expect(page.locator('.dns-scores')).toContainText('−3');
	await expect(page.locator('.dns-scores')).toContainText('−5');
	await expect(page.locator('.dns-scores')).toContainText('−2');
	await expect(page.locator('.score-number')).toHaveText('72');
	await expect(page.locator('.score-total .score-status')).toHaveText('暫定');
	await expect(page.locator('.score-notice')).toContainText('貼り付けたポリシー');
	await expect(page.locator('.score-breakdown')).toContainText('−18');
	expect(unexpected).toEqual([]);
});
