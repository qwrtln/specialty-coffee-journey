// The template renders the localized text into data-loading-text (layouts/_partials/extend_footer.html).
const loadingText = document.currentScript.dataset.loadingText;

document.addEventListener('DOMContentLoaded', () => {
  const postEntry = document.querySelector('.post-entry');
  if (!postEntry) return;
  const postContainer = postEntry.parentElement;
  if (!postContainer) return;

  let currentPage = 1;
  let loading = false;
  let hasMore = true;
  let retryCount = 0;
  let nextFadeStart = 0;
  const MAX_RETRIES = 3;

  const loadingIndicator = document.createElement('div');
  loadingIndicator.className = 'loading-indicator';
  loadingIndicator.textContent = loadingText;
  loadingIndicator.style.display = 'none';
  postContainer.parentNode.insertBefore(loadingIndicator, postContainer.nextSibling);

  function getCurrentPath() {
    const path = window.location.pathname;
    return path.endsWith('/') ? path : `${path}/`;
  }

  async function loadPosts() {
    if (loading || !hasMore) return;

    loading = true;
    loadingIndicator.style.display = 'block';

    const currentPath = getCurrentPath();
    const nextPage = currentPage + 1;
    const nextPageUrl = `${currentPath}page/${nextPage}/`;

    try {
      const response = await fetch(nextPageUrl, {
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      if (!response.ok) {
        if (response.status === 404) {
          hasMore = false;
          return;
        }
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const text = await response.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'text/html');
      const newPosts = Array.from(doc.querySelectorAll('.post-entry'));

      if (newPosts.length === 0) {
        hasMore = false;
        return;
      }

      const now = performance.now();
      let start = Math.max(now, nextFadeStart);
      newPosts.forEach((post) => {
        const clone = document.importNode(post, true);
        clone.style.animationDelay = `${Math.round(start - now)}ms`;
        start += 100;
        postContainer.appendChild(clone);
      });
      nextFadeStart = start;

      currentPage = nextPage;
      retryCount = 0;

    } catch (error) {
      if (++retryCount < MAX_RETRIES) {
        setTimeout(loadPosts, 2000);
      } else {
        hasMore = false;
      }
    } finally {
      loading = false;
      loadingIndicator.style.display = 'none';
    }
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) loadPosts();
    });
  }, {
    root: null,
    rootMargin: '0px',
    threshold: 0.1
  });

  function observeLastPost() {
    const posts = document.querySelectorAll('.post-entry');
    if (posts.length > 0) {
      observer.observe(posts[posts.length - 1]);
    }
  }

  observeLastPost();

  const mutationObserver = new MutationObserver(observeLastPost);
  mutationObserver.observe(postContainer, { childList: true });
});
