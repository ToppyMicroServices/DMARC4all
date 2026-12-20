import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { PUBLIC_PAGES, pagePath } from '../src/language.js';
import worker from '../worker/public-site.js';
import { copyPublicFiles } from '../scripts/build-site.mjs';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
test('Cloudflare package contains the PWA shell and excludes development files', (t) => {
	const config = JSON.parse(readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
	assert.equal(config.name, 'toppymicros-dmarc4all');
	assert.equal(config.assets.directory, './dist');
	assert.equal(config.main, 'worker/public-site.js');
	assert.equal(config.assets.binding, 'ASSETS');
	assert.deepEqual(new Set(config.assets.run_worker_first), new Set([
		'/api/mta-sts', '/index',
		...PUBLIC_PAGES.flatMap(page => [pagePath(page), '/' + page + '.html']),
	]));
	assert.ok(config.compatibility_flags.includes('global_fetch_strictly_public'));
	const output = mkdtempSync(join(tmpdir(), 'dmarc4all-site-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	copyPublicFiles(output);
	const sw = readFileSync(join(output, 'sw.js'), 'utf8');
	const paths = sw.match(/const PRECACHE_PATHS = \[([\s\S]*?)\];/)[1];
	const files = new Set(['index.html', 'robots.txt', 'sitemap.xml', 'examples/rua-report.example.xml']);
	for (const [, url] of paths.matchAll(/['"]\/([^'"]*)['"]/g)) {
		files.add(url.split('?')[0] || 'index.html');
	}
	assert.ok(files.has('app.js') && files.has('offline.html'));
	for (const file of files) {
		if (PUBLIC_PAGES.some(page => file === page + '.html')) {
			const html = readFileSync(join(output, file), 'utf8');
			assert.ok(html.includes('data-search-page="' + file.slice(0, -5) + '"'), file);
			continue;
		}
		assert.deepEqual(readFileSync(join(output, file)), readFileSync(join(root, file)), file);
	}
	for (const file of ['.git', '.github', '.beads', 'bin', 'node_modules', 'tests', 'scripts', 'worker',
		'CNAME', 'wrangler.jsonc', 'package.json', 'package-lock.json', 'playwright.config.js']) {
		assert.equal(existsSync(join(output, file)), false, file);
	}
});

test('legacy language URLs redirect to the matching public edition', async () => {
	const origin = 'https://dmarc4all.toppymicros.com';
	const assets = [];
	const env = { ASSETS: { fetch: request => {
		assets.push(request);
		return new Response('asset');
	} } };
	const cases = [
		['/?lang=ja', '/ja/'],
		['/index.html?lang=EN-us', '/en/'],
		['/tlsrpt_analyzer.html?lang=bn&from=report', '/bn/tlsrpt_analyzer?from=report'],
		['/rua_service?lang=de', '/de/rua_service'],
	];
	for (const [source, target] of cases) {
		const response = await worker.fetch(new Request(origin + source, { method: 'HEAD' }), env);
		assert.equal(response.status, 301);
		assert.equal(response.headers.get('location'), origin + target);
	}
	for (const path of ['/', '/?lang=auto', '/?lang=invalid', '/ja/', '/missing?lang=de']) {
		const request = new Request(origin + path);
		const response = await worker.fetch(request, env);
		assert.equal(await response.text(), 'asset', path);
		assert.equal(assets.at(-1), request);
	}
	const api = await worker.fetch(new Request(origin + '/api/mta-sts?lang=ja'), env);
	assert.equal(api.status, 404);
	assert.equal(assets.length, 5);
});
