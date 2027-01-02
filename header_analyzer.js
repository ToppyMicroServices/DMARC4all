import { MAX_MESSAGE_INPUT_BYTES, analyzeMessageInput } from './src/message-analysis.js?v=24';
import { HEADER_ANALYZER_MESSAGES } from './src/header-analyzer-i18n.js?v=24';
import { downloadJson } from './src/local-export.js?v=23';
import { registerPwa } from './src/pwa.js?v=23';
import { createToolI18n } from './src/tool-i18n.js?v=24';

const form = document.getElementById('header-analysis-form');
const input = document.getElementById('header-analysis-input');
const fileInput = document.getElementById('header-analysis-file');
const fileName = document.getElementById('header-analysis-file-name');
const result = document.getElementById('header-analysis-result');
const exportButton = document.getElementById('header-analysis-export');
const submitButton = form.querySelector('button[type="submit"]');
const t = createToolI18n(HEADER_ANALYZER_MESSAGES);

let inputType = 'headers';
let latestAnalysis = null;
let inputVersion = 0;

registerPwa();

function initializeLocalizedPage() {
	document.title = t('page.documentTitle');
	const description = document.querySelector('meta[name="description"]');
	if (description) description.setAttribute('content', t('page.description'));
	if (input) input.setAttribute('placeholder', t('page.placeholder'));
	if (latestAnalysis) renderAnalysis(latestAnalysis);
}

initializeLocalizedPage();
t.onLanguageChange(initializeLocalizedPage);

function element(name, text = '', className = '') {
	const node = document.createElement(name);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
}

function appendRow(parent, label, value) {
	const row = element('div', '', 'header-analysis-row');
	row.append(element('span', label, 'header-analysis-label'));
	row.append(element('span', value || t('common.notAvailable'), 'header-analysis-value'));
	parent.append(row);
}

function localizedToken(value) {
	const token = String(value || 'unknown').toLowerCase();
	const key = `status.${token}`;
	const translated = t(key);
	return translated === key ? token : translated;
}

function reportedValue(entries) {
	if (!entries.length) return t('common.notReported');
	return entries.map((entry) => entry.domain ? `${localizedToken(entry.result)} (${entry.domain})` : localizedToken(entry.result)).join(', ');
}

function uniqueFromDomain(analysis) {
	const domains = analysis && analysis.from && Array.isArray(analysis.from.domains) ? analysis.from.domains : [];
	const candidate = String(analysis && analysis.from && analysis.from.domain || '').trim();
	return domains.length === 1 && candidate === domains[0] ? candidate : '';
}

function invalidateExport() {
	latestAnalysis = null;
	if (exportButton) exportButton.disabled = true;
}

function localizedElement(name, key, className) {
	const node = element(name, t(key), className);
	node.dataset.toolI18n = key;
	return node;
}

function showPending() {
	const key = input.value ? 'page.pending' : 'page.waiting';
	// Avoid repeating the live region announcement on every keystroke.
	if (result.firstElementChild?.dataset.toolI18n !== key) {
		result.replaceChildren(localizedElement('p', key, 'muted'));
	}
}

