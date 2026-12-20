import { expect, test } from '@playwright/test';
import { SUPPORTED_LANGS } from '../../src/language.js';
import { resultCopy } from '../../src/result-copy.js';

async function fixture(page) {
	let outage = false;
	await page.route('https://**/*', async route => {
		const url = new URL(route.request().url());
		const name = url.searchParams.get('name');
		const type = url.searchParams.get('type');
		const headers = { 'access-control-allow-origin': '*' };
		if (!type) return route.abort();
		const Answer = [];
		const add = (type, data) => Answer.push({ name, type, data, TTL: 300 });
		let Status = outage ? 2 : 0;
		if (type === 'TXT') {
			if (name === '_dmarc.example.org') add(16, 'v=DMARC1; p=none; rua=mailto:d@example.org');
			if (name === 'example.org') add(16, 'v=spf1 include:mail.example.org ~all');
			if (name === 'active.example.net') add(16, 'v=DKIM1; p=synthetic');
			if (name === 'retired.example.net') add(16, 'v=DKIM1; p=');
			if (name === 'failed.example.net') Status = 2;
		}
		if (type === 'CNAME') {
			const targets = { selector1: 'active', selector2: 'unused', s1: 'retired', s2: 'failed' };
			const target = targets[name.split('.')[0]];
			if (target) add(5, target + '.example.net.');
		}
		if (type === 'NS') { add(2, 'ns1.example.org.'); add(2, 'ns2.example.org.'); }
		if (type === 'DS') add(43, '1 13 2 ' + 'ab'.repeat(32));
		if (type === 'MX') add(15, '10 mx.example.org.');
		if (type === 'CAA') add(257, '0 issue "ca.example.org"');
		await route.fulfill({ headers, json: { Status, AD: true, Answer: Status ? [] : Answer } });
	});
	await page.goto('/index.html?lang=ja');
	await page.locator('#domain').fill('example.org');
	return async (failed = false) => {
		outage = failed;
		await page.locator('#go-deep-btn').click();
		await expect(page.locator('.score-number')).toBeVisible();
	};
}

test('only losses lead, and each selector has its own DNS evidence', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const run = await fixture(page);
	await run();
	const summary = page.locator('.result-summary');
	await expect(summary.locator('.score-number')).toHaveText('70');
	await expect(summary.locator('.points')).toHaveText(['−15', '−5', '−5', '−2', '−2', '−1']);
	await expect(summary.locator('li').first()).toContainText('p=none');
	await expect(summary.locator('li').first()).toContainText('quarantine');
	await expect(summary.locator('li')).toHaveCount(6);
	await expect(summary.locator('li').filter({ hasText: '（sp）' })).toContainText('変更不要');
	await expect(summary.locator('li').filter({ hasText: '（~all）' })).toContainText('ソフトフェイル');
	await expect(summary.locator('.score-breakdown')).not.toContainText(/DKIM|CAA|送信基盤/);
	await expect(summary.locator('.score-total .score-status')).toHaveText('暫定');
	await expect(summary.locator('.score-notice')).toContainText('DKIM');
	await expect(summary.locator('.score-scope')).toContainText('公開 DNS');
	await expect(page.locator('.check-details')).not.toHaveAttribute('open', '');
	await expect(page.locator('.save-score')).toBeHidden();
	await expect(page.locator('.score-number')).toBeInViewport({ ratio: 1 });
	await expect(page.locator('.deduction-action').first()).toBeInViewport({ ratio: 1 });
	await page.locator('.check-details > summary').click();
	await page.locator('.check-row > summary').filter({ hasText: 'DKIM' }).click();
	const keys = page.locator('.selector-row');
	await expect(keys).toHaveCount(4);
	await expect(keys.locator('summary')).toHaveText([
		'selector1 公開鍵あり', 'selector2 委任先に公開鍵なし', 's1 鍵は失効済み（p= が空）', 's2 DNS 照会を完了できず'
	]);
	await expect(keys.locator('.mono').first()).toBeHidden();
	await keys.locator('summary').filter({ hasText: 'selector2' }).click();
	await expect(keys.locator('.mono:visible')).toHaveText('CNAME の委任先　unused.example.net');
	await expect(keys.filter({ hasText: '未設定' })).toHaveCount(0);
	await expect(page.locator('.selector-note')).toHaveText(resultCopy('ja').delegatedNote);
	await expect(page.locator('#report')).not.toContainText(/なぜ必要か|対策のヒント|未確認セレクタあり|送信基盤やヘッダで確認/);
	for (const field of ['MX', 'CAA']) {
		const entry = page.locator('.check-row').filter({ has: page.getByText(field, { exact: true }) });
		await entry.locator('summary').click();
		await expect(entry.locator('.mono')).toHaveText(field === 'MX' ? '10 mx.example.org.' : '0 issue "ca.example.org"');
	}
	await run(true);
	await expect(summary.locator('.score-number')).toHaveText('—');
	await expect(summary.locator('.score-total .score-status')).toHaveText('採点できませんでした');
	await expect(summary.locator('.score-total')).not.toContainText('/ 100');
	await expect(summary).toContainText(resultCopy('ja').retry);
	await expect(summary.locator('.points')).toHaveCount(0);
	await expect(summary).not.toContainText(resultCopy('ja').clean);
	await page.setViewportSize({ width: 1280, height: 800 });
	await run();
	await expect(summary.locator('.score-number')).toHaveText('70');
	await expect(summary.locator('.score-number')).toBeInViewport({ ratio: 1 });
	await expect(summary.locator('.deduction-action').first()).toBeInViewport({ ratio: 1 });
});

test('results fit narrow screens in every supported language', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 800 });
	const run = await fixture(page);
	await run();
	for (const lang of SUPPORTED_LANGS) {
		await page.locator('#language-menu').selectOption(lang);
		await expect(page.locator('.deduction-title')).toHaveText(resultCopy(lang).heading);
		await expect(page.locator('.deduction-action').first()).toHaveText(resultCopy(lang).none);
		const overflow = await page.locator('.result-summary').evaluate(el =>
			Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth));
		expect(overflow, lang).toBeLessThanOrEqual(1);
	}
});
