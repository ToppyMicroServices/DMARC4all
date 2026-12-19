import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import worker, { readPublicPolicy } from '../worker/mta-sts.js';
import { fetchWorkerPolicy, publicPolicyDomain, stsState } from '../src/transport.js';
import { buildPortableReport } from '../src/portable-report.js';

const domain = 'example.org';
const endpoint = 'https://dmarc4all.toppymicros.com/api/mta-sts';
const content = 'mode: enforce\nversion: STSv1\nmx: *.example.org\nmax_age: 86400\nextra: omitted';
const policy = { mode: 'enforce', maxAge: 86400, mx: ['*.example.org'] };
const env = { STS_LIMIT: { limit: async () => ({ success: true }) } };
const request = (payload, options = {}) => new Request(endpoint, {
	method: 'POST', headers: { Origin: new URL(endpoint).origin, 'Content-Type': 'application/json' },
	body: JSON.stringify(payload), ...options
});

test('only bounded same-origin JSON for a public domain can request the fixed STS resource', async t => {
	for (const value of ['localhost', 'a.local', 'a.internal', '127.0.0.1', '[::1]', 'a.b/path', 'https://a.b', 'a.b:80', 'a@b.co', 'a.example.org?', 'a..org', 'a'.repeat(64) + '.org']) {
		assert.equal(publicPolicyDomain(value), false, value);
	}
	assert.equal(publicPolicyDomain('xn--bcher-kva.de'), true);
	const calls = [];
	t.mock.method(globalThis, 'fetch', async (url, opts) => {
		calls.push({ url, opts });
		return new Response(content);
	});
	assert.equal((await worker.fetch(new Request(endpoint), env)).status, 405);
	assert.equal((await worker.fetch(request({ domain }, { headers: { Origin: 'https://elsewhere.org' } }), env)).status, 403);
	for (const payload of [null, { domain, text: 'extra' }, { domain: 'a.local' }, { domain: 'x'.repeat(900) }]) {
		assert.equal((await worker.fetch(request(payload), env)).status, 400);
	}
	assert.equal((await worker.fetch(request({ domain }), { STS_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
	assert.equal(calls.length, 0);
	const response = await worker.fetch(request({ domain }), env);
	assert.match(response.headers.get('cache-control'), /no-store/);
	assert.deepEqual(await response.json(), { domain, status: 200, policy });
	assert.equal(calls.length, 1);
	assert.equal(calls[0].url, 'https://mta-sts.example.org/.well-known/mta-sts.txt');
	assert.equal(calls[0].opts.redirect, 'manual');
	assert.deepEqual(calls[0].opts.headers, { Accept: 'text/plain' });
});

test('keep policy HTTP failures separate from a Worker outage, oversized responses and unexpected content', async t => {
	const dns = { Status: 0 }, records = [{ data: 'v=STSv1; id=abc' }];
	let respond;
	t.mock.method(globalThis, 'fetch', async () => readPublicPolicy(domain, respond));
	const check = () => stsState(dns, records, ['mx.example.org'], () => fetchWorkerPolicy(domain));
	for (const status of [302, 404, 526]) {
		respond = async () => new Response('not a policy', { status });
		assert.equal(await check(), 'unavailable');
	}
	respond = async () => { throw new Error('timeout'); };
	assert.equal(await check(), 'unknown');
	respond = async () => new Response(content + 'x'.repeat(65536));
	assert.equal(await check(), 'unknown');
	respond = async () => new Response(content, { headers: { 'content-type': 'text/html' } });
	assert.equal(await check(), 'invalid');
	respond = async () => new Response(content);
	assert.equal(await check(), 'enforce');
	respond = async () => new Response(content.replace('*.example.org', 'other.example.org'));
	assert.equal(await check(), 'mismatch');
});

test('worker-only export identifies the source without implying an RDAP lookup or exporting the body', async () => {
	const report = buildPortableReport({
		domain, meta: { workerPolicy: true, resolver: 'Cloudflare' },
		score: { checks: [{ protocol: 'MTA-STS', deduction: 3 }] },
		mta_sts: { state: 'testing', mode: 'testing', httpStatus: 200, text: 'redacted' }
	});
	assert.deepEqual(report.scope.externalReferenceChecks, { enabled: true, attemptedSources: ['mta_sts_worker_https'] });
	assert.equal(report.schemaVersion, '1.4.0');
	assert.equal(report.mtaStsCheck.deduction, 3);
	assert.ok(!JSON.stringify(report).includes('redacted'));
	const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
	addFormats(ajv);
	for (const version of ['1.2.0', '1.3.0', '1.4.0']) {
		const path = '../schemas/diagnosis-result-' + version + '.schema.json';
		ajv.addSchema(JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')));
	}
	assert.ok(ajv.validate(report.$schema, report), JSON.stringify(ajv.errors));
});
