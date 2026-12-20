import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { copyPublicFiles } from '../scripts/build-site.mjs';
import { PUBLIC_PAGES, SUPPORTED_LANGS, localHref } from '../src/language.js';
import { esc } from '../src/safe-html.js';
import { copy } from '../scripts/discovery-copy.mjs';

const origin = 'https://dmarc4all.toppymicros.com';
const codes = ['', ...SUPPORTED_LANGS];
const href = (page, code) => origin + (code ? '/' + code : '') + '/' + (page === 'index' ? '' : page);

test('every public page is readable without scripts, canonical and linked to all its editions', t => {
	const output = mkdtempSync(join(tmpdir(), 'dmarc4all-search-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	copyPublicFiles(output);
	const read = (...parts) => readFileSync(join(output, ...parts), 'utf8');
	const sitemap = read('sitemap.xml');
	const locations = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
	assert.match(sitemap, /<sitemapindex /);
	const children = locations(sitemap);
	assert.equal(children.length, SUPPORTED_LANGS.length);
	assert.ok(!children.includes(origin + '/sitemap-default.xml'));
	assert.equal(read('sitemap-default.xml'), read('sitemap-en.xml'));
	assert.equal(read('sitemap-default.xml'), readFileSync(new URL('../sitemap-default.xml', import.meta.url), 'utf8'));
	const urls = SUPPORTED_LANGS.flatMap(code => {
		const file = `sitemap-${code}.xml`;
		assert.ok(children.includes(origin + '/' + file));
		const xml = read(file);
		assert.match(xml, /<urlset /);
		assert.equal(xml, readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
		const entries = locations(xml);
		assert.deepEqual(entries, PUBLIC_PAGES.map(page => href(page, code)));
		return entries;
	});
	assert.equal(urls.length, PUBLIC_PAGES.length * SUPPORTED_LANGS.length);
	assert.equal(new Set(urls).size, urls.length);
	assert.deepEqual(Object.keys(copy).sort(), [...SUPPORTED_LANGS].sort());
	assert.match(read('robots.txt'), /User-agent: \*\nAllow: \/\nDisallow: \/api\//);
	assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'));
	for (const code of codes) {
		const lang = code || 'en';
		const guide = read(code, 'llms.txt');
		if (code) assert.ok(read('llms.txt').includes(origin + '/' + code + '/llms.txt'));
		for (const page of PUBLIC_PAGES) {
			const url = href(page, code);
			const canonical = href(page, lang);
			const html = read(code, page + '.html');
			const tags = [...html.split('</head>')[0].matchAll(/<meta name="(google-site-verification|msvalidate\.01)" content="[\w-]+"/g)];
			assert.deepEqual(tags.map(tag => tag[1]), !code && page === 'index' ? ['google-site-verification', 'msvalidate.01'] : [], url);
			assert.equal(urls.includes(url), Boolean(code), url);
			assert.ok(guide.includes('(' + url + ')'), url);
			assert.ok(html.includes('<html lang="' + lang + '"'), url);
			assert.ok(html.includes(`rel="help" type="text/plain" href="${href('llms.txt', code)}"`), url);
			assert.equal(html.match(/rel="canonical"/g)?.length, 1, url);
			assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`), url);
			assert.equal(html.match(/<link rel="alternate" hreflang=/g)?.length, codes.length, url);
			for (const alt of codes) {
				assert.ok(html.includes(`hreflang="${alt || 'x-default'}" href="${href(page, alt || 'en')}"`), url + ' ' + alt);
			}
			assert.equal(html.match(/type="application\/ld\+json"/g)?.length, 1, url);
			const schema = JSON.parse(html.match(/id="page-schema"[^>]+>(.*?)<\/script>/)[1]);
			assert.equal(schema.url, canonical);
			assert.equal(schema.inLanguage, lang);
			assert.ok(schema.name && schema.description && html.includes('<title>' + esc(schema.name) + '</title>'), url);
			assert.ok(html.includes(`name="description" content="${esc(schema.description)}"`), url);
			assert.doesNotMatch(html, /noindex|\{RUA_\w+\}|>undefined</i);
			const body = html.split('<body')[1];
			assert.match(body, /<h1[^>]*>[^<]+<\/h1>/);
			assert.match(body, /<details class="page-languages">/);
			const languageLinks = [...body.matchAll(/<a lang="([a-z]+)" hreflang="\1" href="([^"]+)">/g)];
			assert.deepEqual(languageLinks.map(match => [match[1], match[2]]),
				SUPPORTED_LANGS.map(alt => [alt, href(page, alt)]), url);
			if (page === 'index') {
				assert.ok(body.includes(esc(copy[lang].checks)), url);
				assert.ok(body.includes('href="' + href('tlsrpt_analyzer', code).slice(origin.length) + '"'), url);
			}
			for (const [, target] of html.matchAll(/\s(?:href|src)="([^"#?]+)(?:[?#][^"]*)?"/g)) {
				if (/^(?:https?:|mailto:)/i.test(target)) continue;
				assert.ok(target.startsWith('/') && !target.startsWith('//'), url + ' ' + target);
				const path = join(output, target);
				assert.ok(existsSync(target.endsWith('/') ? join(path, 'index.html') : path) || existsSync(path + '.html'), url + ' ' + target);
			}
		}
	}
});

test('internal navigation keeps the tool, language and fragment while downloads stay at the root', () => {
	assert.equal(localHref('tlsrpt_analyzer.html#quote', 'bn'), '/bn/tlsrpt_analyzer#quote');
	assert.equal(localHref('/ja/ai_usage', 'de'), '/de/ai_usage');
	assert.equal(localHref('/zh/', 'auto'), '/');
	assert.equal(localHref('/ja/llms.txt', 'en'), '/en/llms.txt');
	assert.equal(localHref('schemas/test.json', 'es'), '/schemas/test.json');
	for (const url of ['https://example.org/', 'mailto:test@example.org', '#results']) assert.equal(localHref(url, 'ja'), url);
});