function renderAnalysis(analysis) {
	// An ambiguous From domain can still be displayed, but cannot be exported.
	latestAnalysis = analysis;
	if (exportButton) exportButton.disabled = !uniqueFromDomain(analysis);
	result.replaceChildren();
	const summary = element('section', '', 'header-analysis-summary');
	summary.append(element('h2', t('analysis.evidence')));
	appendRow(summary, t('analysis.from'), analysis.from.domain || t('analysis.invalidFrom'));
	appendRow(summary, t('analysis.returnPath'), analysis.returnPath.domain);
	appendRow(summary, t('analysis.reportedDmarc'), reportedValue(analysis.authenticationResults.flatMap((entry) => entry.dmarc)));
	appendRow(summary, t('analysis.reportedSpf'), reportedValue(analysis.authenticationResults.flatMap((entry) => entry.spf)));
	appendRow(summary, t('analysis.receivedSpf'), reportedValue(analysis.receivedSpf));
	appendRow(summary, t('analysis.reportedDkim'), reportedValue(analysis.authenticationResults.flatMap((entry) => entry.dkim)));
	result.append(summary);

	const alignment = element('section', '', 'header-analysis-summary');
	alignment.append(element('h2', t('analysis.alignment')));
	appendRow(alignment, t('analysis.spf'), analysis.alignment.spf.length ? analysis.alignment.spf.map((entry) => entry.aligned === true ? t('analysis.aligned') : entry.aligned === false ? t('analysis.notAligned') : t('common.unknown')).join(', ') : t('analysis.noPassingSpf'));
	appendRow(alignment, t('analysis.dkim'), analysis.alignment.dkim.length ? analysis.alignment.dkim.map((entry) => entry.aligned === true ? t('analysis.aligned') : entry.aligned === false ? t('analysis.notAligned') : t('common.unknown')).join(', ') : t('analysis.noPassingDkim'));
	appendRow(alignment, t('analysis.inference'), localizedToken(analysis.alignment.dmarc.inferredResult));
	appendRow(alignment, t('analysis.verification'), t('analysis.reportedOnly'));
	result.append(alignment);

	const message = element('section', '', 'header-analysis-summary');
	message.append(element('h2', t('analysis.messagePath')));
	appendRow(message, t('analysis.dkimSignatures'), analysis.dkimSignatures.length ? analysis.dkimSignatures.map((signature) => signature.domain ? `${signature.domain}${signature.selector ? ` / ${signature.selector}` : ''}` : t('analysis.unknownDomain')).join(', ') : t('common.notPresent'));
	appendRow(message, t('analysis.messageId'), analysis.messageId);
	appendRow(message, t('analysis.receivedHops'), analysis.messagePath.length ? analysis.messagePath.join(' → ') : t('common.notAvailable'));
	appendRow(message, t('analysis.arcResults'), analysis.arcAuthenticationResults.length ? t('common.present') : t('common.notPresent'));
	result.append(message);
}

function errorMessageKey(error) {
	const message = String(error && error.message || error || '');
	if (/exceeds the 1 MiB input limit/i.test(message)) return 'error.fileTooLarge';
	if (/Message (?:input|headers)|header continuation|Malformed header|NUL byte/i.test(message)) return 'error.invalidInput';
	return 'error.unexpected';
}

function renderError(error, messageKey = '') {
	invalidateExport();
	result.replaceChildren();
	const panel = element('section', '', 'header-analysis-error');
	panel.append(localizedElement('h2', 'error.title'));
	panel.append(localizedElement('p', messageKey || errorMessageKey(error)));
	result.append(panel);
}

if (fileInput) {
	fileInput.addEventListener('change', async () => {
		inputVersion += 1;
		const selectedVersion = inputVersion;
		invalidateExport();
		input.value = '';
		inputType = 'headers';
		fileName.textContent = '';
		submitButton.disabled = false;
		showPending();
		const [file] = fileInput.files || [];
		if (!file) return;
		if (file.size > MAX_MESSAGE_INPUT_BYTES) {
			renderError(null, 'error.fileTooLarge');
			fileInput.value = '';
			return;
		}
		submitButton.disabled = true;
		try {
			const value = await file.text();
			if (selectedVersion !== inputVersion) return;
			input.value = value;
			inputType = 'eml';
			fileName.textContent = file.name;
			showPending();
		} catch (error) {
			if (selectedVersion !== inputVersion) return;
			fileInput.value = '';
			renderError(error, 'error.fileRead');
		} finally {
			if (selectedVersion === inputVersion) submitButton.disabled = false;
		}
	});
}

if (input) {
	input.addEventListener('input', () => {
		inputVersion += 1;
		invalidateExport();
		inputType = 'headers';
		submitButton.disabled = false;
		if (fileInput) fileInput.value = '';
		if (fileName) fileName.textContent = '';
		showPending();
	});
}

if (form) {
	form.addEventListener('submit', (event) => {
		event.preventDefault();
		if (submitButton.disabled) return;
		invalidateExport();
		try {
			renderAnalysis(analyzeMessageInput(input.value, { inputType }));
		} catch (error) {
			renderError(error);
		}
	});
}

if (exportButton) {
	exportButton.addEventListener('click', () => {
		if (!latestAnalysis) return;
		const rootDomain = uniqueFromDomain(latestAnalysis);
		if (!rootDomain) return;
		downloadJson(`dmarc4all-header-${rootDomain}.json`, {
			format: 'dmarc4all-header-analysis',
			schemaVersion: '1.0.0',
			domain: rootDomain,
			analyses: [latestAnalysis]
		});
	});
}
