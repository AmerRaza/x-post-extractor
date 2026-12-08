const DEFAULT_SETTINGS = {
  theme: 'system',
  defaultFormat: 'txt',
  includeAuthor: true,
  includeDate: true,
  includeUrl: true,
  includeImages: true,
  includeVideo: true,
  autoScroll: true,
  includeReplies: false,
  numberPosts: true,
  removeHashtags: false,
  maxScrollAttempts: 8
};

const themeSelect = document.getElementById('theme');
const defaultFormatSelect = document.getElementById('defaultFormat');
const includeAuthorCheckbox = document.getElementById('includeAuthor');
const includeDateCheckbox = document.getElementById('includeDate');
const includeUrlCheckbox = document.getElementById('includeUrl');
const includeImagesCheckbox = document.getElementById('includeImages');
const includeVideoCheckbox = document.getElementById('includeVideo');
const autoScrollCheckbox = document.getElementById('autoScroll');
const includeRepliesCheckbox = document.getElementById('includeReplies');
const numberPostsCheckbox = document.getElementById('numberPosts');
const removeHashtagsCheckbox = document.getElementById('removeHashtags');
const maxScrollAttemptsInput = document.getElementById('maxScrollAttempts');
const saveButton = document.getElementById('saveBtn');
const resetButton = document.getElementById('resetSettings');
const statusMessage = document.getElementById('status-message');
const extractionCountElement = document.getElementById('extractionCount');
const lastExtractionElement = document.getElementById('lastExtraction');
const backToExtensionLink = document.getElementById('backToExtension');

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  loadStats();
  applyTheme();

  saveButton.addEventListener('click', saveSettings);
  resetButton.addEventListener('click', () => {
    if (confirm('Reset all settings to defaults?')) {
      resetSettings();
    }
  });

  themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));

  if (backToExtensionLink) {
    backToExtensionLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.close();
    });
  }
});

function loadSettings() {
  chrome.storage.sync.get('settings', (data) => {
    const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };

    themeSelect.value = settings.theme;
    defaultFormatSelect.value = settings.defaultFormat;
    includeAuthorCheckbox.checked = settings.includeAuthor;
    includeDateCheckbox.checked = settings.includeDate;
    includeUrlCheckbox.checked = settings.includeUrl;
    includeImagesCheckbox.checked = settings.includeImages;
    includeVideoCheckbox.checked = settings.includeVideo;
    autoScrollCheckbox.checked = settings.autoScroll;
    includeRepliesCheckbox.checked = settings.includeReplies;
    numberPostsCheckbox.checked = settings.numberPosts;
    removeHashtagsCheckbox.checked = settings.removeHashtags;
    maxScrollAttemptsInput.value = settings.maxScrollAttempts;

    applyTheme(settings.theme);
  });
}

function loadStats() {
  chrome.storage.local.get(['extractionCount', 'lastExtraction'], (data) => {
    extractionCountElement.textContent = data.extractionCount || 0;
    lastExtractionElement.textContent = data.lastExtraction
      ? new Date(data.lastExtraction).toLocaleString()
      : 'Never';
  });
}

function saveSettings() {
  const maxScrollAttempts = clampNumber(
    parseInt(maxScrollAttemptsInput.value, 10),
    1,
    30,
    DEFAULT_SETTINGS.maxScrollAttempts
  );
  maxScrollAttemptsInput.value = maxScrollAttempts;

  const settings = {
    theme: themeSelect.value,
    defaultFormat: defaultFormatSelect.value,
    includeAuthor: includeAuthorCheckbox.checked,
    includeDate: includeDateCheckbox.checked,
    includeUrl: includeUrlCheckbox.checked,
    includeImages: includeImagesCheckbox.checked,
    includeVideo: includeVideoCheckbox.checked,
    autoScroll: autoScrollCheckbox.checked,
    includeReplies: includeRepliesCheckbox.checked,
    numberPosts: numberPostsCheckbox.checked,
    removeHashtags: removeHashtagsCheckbox.checked,
    maxScrollAttempts
  };

  chrome.storage.sync.set({ settings }, () => {
    showStatus('Settings saved.', 'success');
    applyTheme(settings.theme);
  });
}

function resetSettings() {
  chrome.storage.sync.set({ settings: { ...DEFAULT_SETTINGS } }, () => {
    loadSettings();
    showStatus('Settings reset to defaults.', 'success');
  });
}

function applyTheme(theme = null) {
  const selected = theme || themeSelect.value || 'system';

  if (selected === 'system') {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.body.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } else {
    document.body.setAttribute('data-theme', selected);
  }
}

function showStatus(message, type) {
  statusMessage.textContent = message;
  statusMessage.className = type || '';
  if (type === 'success') {
    setTimeout(() => {
      statusMessage.textContent = '';
      statusMessage.className = '';
    }, 2500);
  }
}

function clampNumber(value, min, max, fallback) {
  if (Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
