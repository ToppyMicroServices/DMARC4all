import { expect, test } from '@playwright/test';

test('production reads the policy on submit without pasting or enabling extra probes', async ({ page, baseURL }) => {
	const origin = 'https://dmarc4all.toppymicros.com';
	const calls = [];
	const other = [];
	let mode = 'enforce';
	await page.route('https://**/*', async route => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin === origin && url.pathname === '/api/mta-sts') {
			calls.push([request.method(), request.headers().origin, request.postDataJSON()]);
			if (mode === 'timeout') return route.fulfill({ status: 502 });
			const policy = { mode, mx: ['mx.example.org'], maxAge: 86400 };
			return route.fulfill({ json: { domain: 'example.org', status: mode === 'error' ? 526 : 200, policy } });
		}
		if (url.origin === origin) {
			const response = await page.request.get(baseURL + url.pathname + url.search);
			return route.fulfill({ response });
		}
		const name = url.searchParams.get('name');
		const type = url.searchParams.get('type');
		if (!type) { other.push(url.hostname); return route.abort(); }
		const entries = { 'example.org': 'v=spf1 -all', '_mta-sts.example.org': 'v=STSv1; id=xyz',
			'_smtp._tls.example.org': 'v=TLSRPTv1; rua=mailto:report@example.org',
			'_dmarc.example.org': 'v=DMARC1; p=reject; sp=reject; rua=mailto:admin@example.org' };
		const data = name.includes('._domainkey.') ? 'v=DKIM1; p=synthetic' : entries[name];
		const Answer = type === 'TXT' && data ? [{ type: 16, data }]
			: type === 'MX' ? [{ type: 15, data: '10 mx.example.org.' }]
			: type === 'NS' ? ['ns1', 'ns2'].map(n => ({ type: 2, data: n + '.example.org.' }))
			: type === 'DS' ? [{ type: 43, data: '1 13 2 ' + 'ab'.repeat(32) }]
			: type === 'TLSA' ? [{ type: 52, name, data: '3 1 1 ( ' + 'aa'.repeat(32) + ' )' }] : [];
		await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { Status: 0, AD: true, Answer } });
	});
	await page.goto(origin + '/index.html?lang=ja');
	await expect(page.locator('#worker-policy')).toBeChecked();
	await expect(page.locator('.advanced-options #worker-policy')).toBeHidden();
	await page.locator('#domain').fill('example.org');
	await expect(page.locator('#policy-text')).toBeHidden();
	expect(calls).toEqual([]);
	const sts = page.locator('[data-dns-check="MTA-STS"]');
	for (const [value, state, score] of [['enforce', 'enforce', 100], ['testing', 'testing', 97], ['none', 'none', 95], ['error', 'unavailable', 95], ['timeout', 'unknown', 100]]) {
		mode = value;
		await page.locator('#go-deep-btn').click();
		await expect(sts).toHaveAttribute('data-dns-state', state);
		await expect(sts).toHaveAttribute('data-manual', 'false');
		await expect(page.locator('.score-number')).toHaveText(String(score));
		await expect(page.locator('.score-notice')).toHaveCount(state === 'unknown' ? 1 : 0);
		const summary = page.locator('.result-summary');
		if (value === 'error') {
			await expect(summary.locator('.deduction-reason')).toContainText('HTTP 526');
			await expect(summary.locator('.deduction-action')).toContainText('配信元サーバーの TLS 証明書');
			await expect(summary.locator('.deduction-action code')).toHaveText('https://mta-sts.example.org/.well-known/mta-sts.txt');
		}
		if (value === 'timeout') {
			await expect(summary.locator('.score-total .score-status')).toHaveText('暫定');
			await expect(summary.locator('.score-notice')).toContainText('MTA-STS');
			await expect(summary).not.toContainText('HTTP 526');
			await expect(summary.locator('.score-empty')).toHaveText('確認できた項目に減点はありません。');
		}
		if (value === 'enforce') {
			await expect(summary.locator('.score-total .score-status')).toHaveCount(0);
			await expect(summary.locator('.score-empty')).toHaveText('今回の診断で減点はありません。');
		}
	}
	await page.locator('.advanced-options > summary').click();
	await expect(page.locator('.advanced-options #worker-policy')).toBeVisible();
	await page.locator('#worker-policy').uncheck();
	await page.locator('#go-deep-btn').click();
	await expect(sts).toHaveAttribute('data-dns-state', 'unchecked');
	expect(calls).toEqual(Array(5).fill(['POST', origin, { domain: 'example.org' }]));
	expect(other).toEqual([]);
});
