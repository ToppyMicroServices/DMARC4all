import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readReport, analyzeReport, ReportError } from '../src/tlsrpt-analysis.js?v=22';
import { quoteMetadata, readQuote } from '../src/tlsrpt-recovery.js';
import { example, quoted } from './fixtures/tlsrpt.js';

test('vendored pako browser module and license match the pinned dependency', () => {
	const bytes = path => readFileSync(new URL('../' + path, import.meta.url));
	assert.deepEqual(bytes('vendor/pako_deflate.min.js'), bytes('node_modules/pako/dist/browser/pako_deflate.esm.min.mjs'));
	assert.deepEqual(bytes('vendor/pako.LICENSE'), bytes('node_modules/pako/LICENSE'));
});

test('plain JSON, gzip, quoted base64 and a separate policy for each mechanism', async () => {
	const sample = example();
	const policy = sample.policies[0];
	sample.policies.push({ ...policy, policy: { ...policy.policy, 'policy-type': 'sts', 'policy-string': ['version: STSv1\nmode: enforce\nmax_age: 3600'] } });
	sample.policies.push({ ...policy, policy: { ...policy.policy, 'policy-type': 'tlsa' } });
	const json = JSON.stringify(sample);
	const compressed = gzipSync(json);
	const encoded = compressed.toString('base64').match(/.{1,60}/g).map(line => '> ' + line).join('\r\n');
	for (const data of [await readReport(new Blob([json])), await readReport(new Blob([compressed])), await readQuote(encoded), await readQuote(json)]) {
		assert.equal(data.json, json);
		assert.deepEqual(data.groups.map(item => item.type), ['no-policy-found', 'sts', 'tlsa']);
		assert.equal(data.groups[1].mode, 'enforce');
		assert.equal(data.crc32, undefined);
	}
});

test('damaged Google quotes must match every visible byte and the original four CRC bytes', async () => {
	for (const [count, domain] of [[0, 'example.com'], [23, 'example.com'], [1002, 'example.net']]) {
		const { text, json, gz, rendered } = quoted(count, domain);
		assert.deepEqual(quoteMetadata(text), { domain, day: '2026-01-02' });
		const report = await readQuote(text);
		assert.equal(report.json, json);
		assert.equal(report.json, gunzipSync(gz).toString());
		assert.equal(report.crc32, Buffer.from(gz).readUInt32LE(gz.length - 8).toString(16).padStart(8, '0').toUpperCase());
		assert.equal(report.groups[0].success, count);
		assert.equal((await readQuote(rendered, { domain, day: '2026-01-02' })).json, json);
	}
});

test('refuse incomplete or ambiguous evidence, wrong metadata and altered text with the same trailer', async () => {
	const { text, rendered } = quoted(23);
	await assert.rejects(readQuote(rendered), /Report Domain/);
	await assert.rejects(readQuote(text, { day: '2026-02-31' }), /Report-ID/);
	await assert.rejects(readQuote(text, { day: '2026-01-03' }), /CRC32/);
	await assert.rejects(readQuote(text, { domain: 'example.org' }), /CRC32/);
	await assert.rejects(readQuote(text.replace('‹', '‹A')), /CRC32/);
	await assert.rejects(readQuote(text.trimEnd().slice(0, -2)), /CRC32/);
	await assert.rejects(readQuote(quoted(42).text), /CRC32/); // one missing CRC byte
	await assert.rejects(readQuote('x'.repeat(65537)), /65,536/);
	await assert.rejects(readQuote('Report Domain: example.com'), /先頭/);
});

test('reject invalid counts, bad timestamps, missing policies and excessive detail', () => {
	for (const change of [
		r => { r.policies[0].summary['total-successful-session-count'] = -1; },
		r => { r.policies[0].summary['total-failure-session-count'] = 1.1; },
		r => { r['date-range']['end-datetime'] = '2026-02-31T00:00:00Z'; },
		r => { r['date-range']['start-datetime'] = '2026-03-01T00:00:00Z'; },
		r => { r.policies = []; },
		r => { r.policies[0]['failure-details'] = Array(10001).fill({}); }
	]) {
		const sample = example();
		change(sample);
		assert.throws(() => analyzeReport(sample), ReportError);
	}
});

test('enforce input and expanded limits and refuse invalid gzip CRC and unexpected formats', async () => {
	const bad = gzipSync(JSON.stringify(example()));
	bad[bad.length - 8] ^= 1;
	await assert.rejects(readReport(new Blob([bad])), /gzip/);
	await assert.rejects(readReport(new Blob(['<feedback/>'])), /XML/);
	await assert.rejects(readReport(new Blob([new Uint8Array([255])])), /UTF-8/);
	await assert.rejects(readReport(new Blob([])), /空の/);
	await assert.rejects(readReport(new Blob([new Uint8Array(5242881)])), /5 MiB/);
	await assert.rejects(readReport(new Blob([gzipSync(Buffer.alloc(10485761))])), /10 MiB/);
});
