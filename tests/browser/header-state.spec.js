import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { HEADER_ANALYZER_MESSAGES } from '../../src/header-analyzer-i18n.js';

const message = 'From: sender@example.com\nAuthentication-Results: mx.example; dmarc=pass header.from=example.com\n\nLocal body';
const file = { name: 'example.eml', mimeType: 'message/rfc822', buffer: Buffer.from(message) };

test('switching languages preserves the local EML, results and download, and edits invalidate the old result', async ({ page }) => {
	await page.goto('/header_analyzer.html?lang=ja');
	const input = page.locator('#header-analysis-input');
	const fileInput = page.locator('#header-analysis-file');
	const submit = page.locator('#header-analysis-form button[type=submit]');
	const result = page.locator('#header-analysis-result');
	const download = page.locator('#header-analysis-export');
	const menu = page.locator('#language-menu');
	const requests = [];
	const origin = new URL(page.url()).origin;
	page.on('request', request => {
		const url = new URL(request.url());
		if (request.method() === 'GET' && url.origin === origin && !url.search &&
			(url.pathname === '/apple-touch-icon.png' || request.resourceType() === 'font')) return;
		requests.push(url.pathname);
	});

	await fileInput.setInputFiles(file);
	await expect(input).toHaveValue(message);
	await expect(result).toHaveText(HEADER_ANALYZER_MESSAGES.ja['page.pending']);
	await submit.click();
	await expect(result).toContainText('合格 (example.com)');
	await menu.selectOption('en');
	await expect(page.locator('h1')).toHaveText('Header Analyzer');
	await expect(input).toHaveValue(message);
	await expect(page.locator('#header-analysis-file-name')).toHaveText(file.name);
	expect(await fileInput.evaluate(element => element.files.length)).toBe(1);
	await expect(result).toContainText('Pass (example.com)');
	await expect(result).toHaveAttribute('aria-label', 'Analysis result');
	await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /header_analyzer\.html$/);
	const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
	const report = JSON.parse(await readFile(await saved.path(), 'utf8'));
	expect(report.analyses[0].inputType).toBe('eml');
	expect(report.domain).toBe('example.com');

	await input.fill('From: sender@example.org');
	await expect(download).toBeDisabled();
	await expect(result).toHaveText(HEADER_ANALYZER_MESSAGES.en['page.pending']);
	await expect(page.locator('#header-analysis-file-name')).toBeEmpty();
	await expect(fileInput).toHaveValue('');
	await menu.selectOption('ja');
	await expect(result).toHaveText(HEADER_ANALYZER_MESSAGES.ja['page.pending']);
	await submit.click();
	await expect(result).toContainText('example.org');
	await expect(result).not.toContainText('example.com');

	await input.fill('From: a@example.org, b@example.com');
	await submit.click();
	await expect(download).toBeDisabled();
	await menu.selectOption('en');
	await expect(result).toContainText(HEADER_ANALYZER_MESSAGES.en['analysis.invalidFrom']);
	await expect(download).toBeDisabled();

	await input.fill('Malformed');
	await submit.click();
	await menu.selectOption('ja');
	await expect(input).toHaveValue('Malformed');
	await expect(result).toContainText(HEADER_ANALYZER_MESSAGES.ja['error.invalidInput']);
	await expect(download).toBeDisabled();
	await input.clear();
	await expect(result).toHaveText(HEADER_ANALYZER_MESSAGES.ja['page.waiting']);
	expect(requests).toEqual([]);
});

test('a pending EML read hides stale results and cannot overwrite a newer analysis', async ({ page }) => {
	await page.goto('/header_analyzer.html?lang=en');
	const input = page.locator('#header-analysis-input');
	const submit = page.locator('#header-analysis-form button[type=submit]');
	const result = page.locator('#header-analysis-result');
	const download = page.locator('#header-analysis-export');
	await input.fill('From: a@first.example');
	await submit.click();
	await expect(download).toBeEnabled();

	await page.evaluate(() => {
		const text = File.prototype.text;
		File.prototype.text = function () {
			return new Promise(resolve => { window.finishRead = async () => resolve(await text.call(this)); });
		};
	});
	await page.locator('#header-analysis-file').setInputFiles(file);
	await expect(submit).toBeDisabled();
	await expect(download).toBeDisabled();
	await expect(result).not.toContainText('first.example');
	await input.fill('From: a@new.example');
	await submit.click();
	await page.evaluate(() => window.finishRead());
	await expect(input).toHaveValue('From: a@new.example');
	await expect(result).toContainText('new.example');
	await expect(download).toBeEnabled();
});
