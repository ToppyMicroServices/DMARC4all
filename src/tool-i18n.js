import { currentLanguage, mountLanguageMenu } from './language.js?v=23';

export function createToolI18n(messages) {
	let language = currentLanguage(Object.keys(messages)).lang;
	let onChange;
	const t = (key, variables = {}) => {
		const template = messages[language] && messages[language][key] || messages.en && messages.en[key] || key;
		return String(template).replace(/\{(\w+)\}/g, (_, name) => String(variables[name] ?? ''));
	};
	function translatePage() {
		document.documentElement.lang = language;
		for (const node of document.querySelectorAll('[data-tool-i18n]')) node.textContent = t(node.getAttribute('data-tool-i18n'));
		for (const node of document.querySelectorAll('[data-tool-i18n-aria-label]')) node.setAttribute('aria-label', t(node.getAttribute('data-tool-i18n-aria-label')));
		updateAlternateLinks(messages, language);
	}
	t.onLanguageChange = (callback) => { onChange = callback; };
	mountLanguageMenu(lang => {
		// Tools without a live renderer still need a full page translation.
		if (!onChange) return location.reload();
		language = lang;
		translatePage();
		onChange(language);
	});
	translatePage();
	return t;
}

function updateAlternateLinks(messages, language) {
	const canonical = typeof document.querySelector === 'function' ? document.querySelector('link[rel="canonical"]') : null;
	if (!document.documentElement?.dataset?.searchPage && canonical && document.head && typeof document.createElement === 'function') {
		const base = new URL(canonical.dataset.baseHref || canonical.getAttribute('href') || location.href, location.href);
		base.search = '';
		base.hash = '';
		canonical.dataset.baseHref = base.toString();
		const localizedUrl = (targetLanguage) => {
			const url = new URL(base);
			if (targetLanguage !== 'en') url.searchParams.set('lang', targetLanguage);
			return url.toString();
		};
		canonical.setAttribute('href', localizedUrl(language));
		document.head.querySelectorAll('link[data-tool-hreflang="true"]').forEach((node) => node.remove());
		for (const targetLanguage of Object.keys(messages)) {
			const link = document.createElement('link');
			link.rel = 'alternate';
			link.hreflang = targetLanguage;
			link.href = localizedUrl(targetLanguage);
			link.dataset.toolHreflang = 'true';
			document.head.appendChild(link);
		}
		const xDefault = document.createElement('link');
		xDefault.rel = 'alternate';
		xDefault.hreflang = 'x-default';
		xDefault.href = localizedUrl('en');
		xDefault.dataset.toolHreflang = 'true';
		document.head.appendChild(xDefault);
	}
}
