// Generate readable public pages from the same trusted message catalogs as the UI.
// This also runs in the dependency-free Cloudflare deployment job.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { canonicalPagePath, languages, SUPPORTED_LANGS, PUBLIC_PAGES, localHref, pagePath } from '../src/language.js';
import { esc } from '../src/safe-html.js';
import { TLS_MESSAGES } from '../src/tlsrpt-i18n.js';
import { RUA_ANALYZER_MESSAGES } from '../src/rua-analyzer-i18n.js';
import { HEADER_ANALYZER_MESSAGES } from '../src/header-analyzer-i18n.js';
import { AUTHENTICATION_GRAPH_MESSAGES } from '../src/authentication-graph-i18n.js';
import { copy } from './discovery-copy.mjs';

const origin = 'https://dmarc4all.toppymicros.com';
const editions = ['', ...SUPPORTED_LANGS];
const publicUrl = (page, lang) => origin + pagePath(page, lang);
const canonicalUrl = (page, lang) => origin + canonicalPagePath(page, lang);
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const tools = new Set(['index', 'tlsrpt_analyzer', 'rua_analyzer', 'header_analyzer', 'authentication_graph']);

function sitemapXml(container, element, locations) {
	const entries = locations.map(url => `  <${element}><loc>${esc(url)}</loc></${element}>`);
	return `<?xml version="1.0" encoding="UTF-8"?>
<${container} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</${container}>
`;
}

// Only canonical language editions belong in the active sitemap index.
function writeSitemaps(output) {
	const children = SUPPORTED_LANGS.map(code => {
		const file = `sitemap-${code}.xml`;
		const urls = PUBLIC_PAGES.map(page => publicUrl(page, code));
		writeFileSync(join(output, file), sitemapXml('urlset', 'url', urls));
		return origin + '/' + file;
	});
	// Keep the previously submitted URL working while it is retired from webmaster reports.
	writeFileSync(join(output, 'sitemap-default.xml'),
		sitemapXml('urlset', 'url', PUBLIC_PAGES.map(page => canonicalUrl(page, 'en'))));
	writeFileSync(join(output, 'sitemap.xml'), sitemapXml('sitemapindex', 'sitemap', children));
}

function catalogs(root, index) {
	const window = {};
	const context = createContext({ window, console });
	const scripts = Array.from(index.matchAll(/src="(i18n\/[\w-]+\.js)/g), m => m[1]);
	scripts.push('rua_config.js', 'i18n/rua_page.js', 'i18n/rua_bn.js', 'i18n/document_pages.js');
	for (const filename of scripts) runInContext(readFileSync(join(root, filename), 'utf8'), context, { filename });
	return {
		vars: window.RUA_CONFIG,
		pages: {
			index: window.I18N,
			rua_service: window.I18N,
			standards_privacy: window.DOCUMENT_I18N.standards,
			ai_usage: window.DOCUMENT_I18N.ai,
			dns_provider_guides: window.DOCUMENT_I18N.guides,
			tlsrpt_analyzer: TLS_MESSAGES,
			rua_analyzer: RUA_ANALYZER_MESSAGES,
			header_analyzer: HEADER_ANALYZER_MESSAGES,
			authentication_graph: AUTHENTICATION_GRAPH_MESSAGES
		}
	};
}

function metadata(page, lang, messages) {
	const { title, description, question, checks, reports, tlsTitle } = copy[lang];
	if (page === 'index') return { title: title + ' | DMARC4all', description, question, checks, reports };
	if (page === 'tlsrpt_analyzer') return { title: tlsTitle + ' | DMARC4all', description: messages.intro + ' ' + messages.fileHint };
	if (page === 'rua_service') return { title: messages['rua.h1'] + ' | DMARC4all', description: messages['rua.status.body'] };
	if (tools.has(page)) return { title: messages['page.documentTitle'], description: messages['page.description'] };
	return { title: messages['meta.title'] + ' | DMARC4all', description: messages['meta.description'] };
}

function head(page, code, data) {
	const lang = code || 'en';
	const { title, description } = data[lang];
	const url = canonicalUrl(page, code);
	const schema = {
		'@context': 'https://schema.org',
		'@type': tools.has(page) ? 'WebApplication' : 'WebPage',
		name: title, description, url, inLanguage: lang,
		publisher: { '@type': 'Organization', name: 'ToppyMicroServices OÜ' }
	};
	if (tools.has(page)) Object.assign(schema, {
		applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any',
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
	});
	const alternates = SUPPORTED_LANGS.map(alt =>
		`<link rel="alternate" hreflang="${alt}" href="${canonicalUrl(page, alt)}">`);
	alternates.push(`<link rel="alternate" hreflang="x-default" href="${canonicalUrl(page, 'en')}">`);
	return `<title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${url}">
  <link rel="help" type="text/plain" href="${publicUrl('llms.txt', code)}">
  ${alternates.join('\n  ')}
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <script id="page-schema" type="application/ld+json">${json(schema)}</script>
  <script id="page-languages" type="application/json">${json(data)}</script>`;
}

// Only the inline markup used by repository-owned rich text keys is allowed.
// Fail closed at build time if a new type of markup needs review.
function richText(text) {
	const tag = /<\/?(?:a|span|code|strong|p|ul|ol|li|pre|br)(?:\s+(?:(?:class|target|rel)="[^"<>]*"|href="(?:(?:https?:\/\/|mailto:)[^"<>\s]+|(?!\/\/)[#./\w-]+)"))*\s*\/?>/g;
	if (text.replace(tag, '').includes('<')) throw new Error('Unexpected catalog markup ' + text.slice(0, 120));
	return text;
}

function translate(html, messages, vars, lang, page) {
	function value(key) {
		const text = messages[key];
		if (typeof text !== 'string') throw new Error(`Missing ${lang}/${page}/${key}`);
		return text.replace(/\{(RUA_\w+)\}/g, (_, name) => vars[name]);
	}
	return html
		.replace(/<([a-z][\w-]*)\b([^>]*?\sdata-((?:doc-|tool-)?i18n(?:-html)?|tls)="([^"]+)"[^>]*)>[\s\S]*?<\/\1>/gi,
			(_, tag, attrs, kind, key) => {
				const text = value(key);
				return `<${tag}${attrs}>${kind.endsWith('-html') ? richText(text) : esc(text)}</${tag}>`;
			})
		.replace(/<[a-z][^>]*\sdata-((?:tool-)?i18n-(?:placeholder|aria-label)|tls-label)="([^"]+)"[^>]*>/gi,
			(tag, kind, key) => {
				const attr = kind.endsWith('placeholder') ? 'placeholder' : 'aria-label';
				const stripped = tag.replace(new RegExp(' ' + attr + '="[^"]*"'), '');
				return stripped.replace(/(\s*\/?>)$/, (_, end) => ` ${attr}="${esc(value(key))}"${end}`);
			})
		.replace(/<noscript>.*?<\/noscript>/g, () => `<noscript>${esc(copy[lang].requireJs)}</noscript>`);
}

