import test from 'node:test';
import assert from 'node:assert/strict';
import { daneState, stsState, policyMode, usableTlsa, validStsTxt } from '../src/transport.js';
import { txtIssue } from '../src/dns-score.js';
import { computeOverallScore, extractTXTRecords } from '../src/diagnostics.js';
import { resolveLanguage, SUPPORTED_LANGS } from '../src/language.js';

const dns = { Status: 0, AD: true };
const hosts = ['mx1.example.org', 'mx2.example.org'];
const record = { data: 'v=STSv1; id=abc' };
const policy = mode => 'version: STSv1\r\nmode: ' + mode + '\r\nmx: *.example.org\r\nmax_age: 86400\r\n';
const tls = '3 1 1 ' + 'ab'.repeat(32);
const base = {
	dmarc: { record: 'v=DMARC1; p=reject; sp=reject; rua=mailto:d@example.org' },
	effectivePolicy: 'reject',
	dkim: { confirmedSelectors: ['mail'] },
	spf: { records: ['v=spf1 -all'] },
	mx: { records: ['10 mx1.example.org.'] },
	mta_sts: { state: 'enforce', reporting: 'present', record: record.data },
	dane: { state: 'validated' }
};

test('use the first supported browser preference and preserve explicit choices', () => {
	const browser = { languages: ['fr-FR', 'zh-Hant-TW', 'ja'], language: 'it' };
	assert.deepEqual(resolveLanguage({ browser }), { choice: 'auto', lang: 'zh' });
	assert.equal(resolveLanguage({ browser, query: 'auto', saved: 'es' }).lang, 'zh');
	assert.equal(resolveLanguage({ browser, query: 'xx', saved: 'bn' }).lang, 'bn');
	assert.equal(resolveLanguage({ browser, query: 'en-GB', saved: 'ja' }).lang, 'en');
	assert.equal(resolveLanguage({ browser: { language: 'fr' } }).lang, 'en');
	for (const lang of SUPPORTED_LANGS) assert.equal(resolveLanguage({ browser: { language: lang } }).lang, lang);
});

test('the published mode requires successful, readable HTTPS and a valid matching policy', async () => {
	assert.equal(await stsState(dns, [record], hosts), 'unchecked');
	assert.equal(await stsState({ Status: 2 }, [], hosts), 'unknown');
	assert.equal(await stsState({ Status: 3 }, [], hosts), 'missing');
	assert.equal(await stsState(dns, [record, record], hosts), 'invalid');
	const status = payload => stsState(dns, [record], hosts, async () => payload);
	assert.equal(await status({ corsBlocked: true }), 'unknown');
	assert.equal(await status({ status: 526 }), 'unavailable');
	assert.equal(await status({ status: 200, text: policy('testing') }), 'testing');
	assert.equal(await status({ status: 200, text: policy('enforce') }), 'enforce');
	assert.equal(policyMode(policy('enforce'), ['a.mx1.example.org']), 'mismatch');
	assert.equal(policyMode(policy('enforce') + 'mode: none', hosts), 'enforce');
	assert.equal(policyMode('version: STSv1\nmode: none\nmax_age: 0', hosts), 'none');
	assert.equal(policyMode('mode: enforce', hosts), 'invalid');
});

test('check DNSSEC evidence for MX and every TLSA owner including backup MX', async () => {
	assert.equal(usableTlsa(tls), true);
	const grouped = '3 1 1 ( ' + 'AB'.repeat(32) + ' )';
	assert.equal(usableTlsa(grouped), true);
	assert.equal(usableTlsa('3 1 1 (\n' + 'ab'.repeat(16) + '\n' + 'cd'.repeat(16) + '\n)'), true);
	assert.equal(usableTlsa(grouped.slice(0, -1)), false);
	assert.equal(usableTlsa(grouped.replace('AB', '')), false);
	assert.equal(usableTlsa(grouped + ' extra'), false);
	assert.equal((await daneState(dns, hosts, async () => ({ ...dns, Answer: [{ type: 52, data: grouped }] }))).state, 'validated');
	assert.equal(usableTlsa('\\# 35 030101' + 'ab'.repeat(32)), true);
	assert.equal(usableTlsa('1 1 1 ' + 'ab'.repeat(32)), false);
	assert.equal(usableTlsa('3 1 1 ab'), false);
	const reply = { ...dns, Answer: [{ type: 52, data: tls }] };
	const lookup = async (name, type) => {
		assert.equal(type, 'TLSA');
		assert.ok(name.startsWith('_25._tcp.mx'));
		return reply;
	};
	assert.equal((await daneState(dns, hosts, lookup)).state, 'validated');
	assert.equal((await daneState({ ...dns, AD: false }, hosts, lookup)).state, 'unverified');
	assert.equal((await daneState(dns, hosts, async () => ({ ...reply, CD: true }))).state, 'unverified');
	assert.equal((await daneState(dns, hosts, async name => name.includes('mx2') ? dns : reply)).state, 'partial');
	assert.equal((await daneState(dns, hosts, async () => ({ Status: 2 }))).state, 'unknown');
	assert.equal((await daneState(dns, hosts, async () => ({ Status: 3 }))).state, 'missing');
	assert.equal((await daneState(dns, hosts, async () => { throw new Error(); })).state, 'unknown');
});

