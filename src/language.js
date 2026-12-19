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

export function resolveLanguage({ query, saved, browser = globalThis.navigator, supported = SUPPORTED_LANGS } = {}) {
	const match = value => {
		const code = String(value || '').trim().toLowerCase().split(/[-_]/)[0];
		return supported.includes(code) ? code : '';
	};
	const choice = query === 'auto' ? 'auto' : match(query) || match(saved) || 'auto';
	const preferred = [...(browser?.languages || []), browser?.language].map(match).find(Boolean);
	return { choice, lang: choice === 'auto' ? preferred || (supported.includes('en') ? 'en' : supported[0]) : choice };
}

export function currentLanguage(supported) {
	let saved = '';
	try { saved = localStorage.getItem(LANG_STORAGE_KEY); } catch { /* Optional preference. */ }
	const query = new URLSearchParams(location.search).get('lang');
	return resolveLanguage({ query, saved, supported });
}

export function syncLanguageLinks() {
	const { choice } = currentLanguage();
	for (const anchor of document.querySelectorAll('a[href]')) {
		const raw = anchor.getAttribute('href');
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
		if (choice === 'auto' && persisted) url.searchParams.delete('lang');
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
