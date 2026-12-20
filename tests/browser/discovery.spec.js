import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyPublicFiles } from '../../scripts/build-site.mjs';
import { PUBLIC_PAGES, SUPPORTED_LANGS } from '../../src/language.js';
import { TLS_MESSAGES } from '../../src/tlsrpt-i18n.js';
import { copy } from '../../scripts/discovery-copy.mjs';

const origin = 'https://dmarc4all.toppymicros.com';
let output;
test.use({ locale: 'de-DE', viewport: { width: 375, height: 820 } });
test.beforeAll(() => {
	output = mkdtempSync(join(tmpdir(), 'dmarc4all-browser-'));
	copyPublicFiles(output);
});
test.afterAll(() => { if (output) rmSync(output, { recursive: true, force: true }); });
test.beforeEach(async ({ page }) => {
	await page.route('**/*', route => {
		const url = new URL(route.request().url());
		if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
		let path = url.pathname;
		if (path.endsWith('/')) path += 'index.html';
		if (!path.includes('.')) path += '.html';
		return route.fulfill({ path: join(output, path) });
	});
});

test('a shared URL sets the language, switching keeps local results and Auto restores the browser choice', async ({ page }) => {
	const errors = [];
	page.on('pageerror', error => errors.push(error.message));
	await page.goto(origin + '/ja/');
	const menu = page.locator('#language-menu');
	await expect(menu.locator('option')).toHaveCount(SUPPORTED_LANGS.length + 1);
	await expect(menu).toHaveValue('ja');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
	await expect(page).toHaveTitle(copy.ja.title + ' | DMARC4all');
	const canonical = page.locator('link[rel="canonical"]');
	await expect(canonical).toHaveAttribute('href', origin + '/ja/');
	await menu.selectOption('es');
	await expect(page).toHaveURL(origin + '/es/');
	await expect(canonical).toHaveAttribute('href', origin + '/es/');
	await expect(page.locator('[data-explainer="checks"]')).toHaveText(copy.es.checks);
	await page.locator('a[href="/es/tlsrpt_analyzer"]').click();
	await expect(page).toHaveURL(origin + '/es/tlsrpt_analyzer');
	await expect(menu.locator('option')).toHaveCount(SUPPORTED_LANGS.length + 1);
	await expect(menu).toHaveValue('es');
	await page.locator('#sample').click();
	await expect(page.locator('#status')).toHaveText(TLS_MESSAGES.es.example);
	await menu.selectOption('bn');
	await expect(page).toHaveURL(origin + '/bn/tlsrpt_analyzer');
	await expect(page.locator('#status')).toHaveText(TLS_MESSAGES.bn.example);
	await expect(page.locator('link[hreflang]')).toHaveCount(SUPPORTED_LANGS.length + 1);
	await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', page.url());
	await menu.selectOption('auto');
	await expect(page).toHaveURL(origin + '/tlsrpt_analyzer');
	await expect(page.locator('#status')).toHaveText(TLS_MESSAGES.de.example);
	await expect(canonical).toHaveAttribute('href', origin + '/en/tlsrpt_analyzer');
	await expect(page.locator('nav a[hreflang="ja"]')).toHaveAttribute('href', origin + '/ja/tlsrpt_analyzer');
	await page.goto(origin + '/');
	await expect(menu).toHaveValue('auto');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await expect(page.locator('[data-explainer="question"]')).toHaveText(copy.de.question);
	await menu.selectOption('ja');
	await page.goto(origin + '/?lang=auto');
	await expect(menu).toHaveValue('auto');
	await expect(page.locator('a:has([data-i18n="tools.tls"])')).toHaveAttribute('href', '/tlsrpt_analyzer?lang=auto');
	await page.goto(origin + '/?lang=ko');
	await expect(menu).toHaveValue('ko');
	await expect(canonical).toHaveAttribute('href', origin + '/en/');
	expect(errors).toEqual([]);
});

test('the live UI preserves static language, titles, links and paths across all public tools', async ({ page }) => {
	const issues = [];
	page.on('pageerror', error => issues.push(error.message));
	page.on('response', response => { if (!response.ok()) issues.push(response.url()); });
	for (const name of PUBLIC_PAGES) {
		const url = origin + '/ja/' + (name === 'index' ? '' : name);
		await page.goto(url);
		await expect(page.locator('#language-menu option')).toHaveCount(SUPPORTED_LANGS.length + 1);
		await expect(page.locator('#language-menu')).toHaveValue('ja');
		await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url);
		await expect(page.locator('link[hreflang]')).toHaveCount(SUPPORTED_LANGS.length + 1);
		const info = await page.evaluate(async () => {
			await document.fonts.ready;
			const schema = JSON.parse(document.querySelector('#page-schema').textContent);
			return [document.title === schema.name, document.documentElement.scrollWidth - innerWidth, schema.url];
		});
		expect(info, name).toEqual([true, 0, url]);
	}
	expect(issues).toEqual([]);
});

test.describe('initial HTML', () => {
	test.use({ javaScriptEnabled: false });

	test('all language editions expose a readable guide and tool navigation without JS', async ({ page }) => {
		for (const code of SUPPORTED_LANGS) {
			await page.goto(origin + '/' + code + '/');
			await expect(page).toHaveTitle(copy[code].title + ' | DMARC4all');
			await expect(page.locator('html')).toHaveAttribute('lang', code);
			await expect(page.locator('h1')).toBeVisible();
			await expect(page.locator('[data-explainer="checks"]')).toHaveText(copy[code].checks);
			await expect(page.locator('nav a[hreflang]')).toHaveCount(SUPPORTED_LANGS.length);
			await expect(page.locator('a:has([data-i18n="tools.tls"])')).toHaveAttribute('href', '/' + code + '/tlsrpt_analyzer');
			const notice = page.locator('main noscript p');
			await expect(notice).toBeVisible();
			expect(await notice.textContent()).toBe(copy[code].requireJs);
		}
	});
});
