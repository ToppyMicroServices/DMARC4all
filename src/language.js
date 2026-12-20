// The old key also contained automatic page defaults. Persist only explicit choices.
export const LANG_STORAGE_KEY = 'dmarc4all-language';
export const languages = {
	ja: ['日本語', '言語', '自動'],
	en: ['English', 'Language', 'Auto'],
	es: ['Español', 'Idioma', 'Automático'],
	de: ['Deutsch', 'Sprache', 'Automatisch'],
	ko: ['한국어', '언어', '자동'],
	vi: ['Tiếng Việt', 'Ngôn ngữ', 'Tự động'],
	th: ['ไทย', 'ภาษา', 'อัตโนมัติ'],
	km: ['ខ្មែរ', 'ភាសា', 'ស្វ័យប្រវត្តិ'],
	my: ['မြန်မာ', 'ဘာသာစကား', 'အလိုအလျောက်'],
	id: ['Bahasa Indonesia', 'Bahasa', 'Otomatis'],
	et: ['Eesti', 'Keel', 'Automaatne'],
	zh: ['简体中文', '语言', '自动'],
	ru: ['Русский', 'Язык', 'Авто'],
	bn: ['বাংলা', 'ভাষা', 'স্বয়ংক্রিয়']
};
export const SUPPORTED_LANGS = Object.keys(languages);

export function languageCode(value, supported = SUPPORTED_LANGS) {
	const code = String(value || '').trim().toLowerCase().split(/[-_]/)[0];
	return supported.includes(code) ? code : '';
}

export function resolveLanguage({ query, saved, browser = globalThis.navigator, supported = SUPPORTED_LANGS } = {}) {
	const match = value => languageCode(value, supported);
	const choice = query === 'auto' ? 'auto' : match(query) || match(saved) || 'auto';
	const preferred = [...(browser?.languages || []), browser?.language].map(match).find(Boolean);
	return { choice, lang: choice === 'auto' ? preferred || (supported.includes('en') ? 'en' : supported[0]) : choice };
}

export const PUBLIC_PAGES = [
	'index', 'tlsrpt_analyzer', 'rua_analyzer', 'header_analyzer', 'authentication_graph',
	'ai_usage', 'standards_privacy', 'dns_provider_guides', 'rua_service'
];

export function pagePath(page, code) {
	const prefix = SUPPORTED_LANGS.includes(code) ? '/' + code : '';
	return prefix + '/' + (page === 'index' ? '' : page);
}

// Unprefixed pages are the automatic UI. Search uses the explicit English edition.
export function canonicalPagePath(page, code) {
	return pagePath(page, SUPPORTED_LANGS.includes(code) ? code : 'en');
}

