document.addEventListener('DOMContentLoaded', () => {
  const notOnTwitterSection = document.getElementById('not-on-twitter');
  const onTwitterSection = document.getElementById('on-twitter');
  const extractedContentSection = document.getElementById('extracted-content');
  const contentDisplay = document.getElementById('content-display');
  const statusMessage = document.getElementById('status-message');

  const openTwitterBtn = document.getElementById('open-twitter');
  const extractPostBtn = document.getElementById('extract-post');
  const extractThreadBtn = document.getElementById('extract-thread');
  const copyTextBtn = document.getElementById('copy-text');
  const downloadTextBtn = document.getElementById('download-text');
  const downloadMarkdownBtn = document.getElementById('download-markdown');
  const downloadHtmlBtn = document.getElementById('download-html');
  const downloadPdfBtn = document.getElementById('download-pdf');
  const openOptionsBtn = document.getElementById('open-options');

  const progressContainer = document.getElementById('progress-container');
  const progressFill = document.getElementById('progress-fill');
  const progressText = document.getElementById('progress-text');

  const DEFAULT_SETTINGS = {
    theme: 'system',
    defaultFormat: 'txt'
  };

  let currentSettings = { ...DEFAULT_SETTINGS };

  loadSettings();
  setupExportButtons();
  checkCurrentTab();

  openTwitterBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://x.com' });
    window.close();
  });

  extractPostBtn.addEventListener('click', () => extractContent(false));
  extractThreadBtn.addEventListener('click', () => extractContent(true));

  copyTextBtn.addEventListener('click', async () => {
    const text = contentDisplay.value;
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      showStatus('Copied to clipboard.', 'success');
    } catch (err) {
      // Fallback for older clipboard behavior
      contentDisplay.select();
      document.execCommand('copy');
      showStatus('Copied to clipboard.', 'success');
    }
  });

  openOptionsBtn.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'extraction_progress') {
      handleExtractionProgress(request);
      sendResponse({ received: true });
      return false;
    }
    return false;
  });

  function checkCurrentTab() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const currentTab = tabs[0];
      const url = currentTab?.url || '';

      if (url.match(/https?:\/\/(www\.)?(twitter\.com|x\.com)\//)) {
        notOnTwitterSection.classList.add('hidden');
        onTwitterSection.classList.remove('hidden');

        const isPostPage = url.match(/https?:\/\/(www\.)?(twitter\.com|x\.com)\/[^/]+\/status\/\d+/);
        if (!isPostPage) {
          extractPostBtn.disabled = true;
          extractThreadBtn.disabled = true;
          showStatus('Open a specific post (a /status/ URL) to extract it.', 'error');
        }
      } else {
        notOnTwitterSection.classList.remove('hidden');
        onTwitterSection.classList.add('hidden');
      }
    });
  }

  function loadSettings() {
    chrome.storage.sync.get('settings', (data) => {
      if (data.settings) {
        currentSettings = { ...DEFAULT_SETTINGS, ...data.settings };
      }
      applyTheme(currentSettings.theme || 'system');
    });
  }

  function applyTheme(theme) {
    if (theme === 'system') {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.body.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      document.body.setAttribute('data-theme', theme);
    }
  }

  function setupExportButtons() {
    downloadTextBtn.addEventListener('click', () => downloadContent('txt'));
    downloadMarkdownBtn.addEventListener('click', () => downloadContent('md'));
    downloadHtmlBtn.addEventListener('click', () => downloadContent('html'));
    downloadPdfBtn.addEventListener('click', () => downloadContent('pdf'));
  }

  function extractContent(isThread) {
    showStatus(isThread ? 'Extracting thread...' : 'Extracting post...', '');
    hideProgress();
    setButtonsDisabled(true);

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id) {
        showStatus('No active tab found.', 'error');
        setButtonsDisabled(false);
        return;
      }

      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => true
      })
        .then(() => attemptExtraction(tab.id, isThread, 0))
        .catch((err) => {
          console.error('Script injection check failed:', err);
          showStatus('Could not run on this page. Try refreshing the tab.', 'error');
          setButtonsDisabled(false);
        });
    });
  }

  function attemptExtraction(tabId, isThread, retryCount) {
    const maxRetries = 3;

    chrome.tabs.sendMessage(tabId, { action: 'ping' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        if (retryCount < maxRetries) {
          chrome.scripting.executeScript({
            target: { tabId },
            files: ['content.js']
          })
            .then(() => {
              const delay = 800 + (retryCount * 400);
              setTimeout(() => attemptExtraction(tabId, isThread, retryCount + 1), delay);
            })
            .catch((err) => {
              console.error('Failed to inject content script:', err);
              showStatus('Could not load the extractor on this page. Refresh and try again.', 'error');
              setButtonsDisabled(false);
            });
        } else {
          showStatus('Could not connect to the page. Refresh the tab and try again.', 'error');
          setButtonsDisabled(false);
        }
        return;
      }

      chrome.tabs.sendMessage(
        tabId,
        { action: isThread ? 'extractThread' : 'extractPost' },
        (result) => {
          if (chrome.runtime.lastError) {
            console.error('Extraction message error:', chrome.runtime.lastError);
            showStatus('Failed to talk to the page: ' + chrome.runtime.lastError.message, 'error');
            hideProgress();
            setButtonsDisabled(false);
            return;
          }

          if (!result || !result.success) {
            const message = result?.error || 'Extraction failed.';
            showStatus(message, 'error');
            hideProgress();
            setButtonsDisabled(false);
            return;
          }

          contentDisplay.value = result.content || '';
          extractedContentSection.classList.remove('hidden');
          showStatus(isThread ? 'Thread extracted.' : 'Post extracted.', 'success');
          hideProgress();
          setButtonsDisabled(false);
          updateStats();
        }
      );
    });
  }

  function handleExtractionProgress(progressData) {
    const { status, message } = progressData;

    if (status === 'started') {
      showProgress();
      setProgress(5, message || 'Starting...');
      showStatus(message || 'Starting extraction...', '');
      return;
    }

    if (status === 'progress') {
      showProgress();
      const percentMatch = message && message.match(/(\d+)%/);
      if (percentMatch) {
        setProgress(parseInt(percentMatch[1], 10), message);
      } else {
        // Derive a rough progress value from known messages
        const attemptMatch = message && message.match(/attempt (\d+)\/(\d+)/);
        if (attemptMatch) {
          const attempt = parseInt(attemptMatch[1], 10);
          const max = parseInt(attemptMatch[2], 10) || 1;
          const pct = Math.min(90, Math.round((attempt / max) * 70) + 10);
          setProgress(pct, message);
        } else if (message && message.includes('Processing')) {
          setProgress(80, message);
        } else if (message && message.includes('Formatting')) {
          setProgress(90, message);
        } else {
          setProgress(35, message);
        }
      }
      showStatus(message || 'Working...', '');
      return;
    }

    if (status === 'complete') {
      setProgress(100, message || 'Done.');
      setTimeout(() => {
        hideProgress();
        showStatus(message || 'Done.', 'success');
      }, 600);
      return;
    }

    if (status === 'error') {
      hideProgress();
      showStatus(message || 'Extraction failed.', 'error');
      setButtonsDisabled(false);
    }
  }

  function showProgress() {
    progressContainer.classList.remove('hidden');
  }

  function hideProgress() {
    progressContainer.classList.add('hidden');
    setProgress(0, '');
  }

  function setProgress(percent, label) {
    const clamped = Math.max(0, Math.min(100, percent));
    progressFill.style.width = clamped + '%';
    progressText.textContent = label ? `${clamped}% - ${label}` : `${clamped}%`;
  }

  function setButtonsDisabled(disabled) {
    // Keep buttons disabled if we're not on a post page.
    if (disabled) {
      extractPostBtn.disabled = true;
      extractThreadBtn.disabled = true;
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs[0]?.url || '';
      const isPostPage = /https?:\/\/(www\.)?(twitter\.com|x\.com)\/[^/]+\/status\/\d+/.test(url);
      extractPostBtn.disabled = !isPostPage;
      extractThreadBtn.disabled = !isPostPage;
    });
  }

  function downloadContent(format) {
    const content = contentDisplay.value;
    if (!content) {
      showStatus('Nothing to download yet.', 'error');
      return;
    }

    if (format === 'pdf') {
      createPdfView(content);
      return;
    }

    let blob;
    let filename = 'x-post';
    let mimeType = 'text/plain';

    switch (format) {
      case 'txt':
        blob = new Blob([content], { type: 'text/plain' });
        filename += '.txt';
        mimeType = 'text/plain';
        break;
      case 'md':
        blob = new Blob([convertToMarkdown(content)], { type: 'text/markdown' });
        filename += '.md';
        mimeType = 'text/markdown';
        break;
      case 'html':
        blob = new Blob([convertToHtml(content)], { type: 'text/html' });
        filename += '.html';
        mimeType = 'text/html';
        break;
      default:
        blob = new Blob([content], { type: 'text/plain' });
        filename += '.txt';
    }

    // Name file with a timestamp to avoid collisions
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    filename = filename.replace(/(\.[^.]+)$/, `-${stamp}$1`);

    const url = URL.createObjectURL(blob);
    chrome.downloads.download({
      url,
      filename,
      mimeType,
      saveAs: true
    }, () => {
      // Ignore download errors here; the browser shows its own UI.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showStatus(`Downloaded ${filename}`, 'success');
    });
  }

  function convertToMarkdown(text) {
    // Light formatting: preserve line breaks and make image/video URLs stand out.
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const out = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        out.push('');
        continue;
      }

      if (/^(https?:\/\/\S+\.(?:jpg|jpeg|png|gif|webp))(?:\?\S*)?$/i.test(trimmed) ||
          /^https?:\/\/pbs\.twimg\.com\//i.test(trimmed)) {
        out.push(`![](${trimmed})`);
        continue;
      }

      if (/^https?:\/\/\S+$/i.test(trimmed)) {
        out.push(`<${trimmed}>`);
        continue;
      }

      // Keep headings/labels like "Author:" as bold-ish markdown
      if (/^(Author|Date|URL|Images|Video|Thread by):/i.test(trimmed)) {
        out.push(`**${escapeMarkdown(trimmed)}**`);
        continue;
      }

      out.push(escapeMarkdown(trimmed));
    }

    return out.join('\n');
  }

  function escapeMarkdown(text) {
    return text.replace(/([\\`*_{}\[\]()#+\-.!])/g, '\\$1');
  }

  function escapeHtml(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function convertToHtml(text) {
    const normalized = text.replace(/\r\n/g, '\n').trim();
    const blocks = normalized.split(/\n{3,}/);

    const renderedBlocks = blocks.map((block) => {
      const lines = block.split('\n');
      const parts = [];
      let paragraphLines = [];
      let inList = false;

      const flushParagraph = () => {
        if (paragraphLines.length > 0) {
          parts.push(`<p>${paragraphLines.join('<br>')}</p>`);
          paragraphLines = [];
        }
      };

      const closeList = () => {
        if (inList) {
          parts.push('</ul>');
          inList = false;
        }
      };

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();

        if (!trimmed) {
          flushParagraph();
          closeList();
          continue;
        }

        const imageMatch = trimmed.match(/^(https?:\/\/\S+\.(?:jpg|jpeg|png|gif|webp))(?:\?\S*)?$/i) ||
                           (trimmed.match(/^https?:\/\/pbs\.twimg\.com\/\S+$/i) ? [trimmed, trimmed] : null);
        if (imageMatch) {
          flushParagraph();
          closeList();
          const url = imageMatch[1];
          parts.push(`<figure class="media"><img src="${escapeHtml(url)}" alt="Image"></figure>`);
          continue;
        }

        const videoMatch = trimmed.match(/^Video:\s*(https?:\/\/\S+)$/i) ||
                           (trimmed.match(/^https?:\/\/video\.twimg\.com\/\S+$/i) ? [trimmed, trimmed] : null);
        if (videoMatch) {
          flushParagraph();
          closeList();
          const url = videoMatch[1];
          parts.push(`<p class="video-link">Video: <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a></p>`);
          continue;
        }

        if (/^https?:\/\/\S+$/i.test(trimmed)) {
          // If it's a bare URL (often an image/video link that didn't match above), keep it as a link.
          if (/^https?:\/\/(pbs|video)\.twimg\.com\//i.test(trimmed)) {
            flushParagraph();
            closeList();
            parts.push(`<p class="media-link"><a href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer">${escapeHtml(trimmed)}</a></p>`);
          } else {
            flushParagraph();
            closeList();
            parts.push(`<p><a href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer">${escapeHtml(trimmed)}</a></p>`);
          }
          continue;
        }

        // Treat "Images:" / "Video:" labels as small headings
        if (/^(Images:|Video:|Author:|Date:|URL:|Thread by)/i.test(trimmed) && paragraphLines.length === 0) {
          flushParagraph();
          closeList();
          parts.push(`<p class="meta"><strong>${escapeHtml(trimmed)}</strong></p>`);
          continue;
        }

        paragraphLines.push(escapeHtml(trimmed));
      }

      flushParagraph();
      closeList();
      return `<section class="post">${parts.join('\n')}</section>`;
    });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>X Post Export</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      color: #0f1419;
      max-width: 800px;
      margin: 0 auto;
      padding: 24px;
    }
    .post {
      padding: 16px 0;
      border-bottom: 1px solid #e6ecf0;
    }
    .post:last-child { border-bottom: none; }
    p { margin: 0 0 10px; }
    .meta { color: #536471; margin-bottom: 8px; }
    .media { margin: 12px 0; }
    .media img {
      max-width: 100%;
      height: auto;
      border-radius: 12px;
      border: 1px solid #e6ecf0;
      display: block;
    }
    a { color: #1d9bf0; }
    .footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e6ecf0;
      color: #536471;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <main>
    ${renderedBlocks.join('\n')}
  </main>
  <div class="footer">Exported with X Post Extractor</div>
</body>
</html>`;
  }

  function createPdfView(text) {
    const html = convertToHtml(text).replace('</style>', `
    .print-note {
      position: fixed;
      top: 16px;
      right: 16px;
      max-width: 280px;
      padding: 12px 14px;
      background: #f7f9f9;
      border: 1px solid #dce3e8;
      border-radius: 8px;
      font-size: 13px;
      color: #0f1419;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .print-note strong { display: block; margin-bottom: 4px; }
    @media print {
      .print-note { display: none !important; }
      body { padding: 0; }
    }
  </style>`).replace('<main>', `<div class="print-note"><strong>Save as PDF</strong>Use your browser's print dialog (Ctrl/Cmd + P) and choose "Save as PDF".</div>
  <main>`);

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    chrome.tabs.create({ url }, () => {
      showStatus('Opened print view in a new tab. Use Print > Save as PDF.', 'success');
      // Give the new tab time to load before revoking.
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  }

  function showStatus(message, type) {
    statusMessage.textContent = message;
    statusMessage.className = 'status-message' + (type ? ' ' + type : '');
  }

  function updateStats() {
    chrome.storage.local.get(['extractionCount', 'lastExtraction'], (data) => {
      const next = {
        extractionCount: (data.extractionCount || 0) + 1,
        lastExtraction: new Date().toISOString()
      };
      chrome.storage.local.set(next);
    });
  }
});