function render(template, page, code, messages, vars, data) {
	const lang = code || 'en';
	const [name, label, automatic] = languages[lang];
	const header = template
		.replace(/\s*<meta name="(?:google-site-verification|msvalidate\.01)"[^>]*>/g, tag => code ? '' : tag)
		.replace(/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, '')
		.replace(/\s*<(?:link rel="canonical"|link [^>]*hreflang=|meta (?:name="(?:description|twitter:title|twitter:description)"|property="og:(?:title|description|url|locale)"))[^>]*>/g, '')
		.replace(/<title[^>]*>[^<]*<\/title>/, () => head(page, code, data))
		.replace(/data-default-lang="\w+"/, `data-default-lang="${lang}"`)
		.replace(/<html lang="\w+"/, `<html lang="${lang}" data-search-page="${page}"`);
	const fallback = tools.has(page) && page !== 'tlsrpt_analyzer' ? `<p>${esc(copy[lang].requireJs)}</p>` : '';
	const explain = page === 'index' ? `<section class="diagnosis-guide">
      <h2 data-explainer="question">${esc(data[lang].question)}</h2>
      <p data-explainer="checks">${esc(data[lang].checks)}</p>
      <p data-explainer="reports">${esc(data[lang].reports)}</p>
    </section>` : '';
	const links = SUPPORTED_LANGS.map(alt =>
		`<a lang="${alt}" hreflang="${alt}" href="${canonicalUrl(page, alt)}">${languages[alt][0]}</a>`);
	return translate(header, messages, vars, lang, page)
		.replace(/<select id="language-menu"[^>]*>.*?<\/select>/, () =>
			`<select id="language-menu" aria-label="${label}"><option value="${code || 'auto'}">${code ? name : automatic}</option></select>`)
		.replace(/\b(href|src)="([^"]+)"/g, (_, attr, raw) => `${attr}="${localHref(raw, code)}"`)
		.replace(/>\/llms\.txt<\/span>/g, () => `>${pagePath('llms.txt', code)}</span>`)
		.replace('</main>', () => `${explain}
    ${fallback ? `<noscript>${fallback}</noscript>` : ''}
    <details class="page-languages">
      <summary>${label}</summary>
      <nav aria-label="${label}">${links.join(' · ')}</nav>
    </details>
    </main>`);
}

export function buildLocalized(output, root) {
	const templates = Object.fromEntries(PUBLIC_PAGES.map(page =>
		[page, readFileSync(join(root, page + '.html'), 'utf8')]));
	const { pages, vars } = catalogs(root, templates.index);
	const indexes = {};
	for (const lang of SUPPORTED_LANGS) {
		mkdirSync(join(output, lang), { recursive: true });
		indexes[lang] = ['# DMARC4all', '', copy[lang].description, '', copy[lang].checks, '', copy[lang].reports, ''];
	}
	for (const page of PUBLIC_PAGES) {
		const data = Object.fromEntries(SUPPORTED_LANGS.map(lang => [lang, metadata(page, lang, pages[page][lang])]));
		for (const code of editions) {
			const html = render(templates[page], page, code, pages[page][code || 'en'], vars, data);
			writeFileSync(join(output, code, page + '.html'), html);
			if (code) {
				const { title, description } = data[code];
				indexes[code].push(`- [${title.replace(/ \| DMARC4all$/, '')}](${publicUrl(page, code)}) — ${description}`);
			}
		}
	}
	for (const [lang, lines] of Object.entries(indexes)) {
		lines.push('', `[DMARC4all · English](${origin}/llms-full.txt) · [GitHub](https://github.com/ToppyMicroServices/DMARC4all)`, '');
		writeFileSync(join(output, lang, 'llms.txt'), lines.join('\n'));
	}
	writeSitemaps(output);
}
