/**
 * X Post Extractor - Content Script
 * This script runs directly on X.com pages and extracts post content.
 */

// Use a self-executing function to avoid polluting the global namespace
// and prevent duplicate variable declarations
(function() {
  // Check if the script is already loaded to prevent double initialization
  if (window._xPostExtractorLoaded) {
    console.log('X Post Extractor content script already loaded, preventing duplicate initialization');
    return;
  }

  // Mark script as loaded
  window._xPostExtractorLoaded = true;

  console.log('X Post Extractor content script loaded');

  // Notify background script that content script is loaded
  chrome.runtime.sendMessage({action: 'content_script_loaded'}, function(response) {
    // Don't need to do anything with the response, but handle possible errors
    if (chrome.runtime.lastError) {
      console.log('Error notifying background script:', chrome.runtime.lastError);
    } else {
      console.log('Background script acknowledged content script loading');
    }
  });

  // Listen for beforeunload event to notify background when the script unloads
  window.addEventListener('beforeunload', function() {
    try {
      chrome.runtime.sendMessage({action: 'content_script_unloaded'});
    } catch (e) {
      // Ignore errors during page unload
      console.log('Error during unload notification:', e);
    }
  });

  // Default settings (fallback if options aren't available)
  const DEFAULT_SETTINGS = {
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

  // Current settings will be loaded when needed
  let currentSettings = {...DEFAULT_SETTINGS};

  // Message listener for communication with popup and background
  chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    console.log('Content script received message:', request.action);
    
    // Ping handler to check if content script is loaded - respond immediately
    if (request.action === 'ping') {
      sendResponse({status: 'content_script_ready'});
      return false; // No async response needed
    }
    
    // Extract a single post
    if (request.action === 'extractPost') {
      // Set a safety timeout to ensure we always send a response
      const timeoutId = setTimeout(() => {
        console.log('Extraction timed out, sending error response');
        sendResponse({success: false, error: 'Extraction timed out after 30 seconds'});
      }, 30000); // 30 second timeout
      
      loadSettings()
        .then(() => extractPost())
        .then(content => {
          clearTimeout(timeoutId);
          sendResponse({success: true, content: content});
        })
        .catch(error => {
          clearTimeout(timeoutId);
          console.error('Error extracting post:', error);
          sendResponse({success: false, error: error.message || 'Failed to extract post'});
        });
      return true;
    }
    
    // Extract entire thread
    if (request.action === 'extractThread') {
      // Set a safety timeout to ensure we always send a response
      const timeoutId = setTimeout(() => {
        console.log('Thread extraction timed out, sending error response');
        sendResponse({success: false, error: 'Thread extraction timed out after 60 seconds'});
      }, 60000); // 60 second timeout for thread extraction
      
      loadSettings()
        .then(() => extractThread())
        .then(content => {
          clearTimeout(timeoutId);
          sendResponse({success: true, content: content});
        })
        .catch(error => {
          clearTimeout(timeoutId);
          console.error('Error extracting thread:', error);
          sendResponse({success: false, error: error.message || 'Failed to extract thread'});
        });
      return true;
    }
    
    // If we get here, it's an unhandled message type
    console.warn('Unhandled message type:', request.action);
    sendResponse({success: false, error: 'Unhandled message type'});
    return false;
  });

  /**
   * Extract a single post content
   */
  async function extractPost() {
    try {
      // Load settings before extraction
      await loadSettings();
      
      // Get post data
      const postData = getPostData();
      
      if (!postData.content) {
        throw new Error('No post content found');
      }
      
      // Process content (e.g., remove hashtags if needed)
      if (currentSettings.removeHashtags) {
        postData.content = removeHashtags(postData.content);
      }
      
      // Format the post content
      const formattedContent = formatSinglePost(postData);
      
      return formattedContent;
    } catch (error) {
      console.error('Error extracting post:', error);
      throw error;
    }
  }

  /**
   * Extract an entire thread
   */
  async function extractThread() {
    try {
      // Load settings before extraction
      await loadSettings();
      
      // Notify progress started
      chrome.runtime.sendMessage({
        action: 'extraction_progress',
        status: 'started',
        message: 'Starting thread extraction...'
      });
      
      // For robust extraction, first determine the thread author from the URL and initial content
      const threadAuthor = await determineThreadAuthor();
      console.log('Thread author determined:', threadAuthor);
      
      if (!threadAuthor) {
        throw new Error('Could not determine thread author');
      }
      
      // Perform the staged extraction process
      const posts = await extractThreadPosts(threadAuthor);
      
      if (!posts || posts.length === 0) {
        chrome.runtime.sendMessage({
          action: 'extraction_progress',
          status: 'error',
          message: 'No thread posts found.'
        });
        throw new Error('No thread posts found');
      }
      
      // Notify about processing
      chrome.runtime.sendMessage({
        action: 'extraction_progress',
        status: 'progress',
        message: `Processing ${posts.length} posts content...`
      });
      
      // Process content (e.g., remove hashtags if needed)
      if (currentSettings.removeHashtags) {
        posts.forEach(post => {
          post.content = removeHashtags(post.content);
        });
      }
      
      // Notify about formatting
      chrome.runtime.sendMessage({
        action: 'extraction_progress',
        status: 'progress',
        message: 'Formatting thread content...'
      });
      
      // Format the thread content
      const formattedContent = formatThread(posts);
      
      // Notify completion
      chrome.runtime.sendMessage({
        action: 'extraction_progress',
        status: 'complete',
        message: `Thread extraction complete. Processed ${posts.length} posts.`
      });
      
      return formattedContent;
    } catch (error) {
      console.error('Error extracting thread:', error);
      
      // Notify error
      chrome.runtime.sendMessage({
        action: 'extraction_progress',
        status: 'error',
        message: 'Error: ' + error.message
      });
      
      throw error;
    }
  }

  /**
   * Determine the thread author more reliably
   */
  async function determineThreadAuthor() {
    // Extract username from URL
    const pathParts = window.location.pathname.split('/');
    const urlUsername = pathParts.length > 1 ? pathParts[1]?.toLowerCase() : null;
    
    // If not on a profile or status page, use a different approach
    if (!urlUsername || urlUsername === 'search' || urlUsername === 'explore') {
      console.log('Not on a profile or status page, cannot determine thread author from URL');
      return null;
    }
    
    console.log('Thread author from URL:', urlUsername);
    
    // For status pages, validate that the URL username matches the actual author
    if (pathParts.length > 2 && pathParts[2] === 'status') {
      // Find the first post (original tweet)
      const mainArticle = document.querySelector('article[data-testid="tweet"]');
      if (mainArticle) {
        const usernameElement = mainArticle.querySelector('[data-testid="User-Name"] a[href^="/"]');
        if (usernameElement) {
          const authorHandle = usernameElement.getAttribute('href').replace('/', '').toLowerCase();
          console.log('Thread author from main post:', authorHandle);
          
          // Use the main post author if different from URL (this is more accurate)
          if (authorHandle && authorHandle !== urlUsername) {
            console.log('Using main post author instead of URL username');
            return authorHandle;
          }
        }
      }
    }
    
    return urlUsername;
  }

  /**
   * Scroll progressively with pauses to allow content to load
   */
  async function scrollProgressivelyWithPause() {
    return new Promise(resolve => {
      // Adaptive scroll step based on content density
      const contentDensity = document.querySelectorAll('article[data-testid="tweet"]').length / document.body.scrollHeight;
      const scrollStep = Math.max(600, Math.floor(window.innerHeight * (contentDensity > 0.001 ? 0.6 : 0.85)));
      const targetScrollY = window.scrollY + scrollStep;
      
      // Smooth scroll to target
      window.scrollTo({
        top: targetScrollY,
        behavior: 'smooth'
      });
      
      // Wait for content to load with adaptive delay based on network conditions
      setTimeout(() => {
        // Sometimes X/Twitter needs an extra little scroll to trigger loading
        window.scrollBy(0, 100);
        
        // Check for loading indicators that might suggest more content is being loaded
        const isStillLoading = !!document.querySelector('[role="progressbar"]');
        
        // If loading indicators are present, wait a bit longer
        setTimeout(resolve, isStillLoading ? 1500 : 800);
      }, 1500);
    });
  }

  /**
   * Collect all visible posts from a specific author with improved thread detection
   */
  function collectVisiblePosts(threadAuthor) {
    // Get all articles on the page
    const allArticles = document.querySelectorAll('article[data-testid="tweet"]');
    const authorPosts = [];
    
    // Store all post IDs to help identify thread structure
    const postIds = new Map();
    const threadLines = document.querySelectorAll('[data-testid="pillLabel"]');
    let inThread = threadLines.length > 0;
    
    console.log(`Found ${allArticles.length} total articles, thread indicators: ${threadLines.length}`);
    
    // Extract thread identifiers - some threads have visual indicators
    allArticles.forEach((article, index) => {
      try {
        // Check if article has thread indicators
        const hasThreadIndicator = !!article.querySelector('[aria-label="Thread"]') || 
                                  !!article.closest('[aria-label*="Thread"]');
        
        // Get post ID from URL if available
        let postIdFromUrl;
        const linkElement = article.querySelector('a[href*="/status/"]');
        if (linkElement) {
          const statusMatch = linkElement.getAttribute('href').match(/\/status\/(\d+)/);
          if (statusMatch && statusMatch[1]) {
            postIdFromUrl = statusMatch[1];
            postIds.set(article, postIdFromUrl);
          }
        }
        
        // Get author handle
        const usernameElement = article.querySelector('[data-testid="User-Name"] a[href^="/"]');
        if (!usernameElement) return;
        
        const authorHandle = usernameElement.getAttribute('href').replace('/', '').toLowerCase();
        
        // Check if this post is from the thread author
        const isThreadAuthor = (authorHandle === threadAuthor);
        
        // Skip if not from thread author (unless we want replies too)
        if (!isThreadAuthor && !currentSettings.includeReplies) return;
        
        // Look for thread connection indicators - Twitter uses connection lines
        const hasThreadConnector = !!article.closest('[role="region"]')?.querySelector('[data-testid="pillLabel"]');
        
        // Get post content
        const contentElement = article.querySelector('[data-testid="tweetText"]');
        if (!contentElement) return; // Skip if no content
        
        const content = contentElement.innerText;
        if (!content.trim()) return; // Skip empty posts
        
        // Get author name
        const authorNameElement = article.querySelector('[data-testid="User-Name"]');
        const authorName = authorNameElement ? authorNameElement.textContent.split('\n')[0].trim() : 'Unknown';
        
        // Get formatted username
        const username = '@' + authorHandle;
        
        // Get post date
        const timeElement = article.querySelector('time');
        const dateTime = timeElement ? timeElement.getAttribute('datetime') : '';
        const date = dateTime ? new Date(dateTime).toLocaleString() : '';
        
        // Get images
        const images = [];
        const imageContainers = article.querySelectorAll('[data-testid="tweetPhoto"]');
        imageContainers.forEach(container => {
          const img = container.querySelector('img[src^="https"]');
          if (img && img.src) {
            images.push(img.src);
          }
        });
        
        // Get video
        let video = null;
        const videoElement = article.querySelector('video');
        if (videoElement && videoElement.src) {
          video = videoElement.src;
        }
        
        // Create post object with thread information
        authorPosts.push({
          authorName,
          username,
          content,
          date,
          images,
          video,
          isFromOriginalPoster: isThreadAuthor,
          position: index, // Store position for later sorting
          inThread: inThread || hasThreadConnector || hasThreadIndicator,
          threadConnector: hasThreadConnector,
          element: article // Keep reference to element
        });
        
        console.log(`Found post from ${username}, isThreadAuthor: ${isThreadAuthor}, inThread: ${inThread || hasThreadConnector}`);
      } catch (e) {
        console.error('Error processing article:', e);
      }
    });
    
    // If we have thread indicators, prioritize posts that are part of the thread
    if (inThread && authorPosts.some(post => post.inThread)) {
      console.log('Thread indicators found - prioritizing connected posts');
      // Sort by thread connection and position
      authorPosts.sort((a, b) => {
        // First prioritize thread-connected posts
        if (a.inThread && !b.inThread) return -1;
        if (!a.inThread && b.inThread) return 1;
        // Then sort by position
        return a.position - b.position;
      });
    }
    
    return authorPosts;
  }

  /**
   * Extract thread posts with improved reliability
   */
  async function extractThreadPosts(threadAuthor) {
    // Initial post collection
    let allPosts = collectVisiblePosts(threadAuthor);
    console.log(`Initially found ${allPosts.length} posts from author`);
    
    // Update progress
    chrome.runtime.sendMessage({
      action: 'extraction_progress',
      status: 'progress',
      message: `Found ${allPosts.length} posts initially. ${currentSettings.autoScroll ? 'Starting progressive loading...' : ''}`
    });
    
    if (currentSettings.autoScroll) {
      // Use progressive loading with multiple check points
      let previousPostCount = 0;
      let stableCount = 0;
      let scrollAttempts = 0;
      const maxScrollAttempts = currentSettings.maxScrollAttempts || 8; // Use from settings or default to 8
      let reachedEndOfAuthorPosts = false;
      let noNewPostsCount = 0;
      
      // Log the maximum attempts we're going to use
      console.log(`Using maximum scroll attempts: ${maxScrollAttempts}`);
      
      while (scrollAttempts < maxScrollAttempts && stableCount < 3 && !reachedEndOfAuthorPosts) {
        scrollAttempts++;
        
        // Progressive scrolling - one segment at a time
        await scrollProgressivelyWithPause();
        
        // Collect posts after scrolling
        const currentPosts = collectVisiblePosts(threadAuthor);
        
        console.log(`After scroll ${scrollAttempts}: Found ${currentPosts.length} posts from author`);
        
        // Update progress
        chrome.runtime.sendMessage({
          action: 'extraction_progress',
          status: 'progress',
          message: `Found ${currentPosts.length} posts (scroll attempt ${scrollAttempts}/${maxScrollAttempts})...`
        });
        
        // Check if we've found more posts
        if (currentPosts.length > allPosts.length) {
          allPosts = currentPosts;
          stableCount = 0; // Reset stability counter when we find more posts
          noNewPostsCount = 0;
        } else if (currentPosts.length === previousPostCount) {
          stableCount++; // Increment stability counter when post count doesn't change
          noNewPostsCount++;
          
          // Check if we've potentially reached the end of the author's posts
          // by examining if the last visible posts are from other authors
          const allVisiblePosts = document.querySelectorAll('article[data-testid="tweet"]');
          let lastFewPostsNotFromAuthor = true;
          
          // Check the last few visible posts
          const postsToCheck = Math.min(5, allVisiblePosts.length);
          const startIndex = Math.max(0, allVisiblePosts.length - postsToCheck);
          
          for (let i = startIndex; i < allVisiblePosts.length; i++) {
            try {
              const article = allVisiblePosts[i];
              const usernameElement = article.querySelector('[data-testid="User-Name"] a[href^="/"]');
              if (usernameElement) {
                const handle = usernameElement.getAttribute('href').replace('/', '').toLowerCase();
                if (handle === threadAuthor) {
                  // Found at least one post from the author
                  lastFewPostsNotFromAuthor = false;
                  break;
                }
              }
            } catch (e) {
              console.error('Error checking author in last posts:', e);
            }
          }
          
          if (lastFewPostsNotFromAuthor && stableCount >= 2) {
            console.log('Detected end of author posts - last few visible posts are from other authors');
            reachedEndOfAuthorPosts = true;
          }
        } else {
          // Different number of posts but not more - could be due to DOM changes
          allPosts = currentPosts.length > allPosts.length ? currentPosts : allPosts;
          noNewPostsCount++;
        }
        
        previousPostCount = currentPosts.length;
        
        // Additional stopping condition - if we've had no new posts for 3 attempts
        if (noNewPostsCount >= 3) {
          console.log('No new posts found for 3 consecutive attempts');
          reachedEndOfAuthorPosts = true;
        }
        
        // If we've had stable results for a few scrolls or reached max attempts, stop
        if (stableCount >= 3 || scrollAttempts >= maxScrollAttempts || reachedEndOfAuthorPosts) {
          let stopReason = stableCount >= 3 ? 'Stable results' : 
                           reachedEndOfAuthorPosts ? 'End of author posts detected' : 
                           'Max attempts reached';
          console.log(`Stopping scroll: ${stopReason}`);
          break;
        }
      }
      
      // Ensure we're using the latest collection of posts
      const finalPosts = collectVisiblePosts(threadAuthor);
      
      // Use the larger set of posts (sometimes the last collection misses some)
      allPosts = finalPosts.length > allPosts.length ? finalPosts : allPosts;
      
      console.log(`Final collection: ${allPosts.length} posts from author`);
      
      // Try one last scroll to the top to ensure we haven't missed the first posts
      try {
        window.scrollTo({
          top: 0,
          behavior: 'auto'
        });
        
        // Wait for a moment to let content render
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // Collect one more time
        const topPosts = collectVisiblePosts(threadAuthor);
        
        // Merge any potentially missing posts
        if (topPosts.length > 0) {
          // Add any top posts we didn't already have
          const existingUrls = new Set(allPosts.map(p => p.element?.querySelector('a[href*="/status/"]')?.getAttribute('href')).filter(Boolean));
          
          topPosts.forEach(post => {
            const postUrl = post.element?.querySelector('a[href*="/status/"]')?.getAttribute('href');
            if (postUrl && !existingUrls.has(postUrl)) {
              allPosts.push(post);
            }
          });
        }
      } catch (e) {
        console.error('Error during final top scroll:', e);
      }
    }
    
    // Sort posts by position in the DOM to maintain chronological order
    allPosts.sort((a, b) => a.position - b.position);
    
    // Remove possible duplicates
    const uniquePosts = [];
    const seenContent = new Set();
    
    allPosts.forEach(post => {
      // Create a simple hash of the content to detect duplicates
      const contentHash = `${post.username}-${post.content.substr(0, 50)}`;
      if (!seenContent.has(contentHash)) {
        seenContent.add(contentHash);
        uniquePosts.push(post);
      } else {
        console.log('Skipping duplicate post');
      }
    });
    
    return uniquePosts;
  }

  /**
   * Remove hashtags from content
   */
  function removeHashtags(content) {
    if (!content) return content;
    
    // Remove hashtags (#something)
    return content.replace(/#\w+\b/g, '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Load user settings from storage
   */
  function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get('settings', (data) => {
        if (data.settings) {
          // Merge with defaults in case any new settings were added
          currentSettings = { ...DEFAULT_SETTINGS, ...data.settings };
        } else {
          currentSettings = { ...DEFAULT_SETTINGS };
        }
        console.log('Loaded settings:', currentSettings);
        resolve();
      });
    });
  }

  /**
   * Get data from the current post
   */
  function getPostData() {
    // Get the main article element containing the post
    const article = document.querySelector('article[data-testid="tweet"]');
    if (!article) {
      throw new Error('No post found on this page');
    }
    
    // Get post author information
    const authorElement = article.querySelector('[data-testid="User-Name"]');
    const authorName = authorElement ? authorElement.textContent.split('\n')[0].trim() : 'Unknown Author';
    const username = authorElement ? 
      (authorElement.querySelector('a[href^="/"]') ? 
      authorElement.querySelector('a[href^="/"]').getAttribute('href').replace('/', '@') : 
      'unknown') : 
      'unknown';
    
    // Get post content
    const contentElement = article.querySelector('[data-testid="tweetText"]');
    const content = contentElement ? contentElement.innerText : '';
    
    // Get post date
    const timeElement = article.querySelector('time');
    const dateTime = timeElement ? timeElement.getAttribute('datetime') : '';
    const date = dateTime ? new Date(dateTime).toLocaleString() : '';
    
    // Get images
    const images = [];
    const imageContainers = article.querySelectorAll('[data-testid="tweetPhoto"]');
    imageContainers.forEach(container => {
      const img = container.querySelector('img[src^="https"]');
      if (img && img.src) {
        images.push(img.src);
      }
    });
    
    // Get video
    let video = null;
    const videoElement = article.querySelector('video');
    if (videoElement && videoElement.src) {
      video = videoElement.src;
    }
    
    // Get tweet URL
    const currentUrl = window.location.href;
    
    return {
      authorName,
      username,
      content,
      date,
      images,
      video,
      url: currentUrl
    };
  }

  /**
   * Get all posts in a thread - this function is now deprecated in favor of the new extraction method above
   * but kept for backward compatibility
   */
  function getAllThreadPosts() {
    // We'll now use our new thread extraction method via collectVisiblePosts
    // First determine the thread author
    const urlUsername = window.location.pathname.split('/')[1]?.toLowerCase();
    
    // Keep the logging but use the new post collection method
    console.log('Original poster username from URL:', urlUsername);
    
    // Collect visible posts
    const posts = collectVisiblePosts(urlUsername);
    console.log(`Collected ${posts.length} posts using new method`);
    
    return posts;
  }

  /**
   * Format a single post into readable text
   */
  function formatSinglePost(postData) {
    let formatted = '';
    
    if (currentSettings.includeAuthor) {
      formatted += `Author: ${postData.authorName} (${postData.username})\n`;
    }
    
    if (currentSettings.includeDate) {
      formatted += `Date: ${postData.date}\n`;
    }
    
    if (currentSettings.includeUrl) {
      formatted += `URL: ${postData.url}\n`;
    }
    
    if (formatted) {
      formatted += '\n';
    }
    
    formatted += `${postData.content}\n\n`;
    
    if (currentSettings.includeImages && postData.images && postData.images.length > 0) {
      formatted += 'Images:\n';
      postData.images.forEach(img => {
        formatted += `${img}\n`;
      });
      formatted += '\n';
    }
    
    if (currentSettings.includeVideo && postData.video) {
      formatted += `Video: ${postData.video}\n\n`;
    }
    
    return formatted;
  }

  /**
   * Format a thread into readable text
   */
  function formatThread(posts) {
    if (!posts || posts.length === 0) {
      return 'No posts found in thread.';
    }
    
    let formatted = '';
    
    if (currentSettings.includeAuthor) {
      formatted += `Thread by ${posts[0].authorName} (${posts[0].username})\n`;
    }
    
    if (currentSettings.includeDate) {
      formatted += `Date: ${posts[0].date}\n`;
    }
    
    if (currentSettings.includeUrl) {
      formatted += `URL: ${window.location.href}\n`;
    }
    
    if (formatted) {
      formatted += '\n';
    }
    
    formatted += `--- Thread Content ---\n\n`;
    
    posts.forEach((post, index) => {
      // Add post number if the setting is enabled
      if (currentSettings.numberPosts) {
        formatted += `[Post ${index + 1}`;
        
        // If including replies, indicate which posts are from other users
        if (currentSettings.includeReplies && !post.isFromOriginalPoster) {
          formatted += ` - Reply from ${post.authorName} (${post.username})`;
        }
        
        formatted += `]\n`;
      } else {
        // If post numbering is disabled but we need to show reply info
        if (currentSettings.includeReplies && !post.isFromOriginalPoster) {
          formatted += `[Reply from ${post.authorName} (${post.username})]\n`;
        }
      }
      
      formatted += `${post.content}\n\n`;
      
      // Add images for this post
      if (currentSettings.includeImages && post.images && post.images.length > 0) {
        formatted += 'Images:\n';
        post.images.forEach(img => {
          formatted += `${img}\n`;
        });
        formatted += '\n';
      }
      
      // Add video for this post
      if (currentSettings.includeVideo && post.video) {
        formatted += `Video: ${post.video}\n\n`;
      }
    });
    
    return formatted;
  }
})(); 