// Keep language-specific links crawlable. Assets and downloads live at the root.
export function localHref(raw, choice) {
	if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/|[?#])/i.test(raw)) return raw;
	const [, path, suffix] = raw.match(/^([^?#]*)(.*)$/);
	const pieces = path.replace(/^\.?\//, '').split('/');
	if (pieces.length > 1 && SUPPORTED_LANGS.includes(pieces[0])) pieces.shift();
	const file = pieces.join('/');
	const page = file.replace(/\.html$/, '') || 'index';
	if (PUBLIC_PAGES.includes(page)) return pagePath(page, choice) + suffix;
	if (file === 'llms.txt') return pagePath(file, choice) + suffix;
	return '/' + file + suffix;
}

function publishedPage() {
	return globalThis.document?.documentElement?.dataset?.searchPage;
}

function updatePublishedPage(choice, lang) {
	const page = publishedPage();
	const metadata = JSON.parse(document.getElementById('page-languages').textContent);
	const data = metadata[lang];
	const canonical = document.querySelector('link[rel="canonical"]');
	const fixedEdition = location.pathname.split('/')[1];
	const url = new URL(canonicalPagePath(page, fixedEdition), canonical.href).href;
	canonical.href = url;
	document.querySelector('link[rel="help"]').href = new URL(pagePath('llms.txt', choice), url).href;
	document.title = data.title;
	for (const meta of document.querySelectorAll('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]')) meta.content = data.description;
	for (const meta of document.querySelectorAll('meta[property="og:title"], meta[name="twitter:title"]')) meta.content = data.title;
	document.querySelector('meta[property="og:url"]').content = url;
	const schema = document.getElementById('page-schema');
	// Structured data describes the canonical edition even when Auto localizes the UI.
	const edition = SUPPORTED_LANGS.includes(fixedEdition) ? fixedEdition : 'en';
	const { title, description } = metadata[edition];
	schema.textContent = JSON.stringify({ ...JSON.parse(schema.textContent), name: title, description, url, inLanguage: edition });
	for (const item of document.querySelectorAll('[data-explainer]')) item.textContent = data[item.dataset.explainer];
}

export function currentLanguage(supported) {
	let saved = '';
	try { saved = localStorage.getItem(LANG_STORAGE_KEY); } catch { /* Optional preference. */ }
	const segment = publishedPage() && location.pathname?.split('/')[1];
	const query = SUPPORTED_LANGS.includes(segment) ? segment : new URLSearchParams(location.search).get('lang');
	return resolveLanguage({ query, saved, supported });
}

export function syncLanguageLinks() {
	const { choice, lang } = currentLanguage();
	if (publishedPage()) updatePublishedPage(choice, lang);
	for (const anchor of document.querySelectorAll('a[href]')) {
		if (anchor.hasAttribute('hreflang')) continue;
		const raw = anchor.getAttribute('href');
		if (publishedPage()) {
			let path = localHref(raw, choice);
			if (path === pagePath('llms.txt', choice)) {
				const label = anchor.querySelector('span');
				if (label) label.textContent = path;
			}
			// An explicit Auto query can override a saved language without clearing it.
			if (choice === 'auto' && new URLSearchParams(location.search).get('lang') === 'auto'
				&& PUBLIC_PAGES.some(page => pagePath(page, choice) === path)) path += '?lang=auto';
			if (path !== raw) anchor.setAttribute('href', path);
			continue;
		}
		if (!raw || !/^(?:\.\/)?[\w-]+\.html(?:[?#]|$)/.test(raw)) continue;
		const url = new URL(raw, location.href);
		if (choice === 'auto' && new URLSearchParams(location.search).get('lang') !== 'auto') url.searchParams.delete('lang');
		else url.searchParams.set('lang', choice);
		anchor.setAttribute('href', url.pathname.split('/').pop() + url.search + url.hash);
	}
}

export function mountLanguageMenu(apply) {
	const select = document.getElementById?.('language-menu');
	if (!select) return;
	function refresh() {
		const { lang, choice } = currentLanguage();
		const [name, label, automatic] = languages[lang];
		select.setAttribute('aria-label', label);
		select.replaceChildren(new Option(automatic + ' · ' + name, 'auto'));
		for (const [code, [title]] of Object.entries(languages)) {
			const option = new Option(title, code);
			option.lang = code;
			select.add(option);
		}
		select.value = choice;
		syncLanguageLinks();
		return lang;
	}
	refresh();
	select.addEventListener('change', () => {
		const choice = select.value;
		const url = new URL(location.href);
		let persisted = true;
		try {
			if (choice === 'auto') localStorage.removeItem(LANG_STORAGE_KEY);
			else localStorage.setItem(LANG_STORAGE_KEY, choice);
		} catch { persisted = false; }
		if (publishedPage()) {
			url.pathname = pagePath(publishedPage(), choice);
			url.searchParams.delete('lang');
			if (choice === 'auto' && !persisted) url.searchParams.set('lang', 'auto');
		} else if (choice === 'auto' && persisted) url.searchParams.delete('lang');
		else url.searchParams.set('lang', choice);
		if (!apply) {
			location.assign(url.href);
			return;
		}
		history.replaceState(history.state, '', url);
		apply(refresh());
		syncLanguageLinks();
	});
}
