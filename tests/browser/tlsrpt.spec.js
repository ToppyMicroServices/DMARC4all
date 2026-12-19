import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { example, quoted } from '../fixtures/tlsrpt.js';

test('mobile reader is reachable with no DNS check, distinguishes modes and explains failed recovery', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/index.html?lang=ja');
	await page.getByRole('link', { name: /TLS-RPT を日本語で読む/ }).click();
	await expect(page.getByRole('heading', { name: 'TLS-RPT を日本語で読む' })).toBeVisible();
	await expect(page.getByLabel('ファイルを選ぶ')).toBeAttached();
	await expect(page.getByLabel('レポートの件名と文字化け部分')).toBeHidden();
	await page.getByRole('button', { name: '文字化けした本文から復元' }).click();
	await expect(page.getByLabel('ファイルを選ぶ')).toBeHidden();
	const quote = page.getByLabel('レポートの件名と文字化け部分');
	const { text } = quoted(23);
	await quote.fill(text);
	await expect(page.getByLabel(/対象ドメイン/)).toHaveValue('example.com');
	await expect(page.getByLabel(/集計日/)).toHaveValue('2026-01-02');
	await page.getByRole('button', { name: '復元して解析する' }).click();
	await expect(page.getByRole('status')).toContainText('CRC32 が一致');
	await expect(page.getByRole('article')).toContainText('ポリシーを検出できず');
	await expect(page.getByRole('article')).toContainText('暗号化されずに届いたという意味ではありません');
	await expect(page.getByText(/個別のメール/)).toBeVisible();
	await quote.fill(text.trimEnd().slice(0, -3));
	await expect(page.getByRole('article')).toHaveCount(0);
	await page.getByRole('button', { name: '復元して解析する' }).click();
	await expect(page.getByRole('status')).toContainText('元のメール');
	await expect(page.getByRole('button', { name: 'JSON を保存' })).toBeHidden();
	await page.getByRole('button', { name: '入力と結果を消去' }).click();
	await expect(quote).toHaveValue('');
	await expect(page.getByLabel(/対象ドメイン/)).toHaveValue('');
});

test('agent contract distinguishes real, recovered, sample and invalid data without sending a report', async ({ page }) => {
	await page.goto('/tlsrpt_analyzer.html?lang=ja');
	await page.evaluate(() => document.fonts.ready);
	const outgoing = [];
	const origin = new URL(page.url()).origin;
	page.on('request', request => {
		const url = new URL(request.url());
		if (request.method() === 'GET' && url.origin === origin && !url.search
			&& request.resourceType() === 'font' && /^\/assets\/fonts\/[\w-]+\.woff2$/.test(url.pathname)) return;
		outgoing.push(request.method());
	});
	const status = page.locator('#status');
	await page.locator('#sample').click();
	await expect(status).toHaveAttribute('data-source', 'sample');
	await expect(page.getByRole('article')).toContainText('有効期限');
	const input = page.locator('#report-file');
	const json = JSON.stringify(example(12345));
	await input.setInputFiles({ name: 'sample.json.gz', mimeType: 'application/tlsrpt+gzip', buffer: gzipSync(json) });
	await expect(status).toHaveAttribute('data-state', 'ready');
	await expect(status).toHaveAttribute('data-source', 'file');
	const card = page.locator('#results article[data-policy="no-policy-found"]');
	await expect(card.locator('h3')).toHaveText('example.com');
	await expect(card.locator('[data-success]')).toHaveAttribute('data-success', '12345');
	await expect(card.locator('[data-failure]')).toHaveAttribute('data-failure', '0');
	await page.locator('#quote-mode').click();
	const q = quoted(1002, 'example.net');
	await page.locator('#quote').fill(q.text);
	await page.locator('#recover').click();
	await expect(status).toHaveAttribute('data-source', 'recovered');
	const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
	expect(await readFile(await download.path(), 'utf8')).toBe(q.json);
	await page.locator('#quote').fill('incomplete');
	await page.locator('#recover').click();
	await expect(status).toHaveAttribute('data-state', 'error');
	await expect(page.locator('#results')).toBeHidden();
	await expect(page.locator('#report')).toBeEmpty();
	await page.locator('#clear').click();
	await expect(status).toHaveAttribute('data-state', 'idle');
	expect(outgoing).toEqual([]);
});

test('groups, long names and batched errors remain readable at phone widths', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/tlsrpt_analyzer.html?lang=ja');
	const data = example();
	data['report-id'] = 'x'.repeat(600);
	const errors = Array(21).fill({ 'result-type': 'sts-policy-fetch-error', 'failed-session-count': 1, 'failure-reason-code': '<b>server</b>' });
	data.policies.push({
		policy: { 'policy-type': 'sts', 'policy-domain': 'example.org', 'policy-string': ['mode: enforce'] },
		summary: { 'total-successful-session-count': 5, 'total-failure-session-count': 21 },
		'failure-details': errors
	}, { ...data.policies[0], policy: { 'policy-type': 'tlsa', 'policy-domain': 'example.net' } });
	await page.getByLabel('ファイルを選ぶ').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
	await expect(page.getByRole('article')).toHaveCount(3);
	await expect(page.getByText(/enforce（強制）/)).toBeVisible();
	await expect(page.getByText('DANE（TLSA）')).toBeVisible();
	await page.getByText('報告元・集計期間・レポート ID').click();
	await page.getByRole('button', { name: /次の 20 件/ }).click();
	await expect(page.getByText('<b>server</b>')).toHaveCount(21);
	await expect(page.locator('#report b')).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
