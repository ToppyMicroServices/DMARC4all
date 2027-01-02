import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('score export and local comparison distinguish an unchecked 100 from observed recovery', async ({ page }) => {
	const external = [];
	await page.setViewportSize({ width: 360, height: 840 });
	await page.route('https://**/*', async route => {
		const url = new URL(route.request().url());
		const owner = url.searchParams.get('name');
		const type = url.searchParams.get('type');
		const headers = { 'access-control-allow-origin': '*' };
		if (!type) {
			external.push(url.hostname);
			if (url.hostname === 'mta-sts.example.org' && url.pathname === '/.well-known/mta-sts.txt') {
				return route.fulfill({ headers, contentType: 'text/plain', body: 'version: STSv1\nmode: enforce\nmx: mx.example.org\nmax_age: 86400' });
			}
			return route.abort();
		}
		const txt = {
			'example.org': 'v=spf1 -all',
			'_dmarc.example.org': 'v=DMARC1; p=reject; sp=reject; rua=mailto:private@example.org',
			'_mta-sts.example.org': 'v=STSv1; id=abc',
			'_smtp._tls.example.org': 'v=TLSRPTv1; rua=mailto:reports@example.org'
		};
		const data = owner.includes('._domainkey.') ? 'v=DKIM1; p=synthetic' : txt[owner];
		const Answer = type === 'TXT' && data ? [{ type: 16, data }]
			: type === 'MX' ? [{ type: 15, data: '10 mx.example.org.' }]
			: type === 'NS' ? ['ns1', 'ns2'].map(n => ({ type: 2, data: n + '.example.org.' }))
			: type === 'DS' ? [{ type: 43, data: '1 13 2 ' + 'ab'.repeat(32) }]
			: type === 'TLSA' ? [{ type: 52, name: owner, data: '3 1 1 ' + 'aa'.repeat(32) }] : [];
		await route.fulfill({ headers, json: { Status: 0, AD: true, Answer } });
	});
	await page.goto('/index.html?lang=ja');
	await page.locator('#domain').fill('example.org');
	await page.locator('#go-deep-btn').click();
	await expect(page.locator('.score-number')).toHaveText('100');
	await expect(page.locator('.score-total .score-status')).toHaveText('暫定');
	await expect(page.locator('.score-notice')).toContainText('MTA-STS');
	expect(external).toEqual([]);
	await page.locator('.advanced-options > summary').click();
	await page.locator('#external-probes').check();
	await page.locator('#go-deep-btn').click();
	await expect(page.locator('[data-dns-state="enforce"]')).toHaveCount(1);
	await expect(page.locator('.score-notice')).toHaveCount(0);
	await page.locator('.score-history > summary').click();
	const download = page.waitForEvent('download');
	await page.locator('.save-score').click();
	const score = JSON.parse(await readFile(await (await download).path(), 'utf8'));
	expect(score.overall).toBe(100);
	expect(score.unresolved).toEqual([]);
	expect(JSON.stringify(score)).not.toContain('private');
	const before = { ...score, observedAt: '2020-01-01T00:00:00.000Z', overall: 95, losses: { ...score.losses, 'MTA-STS': 5 } };
	const network = [];
	page.on('request', req => network.push(req.url()));
	async function compare(data) {
		const picker = page.waitForEvent('filechooser');
		await page.locator('.compare-score').click();
		await (await picker).setFiles({ name: 'earlier.score.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
	}
	await compare(before);
	const delta = page.locator('.score-delta');
	await expect(delta).toContainText('MTA-STS +5');
	for (const [patch, message] of [
		[{ domain: 'elsewhere.example' }, '同じドメイン'],
		[{ observedAt: score.observedAt }, '診断より前'],
		[{ version: '0.9' }, '採点ルールのバージョン'],
		[{ format: 'dmarc4all-diagnosis' }, '.score.json'],
		[{ profile: 'no_mail' }, 'メールの利用形態'],
		[{ unresolved: ['DKIM'] }, /以前の結果.*自動.*未確認.*DKIM/],
		[{ manual: true, unresolved: ['MTA-STS'] }, '貼り付けたポリシー'],
		[{ overall: null, unresolved: ['DMARC', 'SPF', 'DKIM'] }, '採点できませんでした']
	]) {
		await compare({ ...before, ...patch });
		await expect(delta).toContainText(message);
		await expect(delta).not.toContainText('スコアの差');
	}
	expect(network).toEqual([]);
	expect(await page.locator('.score-history').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
	await page.locator('#external-probes').uncheck();
	await page.locator('#go-deep-btn').click();
	await expect(page.locator('.score-notice')).toContainText('MTA-STS');
	await page.locator('.score-history > summary').click();
	await compare(before);
	await expect(delta).toContainText(/今回の自動確認.*未確認.*MTA-STS/);
	await expect(delta).not.toContainText('スコアの差');
});
