const LIVE_ONLY_KEY = 'showLiveOnly';
const GROUPING_KEY = 'groupByCategory';
const SORT_MODE_KEY = 'categorySortMode';
const liveOnlyCheckbox = document.querySelector('#enabled');
const groupingCheckbox = document.querySelector('#grouped');
const sortModeSelect = document.querySelector('#sort-mode');
const status = document.querySelector('#status');

chrome.storage.sync.get({
  [LIVE_ONLY_KEY]: true,
  [GROUPING_KEY]: true,
  [SORT_MODE_KEY]: 'custom',
}, (settings) => {
  liveOnlyCheckbox.checked = settings[LIVE_ONLY_KEY];
  groupingCheckbox.checked = settings[GROUPING_KEY];
  sortModeSelect.value = settings[SORT_MODE_KEY];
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
