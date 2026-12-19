import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { PUBLIC_PAGES } from '../src/language.js';
import { copyPublicFiles } from '../scripts/build-site.mjs';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
test('Cloudflare package contains the PWA shell and excludes development files', (t) => {
	const config = JSON.parse(readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
	assert.equal(config.name, 'toppymicros-dmarc4all');
	assert.equal(config.assets.directory, './dist');
	assert.equal(config.main, 'worker/mta-sts.js');
	assert.deepEqual(config.assets.run_worker_first, ['/api/mta-sts']);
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