test('deductions for STS and DANE are independent of reporting, with exceptions for Null MX and unverified evidence', () => {
	const score = changes => computeOverallScore({ ...base, ...changes }).score;
	assert.equal(score({}), 100);
	for (const [state, points] of Object.entries({ missing: 5, testing: 3, none: 5, invalid: 5, mismatch: 5, unavailable: 5, enforce: 0, unknown: 0, unchecked: 0 })) {
		assert.equal(score({ mta_sts: { ...base.mta_sts, state } }), 100 - points, state);
	}
	assert.equal(score({ dane: { state: 'partial' } }), 97);
	assert.equal(score({ dane: { state: 'missing' }, mta_sts: { state: 'testing', reporting: 'missing' } }), 90);
	assert.equal(score({ dane: { state: 'unknown' }, mta_sts: { state: 'unknown' } }), 100);
	assert.equal(score({ mx: { records: ['0 .'] }, dane: { state: 'missing' }, mta_sts: { state: 'missing', reporting: 'missing' } }), 100);
	assert.equal(score({ mx: { state: 'missing' }, dnsHosting: { ns: ['ns.example.org'], complete: true }, dnssec: { noDelegation: true } }), 92);
	assert.equal(score({ dnsHosting: { ns: [] }, dnssec: { noDelegation: true } }), 100);
});

test('TXT consistency is per purpose, joins TXT strings and does not double-charge for an existing deduction', () => {
	const issue = (protocol, ...values) => txtIssue(protocol, 'example.org', values.map(data => ({ data })));
	assert.equal(issue('SPF', 'v=spf1 -all', 'site-verification=ok', 'v=spf10'), null);
	assert.equal(issue('TLS-RPT', 'v=TLSRPTv1; rua=mailto:a@example.org,mailto:b@example.org'), null);
	assert.equal(issue('DKIM', 'v=DKIM1; p='), null);
	const chunks = extractTXTRecords({ Answer: [{ type: 16, data: '"v=spf1 " "-all"' }] });
	assert.equal(txtIssue('SPF', 'example.org', chunks), null);
	const conflict = issue('DMARC', 'v=DMARC1; p=reject; p=none');
	assert.equal(conflict.field, 'p');
	assert.equal(issue('SPF', 'v=spf1 -all +all').state, 'conflict');
	assert.equal(issue('TLS-RPT', 'v=TLSRPTv1; rua=').field, 'rua');
	assert.equal(issue('MTA-STS', 'v=STSv1; id=a; id=b').field, 'id');
	const score = (txtIssues, overrides) => computeOverallScore({ ...base, ...overrides, txtIssues }).score;
	assert.equal(score([conflict, conflict]), 97);
	const records = ['v=spf1 -all', 'v=spf1 +all'];
	assert.equal(score([issue('SPF', ...records)], { spf: { records } }), score([], { spf: { records } }));
});

test('MTA-STS supports reordered HTTPS fields and TXT extensions before or after id', async () => {
	const text = 'mode: enforce\nmx: *.example.org\nversion: STSv1\nx-test: example\nmax_age: 86400\nx-test: another';
	const https = async () => ({ status: 200, ct: 'text/plain; charset=utf-8', text });
	assert.equal(policyMode(text, hosts), 'enforce');
	assert.equal(policyMode(text.replace('version:', 'Version:'), hosts), 'invalid');
	assert.equal(policyMode(text.replace('version: STSv1', 'version: STSv1\nversion: STSv1'), hosts), 'enforce');
	for (const data of ['v=STSv1; x-test=abc; id=20261219', 'v=STSv1; id=abc; 2.ext=a;']) {
		assert.equal(validStsTxt(data), true);
		assert.equal(txtIssue('MTA-STS', 'example.org', [{ data }]), null);
		assert.equal(await stsState(dns, [{ data }], hosts, https), 'enforce');
	}
	for (const data of ['id=old; v=STSv1', 'v=STSv1; x=1', 'v=STSv1; id=abc; bad', 'v=STSv1; x=1; id=bad-id']) {
		assert.equal(validStsTxt(data), false);
	}
});

test('SC-02 testing detects uncovered backup MX and singletons use their first value', async () => {
	const source = policy('testing').replace('*.example.org', hosts[0]);
	assert.equal(policyMode(source, hosts), 'mismatch');
	assert.equal(policyMode(source, []), 'unknown');
	assert.equal(policyMode(source + 'mode: enforce', [hosts[0]]), 'testing');
	const data = 'v=STSv1; id=first; id=second';
	assert.equal(validStsTxt(data), true);
	assert.equal(txtIssue('MTA-STS', 'example.org', [{ data }]).state, 'conflict');
	assert.equal(await stsState(dns, [{ data }], hosts, async () => ({ status: 200, text: policy('testing') })), 'testing');
});

test('SC-04 a failed TLSA lookup is not evidence for a partially protected route', async () => {
	const absent = { Status: 3 };
	const ok = { ...dns, Answer: [{ type: 52, data: tls }] };
	for (const [other, expected] of [[{ Status: 2 }, 'unknown'], [{ ...ok, AD: false }, 'unknown'],
		[{ ...ok, TC: true }, 'unknown'], [ok, 'partial'], [absent, 'missing']]) {
		for (const order of [hosts, [...hosts].reverse()]) {
			const observed = await daneState(dns, order, async name => name.includes('mx1') ? absent : other);
			assert.equal(observed.state, expected);
		}
	}
});
