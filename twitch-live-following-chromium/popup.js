const LIVE_ONLY_KEY = 'showLiveOnly';
const GROUPING_KEY = 'groupByCategory';
const SORT_MODE_KEY = 'categorySortMode';
const LIVE_ALERTS_KEY = 'liveAlertsEnabled';
const VIEWER_TRENDS_KEY = 'showViewerTrends';
const REFRESH_TIME_KEY = 'showSidebarRefreshTime';
const liveOnlyCheckbox = document.querySelector('#enabled');
const groupingCheckbox = document.querySelector('#grouped');
const liveAlertsCheckbox = document.querySelector('#live-alerts');
const viewerTrendsCheckbox = document.querySelector('#viewer-trends');
const refreshTimeCheckbox = document.querySelector('#refresh-time');
const sortModeSelect = document.querySelector('#sort-mode');
const status = document.querySelector('#status');

chrome.storage.sync.get({
  [LIVE_ONLY_KEY]: true,
  [GROUPING_KEY]: true,
  [SORT_MODE_KEY]: 'custom',
  [LIVE_ALERTS_KEY]: false,
  [VIEWER_TRENDS_KEY]: true,
  [REFRESH_TIME_KEY]: true,
}, (settings) => {
  liveOnlyCheckbox.checked = settings[LIVE_ONLY_KEY];
  groupingCheckbox.checked = settings[GROUPING_KEY];
  sortModeSelect.value = settings[SORT_MODE_KEY];
  liveAlertsCheckbox.checked = settings[LIVE_ALERTS_KEY];
  viewerTrendsCheckbox.checked = settings[VIEWER_TRENDS_KEY];
  refreshTimeCheckbox.checked = settings[REFRESH_TIME_KEY];
});

sortModeSelect.addEventListener('change', () => {
  chrome.storage.sync.set({ [SORT_MODE_KEY]: sortModeSelect.value }, () => {
    status.textContent = sortModeSelect.value === 'alphabetical'
      ? 'Categories are sorted alphabetically.'
      : 'Drag categories in the Twitch sidebar to arrange them.';
  });
});

liveOnlyCheckbox.addEventListener('change', () => {
  chrome.storage.sync.set({ [LIVE_ONLY_KEY]: liveOnlyCheckbox.checked }, () => {
    status.textContent = liveOnlyCheckbox.checked
      ? 'Offline channels are hidden on Twitch.'
      : 'All followed channels are shown.';
  });
});

groupingCheckbox.addEventListener('change', () => {
  chrome.storage.sync.set({ [GROUPING_KEY]: groupingCheckbox.checked }, () => {
    status.textContent = groupingCheckbox.checked
      ? 'Channels are grouped by category.'
      : 'Twitch’s original sidebar order is restored.';
  });
});

liveAlertsCheckbox.addEventListener('change', () => {
  chrome.storage.sync.set({ [LIVE_ALERTS_KEY]: liveAlertsCheckbox.checked }, () => {
    status.textContent = liveAlertsCheckbox.checked
      ? 'Live alerts enabled. Open Twitch to sync your followed channels.'
      : 'Live alerts disabled.';
  });
});

viewerTrendsCheckbox.addEventListener('change', () => {
  chrome.storage.sync.set({ [VIEWER_TRENDS_KEY]: viewerTrendsCheckbox.checked }, () => {
    status.textContent = viewerTrendsCheckbox.checked
      ? 'Viewer trend arrows are enabled.'
      : 'Viewer trend arrows are hidden.';
  });
});

refreshTimeCheckbox.addEventListener('change', () => {
  chrome.storage.sync.set({ [REFRESH_TIME_KEY]: refreshTimeCheckbox.checked }, () => {
    status.textContent = refreshTimeCheckbox.checked
      ? 'Last refresh time is shown above the category groups.'
      : 'Last refresh time is hidden.';
  });
});
