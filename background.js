/**
 * Background service worker for X Post Extractor.
 * Handles content script injection and basic tab state.
 */

const contentScriptTabs = new Set();
const pendingInjections = new Set();

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get('settings', (data) => {
    if (!data.settings) {
      chrome.storage.sync.set({
        settings: {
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
        }
      });
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;

  if (isXUrl(tab.url)) {
    chrome.action.enable(tabId).catch(() => {});
    injectContentScript(tabId);
  } else {
    chrome.action.disable(tabId).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  chrome.tabs.get(activeInfo.tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) return;

    if (tab.url && isXUrl(tab.url)) {
      chrome.action.enable(activeInfo.tabId).catch(() => {});
      injectContentScript(activeInfo.tabId);
    } else {
      chrome.action.disable(activeInfo.tabId).catch(() => {});
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  contentScriptTabs.delete(tabId);
  pendingInjections.delete(tabId);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'content_script_loaded') {
    if (sender.tab?.id) {
      contentScriptTabs.add(sender.tab.id);
      pendingInjections.delete(sender.tab.id);
    }
    sendResponse({ status: 'acknowledged' });
    return false;
  }

  if (request.action === 'content_script_unloaded') {
    if (sender.tab?.id) {
      contentScriptTabs.delete(sender.tab.id);
    }
    sendResponse({ status: 'acknowledged' });
    return false;
  }

  if (request.action === 'checkTabIsTwitter') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      const isTwitter = !!(tab?.url && isXUrl(tab.url));
      if (isTwitter && tab.id) {
        injectContentScript(tab.id);
      }
      sendResponse({ isTwitter });
    });
    return true;
  }

  // Forward progress updates from content script to the popup.
  if (request.action === 'extraction_progress') {
    chrome.runtime.sendMessage(request).catch(() => {
      // Popup may be closed; ignore.
    });
    sendResponse({ status: 'forwarded' });
    return false;
  }

  return false;
});

function isXUrl(url) {
  return url.includes('twitter.com') || url.includes('x.com');
}

function injectContentScript(tabId) {
  if (contentScriptTabs.has(tabId) || pendingInjections.has(tabId)) {
    return;
  }

  pendingInjections.add(tabId);

  chrome.tabs.sendMessage(tabId, { action: 'ping' }, (response) => {
    if (chrome.runtime.lastError) {
      doInject(tabId);
      return;
    }

    if (response && response.status === 'content_script_ready') {
      contentScriptTabs.add(tabId);
      pendingInjections.delete(tabId);
    } else {
      doInject(tabId);
    }
  });
}

function doInject(tabId) {
  chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  }).then(() => {
    contentScriptTabs.add(tabId);
    pendingInjections.delete(tabId);
  }).catch((err) => {
    // Common on restricted pages (chrome:// etc.) or when tab is gone.
    console.warn(`Could not inject content script into tab ${tabId}:`, err?.message || err);
    pendingInjections.delete(tabId);
  });
}
