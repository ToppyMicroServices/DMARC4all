import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { RUA_ANALYZER_MESSAGES as messages } from '../../src/rua-analyzer-i18n.js';
import { allAlignedXml, partialUnknownXml, nearThresholdXml, insufficientXml } from '../fixtures/readiness.js';

const diagnosisFile = 'examples/diagnosis-result.example.json';
const xml = (contents, name = 'report.xml') => ({ name, mimeType: 'application/xml', buffer: Buffer.from(contents) });

test.beforeEach(async ({ page }) => {
	await page.goto('/rua_analyzer.html?lang=ja');
	await page.locator('#rua-diagnosis-file').setInputFiles(diagnosisFile);
});

test('RUA confirmation stays with the current analysis across languages, never with a new input or graph export', async ({ page }) => {
	const files = page.locator('#rua-analysis-files');
	const submit = page.locator('#rua-analysis-submit');
	const result = page.locator('#rua-analysis-result');
	const save = page.locator('#rua-analysis-export');
	const box = page.locator('#rua-inventory-confirmed');
	const menu = page.locator('#language-menu');
	const requests = [];
	const origin = new URL(page.url()).origin;
	page.on('request', request => {
		const url = new URL(request.url());
		if (request.method() === 'GET' && url.origin === origin && !url.search &&
			(url.pathname === '/apple-touch-icon.png' || request.resourceType() === 'font')) return;
		requests.push(url.pathname);
	});

	await files.setInputFiles([xml(allAlignedXml), xml(allAlignedXml, 'copy.xml')]);
	await submit.click();
	await expect(result).toContainText('条件付きで準備完了');
	await expect(box).toHaveAccessibleName(/example\.com/);
	await expect(box).not.toBeChecked();
	await box.check();
	await expect(box).toBeFocused();
	await expect(result).toContainText('判定: 準備完了');
	await expect(result).not.toContainText('SUBDOMAIN_COVERAGE_UNKNOWN');
	await menu.selectOption('en');
	await expect(result).toContainText('Decision: Ready');
	await expect(box).toBeChecked();
	await expect(page.locator('#rua-analysis-file-name')).toHaveText('report.xml, copy.xml');
	await expect(page.locator('#rua-diagnosis-file-name')).toHaveText('diagnosis-result.example.json');
	expect(await files.evaluate(input => input.files.length)).toBe(2);
	const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
	const data = JSON.parse(await readFile(await download.path(), 'utf8'));
	expect(data.reports).toHaveLength(1);
	expect(data.summary.totalMessages).toBe(100);
	expect(Object.keys(data).sort()).toEqual(['domain', 'format', 'reports', 'schemaVersion', 'summary']);
	await box.uncheck();
	await expect(result).toContainText('Conditionally ready');
	await box.check();

	await files.setInputFiles(xml(insufficientXml, 'small.xml'));
	await expect(save).toBeDisabled();
	await expect(result).toHaveText(messages.en['page.pending']);
	await menu.selectOption('ja');
	await expect(result).toHaveText(messages.ja['page.pending']);
	await submit.click();
	await expect(box).not.toBeChecked();
	await expect(result).toContainText('判定: 証拠不足');
	await expect(result).toContainText('現在は20通です。判定には100通以上');
	await expect(result).toContainText('現在は1日分です。UTCの暦日で7日分以上');
	await box.check();
	await expect(result).toContainText('判定: 証拠不足');

	await page.locator('#rua-diagnosis-file').setInputFiles([]);
	await expect(result).toHaveText(messages.ja['page.pending']);
	await expect(save).toBeDisabled();
	await submit.click();
	await expect(result).toContainText(messages.ja['readiness.addDiagnosis']);
	await expect(box).toHaveCount(0);
	await files.setInputFiles([]);
	await expect(result).toHaveText(messages.ja['page.waiting']);
	expect(requests).toEqual([]);
});

test('incomplete alignment stays conditional, and no-mail diagnoses cannot be confirmed', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 800 });
	await page.locator('#rua-analysis-files').setInputFiles(xml(partialUnknownXml));
	const result = page.locator('#rua-analysis-result');
	const submit = page.locator('#rua-analysis-submit');
	await submit.click();
	await page.locator('#rua-inventory-confirmed').check();
	await expect(result).toContainText('条件付きで準備完了');
	await expect(result).toContainText('96.0% (≥ 98%)');
	await expect(result).toContainText('RUA_ALIGNMENT_BELOW_TARGET');
	for (const lang of Object.keys(messages)) {
		await page.locator('#language-menu').selectOption(lang);
		await expect(result).toContainText(messages[lang]['decision.CONDITIONALLY_READY']);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), lang).toBeLessThanOrEqual(1);
	}
	const diagnosis = JSON.parse(await readFile(diagnosisFile, 'utf8'));
	diagnosis.summary.enforcementReadinessApplicable = false;
	await page.locator('#rua-diagnosis-file').setInputFiles({
		name: 'inactive.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(diagnosis))
	});
	await submit.click();
	await expect(page.locator('#rua-inventory-confirmed')).toHaveCount(0);
	await page.locator('#language-menu').selectOption('en');
	await expect(result).toContainText(messages.en['readiness.notApplicable']);
});

test('the displayed rate stays below 98% and a missing diagnosis domain prevents confirmation', async ({ page }) => {
	const submit = page.locator('#rua-analysis-submit');
	const result = page.locator('#rua-analysis-result');
	await page.locator('#rua-analysis-files').setInputFiles(xml(nearThresholdXml));
	await submit.click();
	await page.locator('#rua-inventory-confirmed').check();
	await expect(result).toContainText('条件付きで準備完了');
	await expect(result).toContainText('97.99% (≥ 98%)');
	await expect(result).toContainText('97.99% (9799)');
	const diagnosis = JSON.parse(await readFile(diagnosisFile, 'utf8'));
	delete diagnosis.domain;
	delete diagnosis.authentication.source.domain;
	await page.locator('#rua-diagnosis-file').setInputFiles({
		name: 'missing-domain.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(diagnosis))
	});
	await submit.click();
	await expect(result).toContainText(messages.ja['error.invalidDiagnosis']);
	await expect(page.locator('#rua-inventory-confirmed')).toHaveCount(0);
	await expect(page.locator('#rua-analysis-export')).toBeDisabled();
});

test('an outdated RUA read cannot restore a result, and language changes preserve errors', async ({ page }) => {
	const files = page.locator('#rua-analysis-files');
	const submit = page.locator('#rua-analysis-submit');
	const result = page.locator('#rua-analysis-result');
	await files.setInputFiles(xml(allAlignedXml));
	await page.evaluate(() => {
		const read = File.prototype.arrayBuffer;
		File.prototype.arrayBuffer = function () {
			File.prototype.arrayBuffer = read;
			return new Promise(resolve => { window.finishRead = () => resolve(read.call(this)); });
		};
	});
	await submit.click();
	await expect(submit).toBeDisabled();
	await page.locator('#language-menu').selectOption('en');
	await expect(result).toHaveText(messages.en['page.analyzing']);
	await page.locator('#language-menu').selectOption('ja');
	await expect(result).toHaveText(messages.ja['page.analyzing']);
	await files.setInputFiles(xml(allAlignedXml.replace('<domain>example.com', '<domain>other.example')));
	await page.evaluate(() => window.finishRead());
	await expect(submit).toBeEnabled();
	await expect(result).toHaveText(messages.ja['page.pending']);
	await submit.click();
	await expect(result).toContainText(messages.ja['error.domainMismatch']);
	await page.locator('#language-menu').selectOption('en');
	await expect(result).toContainText(messages.en['error.domainMismatch']);
	await expect(page.locator('#rua-analysis-export')).toBeDisabled();
});
