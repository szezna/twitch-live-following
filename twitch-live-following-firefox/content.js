(() => {
  const SIDEBAR_SELECTOR = '#side-nav, [aria-label="Left Navigation"], .side-bar-contents nav';
  const CARD_SELECTOR = '.side-nav-card, [data-a-target="side-nav-card"], .side-nav-card__link';
  const OFFLINE_SELECTOR = [
    '.side-nav-card__avatar--offline',
    '.side-nav-card__link--offline',
    '[data-a-target="side-nav-offline-text"]',
  ].join(',');
  const LIVE_SELECTOR = [
    '.side-nav-card__live-status',
    '[data-a-target="side-nav-live-status"]',
    '.tw-channel-status-text-indicator',
  ].join(',');
  const HIDDEN_CLASS = 'tlf-hidden-offline';
  const SOURCE_HIDDEN_CLASS = 'tlf-group-source-hidden';
  const ROOT_ID = 'tlf-category-groups';
  const LIVE_ONLY_KEY = 'showLiveOnly';
  const GROUPING_KEY = 'groupByCategory';
  const VIEWER_TRENDS_KEY = 'showViewerTrends';
  const SORT_MODE_KEY = 'categorySortMode';
  const CATEGORY_ORDER_KEY = 'categoryOrder';
  const REFRESH_TIME_KEY = 'showSidebarRefreshTime';
  const LIVE_ALERTS_FOLLOWED_LOGINS_TYPE = 'syncLiveAlertFollowedLogins';
  const TOTALS_REFRESH_MS = 2 * 60 * 1000;
  const STREAM_COUNTS_REFRESH_MS = 60 * 1000;
  const STREAM_TITLE_TOOLTIP_ID = 'tlf-stream-title-tooltip';

  let showLiveOnly = true;
  let groupByCategory = true;
  let showViewerTrends = true;
  let showSidebarRefreshTime = true;
  let categorySortMode = 'custom';
  let categoryOrder = [];
  let scheduled = false;
  let lastSignature = '';
  let draggedCategory = null;
  let suppressToggleUntil = 0;
  let viewerCountByLogin = new Map();
  let viewerTrendByLogin = new Map();
  let lastRequestedLoginsSignature = '';
  let lastSyncedFollowedLoginsSignature = null;
  let emptyFollowedLoginsSyncTimer = 0;
  let viewerCountsRequestPending = false;
  let sidebarLastRefreshedAt = null;
  const collapsedCategories = new Set();
  const categorySlugByName = new Map();
  let streamTitleByLogin = new Map();
  let activeStreamTitleTarget = null;
  let titleTooltipGlobalHandlersReady = false;

  function getSidebar() {
    return document.querySelector(SIDEBAR_SELECTOR);
  }

  function getFollowedSection(sidebar) {
    const sections = Array.from(sidebar.querySelectorAll('.side-nav-section'));
    return sections.find((section) => {
      const label = section.getAttribute('aria-label') || '';
      const heading = section.querySelector(
        '[data-a-target="side-nav-section-header"], .side-nav-section__title, h2, h3'
      )?.textContent || '';
      const description = `${label} ${heading}`.replace(/\s+/g, ' ').trim();
      return /followed channels|channels you follow/i.test(description) &&
        !/recommended|suggested|viewers also watch/i.test(description);
    });
  }

  function getCards(section) {
    const matches = Array.from(section.querySelectorAll(CARD_SELECTOR)).filter(
      (el) => !el.closest(`#${ROOT_ID}`)
    );
    // Prefer Twitch's full card wrapper. Fallback selectors support markup
    // variations, while filtering nested matches to avoid duplicate rows.
    const preferred = matches.filter((el) => el.classList.contains('side-nav-card'));
    const candidates = preferred.length ? preferred : matches;
    return candidates.filter((card) => !candidates.some((other) => other !== card && other.contains(card)));
  }

  function isOffline(card) {
    return card.matches(OFFLINE_SELECTOR) || Boolean(card.querySelector(OFFLINE_SELECTOR));
  }

  function hasLiveStatus(card) {
    return card.matches(LIVE_SELECTOR) || Boolean(card.querySelector(LIVE_SELECTOR));
  }

  function isLive(card) {
    return !isOffline(card) && hasLiveStatus(card);
  }

  function getCategory(card) {
    const metadata = card.querySelector(
      '[data-a-target="side-nav-card-metadata"] .side-nav-card__metadata, .side-nav-card__metadata'
    );
    const category = metadata?.textContent?.replace(/\s+/g, ' ').trim();
    return category || 'Other / No category';
  }

  function channelLink(card) {
    return card.matches('a[href]') ? card : card.querySelector('a[href]');
  }

  function channelHref(card) {
    return channelLink(card)?.getAttribute('href') || '';
  }

  function channelLogin(card) {
    const match = channelHref(card).match(/^\/([a-z0-9_]{1,25})\/?(?:[?#].*)?$/i);
    return match ? match[1].toLowerCase() : null;
  }

  function syncFollowedLogins(cards) {
    const logins = [...new Set(cards.map(channelLogin).filter(Boolean))].sort();
    const signature = logins.join(',');
    const send = () => {
      lastSyncedFollowedLoginsSignature = signature;
      chrome.runtime.sendMessage({ type: LIVE_ALERTS_FOLLOWED_LOGINS_TYPE, logins }, () => {
        void chrome.runtime.lastError;
      });
    };

    if (!logins.length) {
      if (signature === lastSyncedFollowedLoginsSignature || emptyFollowedLoginsSyncTimer) return;
      emptyFollowedLoginsSyncTimer = window.setTimeout(() => {
        emptyFollowedLoginsSyncTimer = 0;
        send();
      }, 2500);
      return;
    }

    if (emptyFollowedLoginsSyncTimer) {
      window.clearTimeout(emptyFollowedLoginsSyncTimer);
      emptyFollowedLoginsSyncTimer = 0;
    }
    if (signature === lastSyncedFollowedLoginsSignature) return;
    send();
  }

  function parseViewerCount(text) {
    const match = text.replace(/\u00a0/g, ' ').match(
      /(\d[\d.,]*)(?:\s*([kmb]))?\s*(?:viewers?|watching)\b/i
    ) || text.trim().match(/^(\d[\d.,]*)\s*([kmb])?$/i);
    if (!match) return null;

    let number = match[1];
    const suffix = match[2]?.toLowerCase();
    if (suffix && number.includes(',') && number.includes('.')) {
      const decimalSeparator = number.lastIndexOf(',') > number.lastIndexOf('.') ? ',' : '.';
      const groupSeparator = decimalSeparator === ',' ? '.' : ',';
      number = number.split(groupSeparator).join('').replace(decimalSeparator, '.');
    } else if (suffix && number.includes(',')) {
      number = number.replace(',', '.');
    } else if (!suffix) {
      number = number.replace(/[.,]/g, '');
    }

    const value = Number.parseFloat(number);
    if (!Number.isFinite(value)) return null;
    const multiplier = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : suffix === 'b' ? 1_000_000_000 : 1;
    return Math.round(value * multiplier);
  }

  function getViewerCount(card) {
    const login = channelLogin(card);
    if (login && viewerCountByLogin.has(login)) return viewerCountByLogin.get(login);

    const statusElements = [
      card.matches(LIVE_SELECTOR) ? card : null,
      ...card.querySelectorAll(LIVE_SELECTOR),
      ...card.querySelectorAll(
        '[data-a-target="side-nav-live-status"] span, .side-nav-card__live-status span, [data-a-target="side-nav-live-status"] [aria-label], [data-a-target="side-nav-live-status"] [title]'
      ),
      ...card.querySelectorAll('[aria-label*="viewer" i], [title*="viewer" i], [data-a-target*="viewer" i]'),
    ].filter(Boolean);

    for (const element of statusElements) {
      const text = [
        element.textContent,
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
      ].filter(Boolean).join(' ');
      const count = parseViewerCount(text);
      if (count !== null) return count;
    }
    return null;
  }

  function getViewerTrend(card) {
    if (!showViewerTrends) return null;
    const login = channelLogin(card);
    return login ? viewerTrendByLogin.get(login) || null : null;
  }

  function getStreamTitle(card) {
    const login = channelLogin(card);
    return login ? streamTitleByLogin.get(login) || '' : '';
  }

  function formatRefreshAge(timestamp) {
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (elapsedSeconds < 10) return 'Last refreshed just now';
    if (elapsedSeconds < 60) return `Last refreshed ${elapsedSeconds}s ago`;
    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) return `Last refreshed ${elapsedMinutes} min ago`;
    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) return `Last refreshed ${elapsedHours} hr ago`;
    const elapsedDays = Math.floor(elapsedHours / 24);
    return `Last refreshed ${elapsedDays} day${elapsedDays === 1 ? '' : 's'} ago`;
  }

  function updateRefreshTimeLabel(root) {
    let label = root.querySelector(':scope > .tlf-refresh-time');
    if (!showSidebarRefreshTime) {
      label?.remove();
      return;
    }
    if (!label) {
      label = document.createElement('div');
      label.className = 'tlf-refresh-time';
      root.prepend(label);
    }
    if (sidebarLastRefreshedAt === null) {
      label.textContent = 'Waiting for first refresh';
      label.removeAttribute('title');
      return;
    }
    label.textContent = formatRefreshAge(sidebarLastRefreshedAt);
    label.title = `Last refreshed ${new Date(sidebarLastRefreshedAt).toLocaleString()}`;
  }

  function markSidebarRefreshed() {
    sidebarLastRefreshedAt = Date.now();
    const root = document.getElementById(ROOT_ID);
    if (root) updateRefreshTimeLabel(root);
  }

  function hideStreamTitleTooltip() {
    const tooltip = document.getElementById(STREAM_TITLE_TOOLTIP_ID);
    if (tooltip) tooltip.hidden = true;
    activeStreamTitleTarget?.removeAttribute('aria-describedby');
    activeStreamTitleTarget = null;
  }

  function showStreamTitleTooltip(target, title) {
    if (!title) {
      hideStreamTitleTooltip();
      return;
    }

    let tooltip = document.getElementById(STREAM_TITLE_TOOLTIP_ID);
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = STREAM_TITLE_TOOLTIP_ID;
      tooltip.className = 'tlf-stream-title-tooltip';
      tooltip.setAttribute('role', 'tooltip');
      tooltip.hidden = true;
      document.body.appendChild(tooltip);
    }

    activeStreamTitleTarget?.removeAttribute('aria-describedby');
    activeStreamTitleTarget = target;
    target.setAttribute('aria-describedby', STREAM_TITLE_TOOLTIP_ID);
    tooltip.textContent = title;
    tooltip.hidden = false;

    const bounds = target.getBoundingClientRect();
    const tipBounds = tooltip.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.right + 8, window.innerWidth - tipBounds.width - 8));
    const top = Math.max(8, Math.min(bounds.top, window.innerHeight - tipBounds.height - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function enableStreamTitleTooltips(root) {
    if (root.dataset.titleTooltipHandlersReady) return;
    root.dataset.titleTooltipHandlersReady = 'true';

    root.addEventListener('pointerover', (event) => {
      const card = event.target.closest('.tlf-grouped-card');
      if (!card || !root.contains(card)) return;
      if (event.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return;
      showStreamTitleTooltip(card, getStreamTitle(card));
    });

    root.addEventListener('pointerout', (event) => {
      const card = event.target.closest('.tlf-grouped-card');
      if (activeStreamTitleTarget && card === activeStreamTitleTarget && !card.contains(event.relatedTarget)) {
        hideStreamTitleTooltip();
      }
    });
    root.addEventListener('pointerleave', hideStreamTitleTooltip);
    if (!titleTooltipGlobalHandlersReady) {
      window.addEventListener('scroll', hideStreamTitleTooltip, true);
      window.addEventListener('resize', hideStreamTitleTooltip);
      titleTooltipGlobalHandlersReady = true;
    }
  }

  function refreshStreamViewerCounts(cards, force = false) {
    if (viewerCountsRequestPending) return;
    const logins = [...new Set(cards
      .filter(isLive)
      .map(channelLogin)
      .filter(Boolean))].sort();
    const signature = logins.join(',');
    if (!force && signature === lastRequestedLoginsSignature) return;
    lastRequestedLoginsSignature = signature;
    if (!logins.length) {
      viewerCountByLogin = new Map();
      return;
    }

    viewerCountsRequestPending = true;
    chrome.runtime.sendMessage({ type: 'getStreamViewerCounts', logins }, (response) => {
      viewerCountsRequestPending = false;
      if (chrome.runtime.lastError || !response?.viewerCounts) return;
      const nextViewerCountByLogin = new Map(Object.entries(response.viewerCounts).map(([login, count]) => [
        login,
        Number.isFinite(count) ? count : null,
      ]));
      const nextViewerTrendByLogin = new Map();
      nextViewerCountByLogin.forEach((count, login) => {
        const previous = viewerCountByLogin.get(login);
        if (!Number.isFinite(previous) || !Number.isFinite(count)) return;
        const delta = count - previous;
        nextViewerTrendByLogin.set(login, {
          delta,
          direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'steady',
        });
      });
      viewerCountByLogin = nextViewerCountByLogin;
      viewerTrendByLogin = nextViewerTrendByLogin;
      streamTitleByLogin = new Map(Object.entries(response.streamTitles || {}));
      markSidebarRefreshed();
      scheduleUpdate();
    });
  }

  function orderedCategories(groups) {
    const names = Array.from(groups.keys());
    if (categorySortMode === 'alphabetical') {
      return names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    }

    const rank = new Map(categoryOrder.map((category, index) => [category, index]));
    return names.sort((a, b) => {
      const aRank = rank.has(a) ? rank.get(a) : Number.MAX_SAFE_INTEGER;
      const bRank = rank.has(b) ? rank.get(b) : Number.MAX_SAFE_INTEGER;
      return aRank - bRank || a.localeCompare(b, undefined, { sensitivity: 'base' });
    });
  }

  function categorySlug(category) {
    return categorySlugByName.get(category) || category
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function saveCategoryOrder(root) {
    categoryOrder = Array.from(root.querySelectorAll(':scope > .tlf-category-group'))
      .map((group) => group.dataset.category);
    chrome.storage.sync.set({ [CATEGORY_ORDER_KEY]: categoryOrder });
  }

  function moveCategoryWithKeyboard(category, direction) {
    const root = document.getElementById(ROOT_ID);
    if (!root || categorySortMode === 'alphabetical') return;
    const groups = Array.from(root.querySelectorAll(':scope > .tlf-category-group'));
    const index = groups.findIndex((group) => group.dataset.category === category);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= groups.length) return;
    if (direction < 0) root.insertBefore(groups[index], groups[nextIndex]);
    else root.insertBefore(groups[nextIndex], groups[index]);
    saveCategoryOrder(root);
  }

  function enableCategoryDragging(root) {
    if (root.dataset.dragHandlersReady) return;
    root.dataset.dragHandlersReady = 'true';

    root.addEventListener('dragover', (event) => {
      if (!draggedCategory || categorySortMode === 'alphabetical') return;
      const target = event.target.closest('.tlf-category-group');
      if (!target || !root.contains(target) || target.dataset.category === draggedCategory) return;
      event.preventDefault();
      const bounds = target.getBoundingClientRect();
      const insertBefore = event.clientY < bounds.top + bounds.height / 2;
      root.querySelectorAll('.tlf-drop-before, .tlf-drop-after').forEach((group) => {
        group.classList.remove('tlf-drop-before', 'tlf-drop-after');
      });
      target.classList.add(insertBefore ? 'tlf-drop-before' : 'tlf-drop-after');
    });

    root.addEventListener('drop', (event) => {
      if (!draggedCategory || categorySortMode === 'alphabetical') return;
      const target = event.target.closest('.tlf-category-group');
      if (!target || !root.contains(target) || target.dataset.category === draggedCategory) return;
      event.preventDefault();
      const bounds = target.getBoundingClientRect();
      const insertBefore = event.clientY < bounds.top + bounds.height / 2;
      const source = Array.from(root.children).find((group) => group.dataset.category === draggedCategory);
      if (!source) return;
      if (insertBefore) root.insertBefore(source, target);
      else root.insertBefore(source, target.nextElementSibling);
      root.querySelectorAll('.tlf-drop-before, .tlf-drop-after').forEach((group) => {
        group.classList.remove('tlf-drop-before', 'tlf-drop-after');
      });
      saveCategoryOrder(root);
    });
  }

  function createGroups(section, cards) {
    let root = section.querySelector(`#${ROOT_ID}`);
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      root.setAttribute('aria-label', 'Followed channels grouped by category');
    }
    if (root.parentElement !== section) section.appendChild(root);
    root.classList.toggle('tlf-sort-alphabetical', categorySortMode === 'alphabetical');
    enableCategoryDragging(root);
    enableStreamTitleTooltips(root);
    updateRefreshTimeLabel(root);

    const visibleCards = cards.filter((card) => !showLiveOnly || isLive(card));
    const groups = new Map();
    visibleCards.forEach((card) => {
      const category = getCategory(card);
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(card);
    });

    groups.forEach((items) => {
      items.sort((a, b) => {
        const aViewers = getViewerCount(a);
        const bViewers = getViewerCount(b);
        if (aViewers === null) return bViewers === null ? 0 : 1;
        if (bViewers === null) return -1;
        return bViewers - aViewers;
      });
    });

    const categories = orderedCategories(groups);
    const signature = JSON.stringify([
      categorySortMode,
      categories.map((category) => [
        category,
        groups.get(category).map((card) => [
          channelHref(card),
          card.textContent.trim(),
          getViewerCount(card),
          getViewerTrend(card),
          getStreamTitle(card),
        ]),
      ]),
    ]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    sidebarLastRefreshedAt = Date.now();

    root.replaceChildren();
    updateRefreshTimeLabel(root);
    let groupIndex = 0;
    categories.forEach((category) => {
        const items = groups.get(category);
        const section = document.createElement('section');
        section.className = 'tlf-category-group';
        section.dataset.category = category;
        const header = document.createElement('div');
        header.className = 'tlf-category-header';
        const heading = document.createElement('div');
        heading.className = 'tlf-category-heading';
        heading.dataset.category = category;
        heading.draggable = categorySortMode !== 'alphabetical';
        heading.title = categorySortMode === 'alphabetical'
          ? 'Choose Custom order to drag categories'
          : 'Drag this category to reorder it';

        const titleRow = document.createElement('span');
        titleRow.className = 'tlf-category-title-row';
        const name = document.createElement('span');
        name.className = 'tlf-category-name';
        if (category !== 'Other / No category') {
          const categoryLink = document.createElement('a');
          categoryLink.className = 'tlf-category-link';
          categoryLink.href = `https://www.twitch.tv/directory/category/${encodeURIComponent(categorySlug(category))}`;
          categoryLink.textContent = category;
          categoryLink.title = `Browse ${category} on Twitch`;
          name.appendChild(categoryLink);
        } else {
          name.textContent = category;
        }
        const indicator = document.createElement('span');
        indicator.className = 'tlf-category-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'tlf-category-toggle';
        toggle.setAttribute('aria-label', `Toggle ${category}`);
        toggle.appendChild(indicator);
        titleRow.append(name, toggle);

        const total = document.createElement('span');
        total.className = 'tlf-category-total';
        const liveDot = document.createElement('span');
        liveDot.className = 'tlf-category-live-dot';
        liveDot.setAttribute('aria-hidden', 'true');
        const totalLabel = document.createElement('span');
        totalLabel.className = 'tlf-category-total-label';
        const canLoadTotal = category !== 'Other / No category';
        totalLabel.textContent = canLoadTotal ? 'Loading total…' : '—';
        total.setAttribute(
          'aria-label',
          canLoadTotal ? 'Loading Twitch-wide category viewer total' : 'No category viewer total available'
        );
        total.append(liveDot, totalLabel);
        heading.append(titleRow, total);

        const streams = document.createElement('div');
        streams.className = 'tlf-category-streams';
        streams.id = `tlf-category-streams-${groupIndex++}`;
        toggle.setAttribute('aria-controls', streams.id);
        const streamsInner = document.createElement('div');
        streamsInner.className = 'tlf-category-streams-inner';

        const isCollapsed = collapsedCategories.has(category);
        toggle.setAttribute('aria-expanded', String(!isCollapsed));
        toggle.setAttribute('aria-label', `${isCollapsed ? 'Expand' : 'Collapse'} ${category}`);
        section.classList.toggle('tlf-collapsed', isCollapsed);
        toggle.addEventListener('click', () => {
          if (Date.now() < suppressToggleUntil) return;
          const collapse = !section.classList.contains('tlf-collapsed');
          section.classList.toggle('tlf-collapsed', collapse);
          toggle.setAttribute('aria-expanded', String(!collapse));
          toggle.setAttribute('aria-label', `${collapse ? 'Expand' : 'Collapse'} ${category}`);
          if (collapse) collapsedCategories.add(category);
          else collapsedCategories.delete(category);
        });

        heading.addEventListener('dragstart', (event) => {
          if (categorySortMode === 'alphabetical') {
            event.preventDefault();
            return;
          }
          draggedCategory = category;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', category);
          section.classList.add('tlf-dragging');
        });
        heading.addEventListener('dragend', () => {
          draggedCategory = null;
          root.querySelectorAll('.tlf-dragging, .tlf-drop-before, .tlf-drop-after').forEach((group) => {
            group.classList.remove('tlf-dragging', 'tlf-drop-before', 'tlf-drop-after');
          });
          suppressToggleUntil = Date.now() + 400;
        });
        heading.addEventListener('keydown', (event) => {
          if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          moveCategoryWithKeyboard(category, event.key === 'ArrowUp' ? -1 : 1);
        });

        items.forEach((card) => {
          const copy = card.cloneNode(true);
          const sourceLink = channelLink(card);
          copy.classList.remove(HIDDEN_CLASS, SOURCE_HIDDEN_CLASS);
          copy.classList.add('tlf-grouped-card');
          copy.addEventListener('click', (event) => {
            const clickedLink = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!sourceLink || !clickedLink || !copy.contains(clickedLink)) return;
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            event.stopPropagation();
            sourceLink.click();
          }, true);
          copy.querySelectorAll(`.${HIDDEN_CLASS}, .${SOURCE_HIDDEN_CLASS}`).forEach((el) => {
            el.classList.remove(HIDDEN_CLASS, SOURCE_HIDDEN_CLASS);
          });
          const streamTitle = getStreamTitle(card);
          let titleTarget = null;
          if (streamTitle) {
            titleTarget = copy;
            titleTarget.setAttribute('title', streamTitle);
          }
          streamsInner.appendChild(copy);
          if (titleTarget?.matches(':hover')) showStreamTitleTooltip(titleTarget, streamTitle);
          const trend = getViewerTrend(card);
          if (trend) {
            const badge = document.createElement('span');
            badge.className = `tlf-viewer-trend tlf-viewer-trend-${trend.direction}`;
            const arrow = trend.direction === 'up' ? '↑' : trend.direction === 'down' ? '↓' : '→';
            const delta = trend.delta === 0 ? '' : ` ${Math.abs(trend.delta).toLocaleString()}`;
            badge.textContent = `${arrow}${delta}`;
            badge.setAttribute(
              'aria-label',
              trend.delta > 0
                ? `Viewer count rose by ${trend.delta.toLocaleString()} since the last check`
                : trend.delta < 0
                  ? `Viewer count fell by ${Math.abs(trend.delta).toLocaleString()} since the last check`
                  : 'Viewer count is unchanged since the last check'
            );
            const status = copy.querySelector(
              '[data-a-target="side-nav-live-status"], .side-nav-card__live-status'
            );
            (status || channelLink(copy) || copy).appendChild(badge);
          }
        });
        streams.appendChild(streamsInner);
        header.append(heading);
        section.append(header, streams);
        root.appendChild(section);
      });
    refreshCategoryTotals();
  }

  function refreshCategoryTotals() {
    const root = document.getElementById(ROOT_ID);
    if (!root) return;
    const categories = Array.from(root.querySelectorAll('.tlf-category-heading'))
      .map((heading) => heading.dataset.category)
      .filter((category) => category && category !== 'Other / No category');
    if (!categories.length) return;

    chrome.runtime.sendMessage({ type: 'getCategoryViewerTotals', categories }, (response) => {
      if (chrome.runtime.lastError || !response?.totals) return;
      Object.entries(response.slugs || {}).forEach(([category, slug]) => {
        if (typeof slug === 'string' && slug) categorySlugByName.set(category, slug);
      });
      root.querySelectorAll('.tlf-category-heading').forEach((heading) => {
        const total = heading.querySelector('.tlf-category-total');
        const totalLabel = total?.querySelector('.tlf-category-total-label');
        if (!total || !totalLabel) return;
        const count = response.totals[heading.dataset.category];
        const categoryLink = heading.querySelector('.tlf-category-link');
        if (categoryLink) {
          categoryLink.href = `https://www.twitch.tv/directory/category/${encodeURIComponent(categorySlug(heading.dataset.category))}`;
        }
        totalLabel.textContent = Number.isFinite(count) ? `${count.toLocaleString()} viewers` : 'Total unavailable';
        total.setAttribute(
          'aria-label',
          Number.isFinite(count)
            ? `${count.toLocaleString()} viewers across Twitch in this category`
            : 'Twitch-wide category viewer total unavailable'
        );
      });
    });
  }

  function update() {
    scheduled = false;
    const sidebar = getSidebar();
    if (!sidebar) return;

    const followedSection = getFollowedSection(sidebar);
    if (!followedSection) {
      sidebar.querySelectorAll(`.${HIDDEN_CLASS}, .${SOURCE_HIDDEN_CLASS}`).forEach((card) => {
        card.classList.remove(HIDDEN_CLASS, SOURCE_HIDDEN_CLASS);
      });
      sidebar.querySelector(`#${ROOT_ID}`)?.remove();
      lastSignature = '';
      return;
    }

    const cards = getCards(followedSection);
    if (sidebarLastRefreshedAt === null) sidebarLastRefreshedAt = Date.now();
    syncFollowedLogins(cards);
    refreshStreamViewerCounts(cards);
    cards.forEach((card) => {
      card.classList.toggle(HIDDEN_CLASS, showLiveOnly && !isLive(card));
      card.classList.toggle(SOURCE_HIDDEN_CLASS, groupByCategory);
    });

    if (groupByCategory) {
      createGroups(followedSection, cards);
    } else {
      followedSection.querySelector(`#${ROOT_ID}`)?.remove();
      lastSignature = '';
    }
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  }

  chrome.storage.sync.get({
    [LIVE_ONLY_KEY]: true,
    [GROUPING_KEY]: true,
    [VIEWER_TRENDS_KEY]: true,
    [REFRESH_TIME_KEY]: true,
    [SORT_MODE_KEY]: 'custom',
    [CATEGORY_ORDER_KEY]: [],
  }, (settings) => {
    showLiveOnly = settings[LIVE_ONLY_KEY];
    groupByCategory = settings[GROUPING_KEY];
    showViewerTrends = settings[VIEWER_TRENDS_KEY];
    showSidebarRefreshTime = settings[REFRESH_TIME_KEY];
    categorySortMode = settings[SORT_MODE_KEY] === 'alphabetical' ? 'alphabetical' : 'custom';
    categoryOrder = Array.isArray(settings[CATEGORY_ORDER_KEY]) ? settings[CATEGORY_ORDER_KEY] : [];
    scheduleUpdate();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    if (changes[LIVE_ONLY_KEY]) showLiveOnly = changes[LIVE_ONLY_KEY].newValue;
    if (changes[GROUPING_KEY]) groupByCategory = changes[GROUPING_KEY].newValue;
    if (changes[VIEWER_TRENDS_KEY]) showViewerTrends = changes[VIEWER_TRENDS_KEY].newValue;
    if (changes[REFRESH_TIME_KEY]) showSidebarRefreshTime = changes[REFRESH_TIME_KEY].newValue;
    if (changes[SORT_MODE_KEY]) {
      categorySortMode = changes[SORT_MODE_KEY].newValue === 'alphabetical' ? 'alphabetical' : 'custom';
    }
    if (changes[CATEGORY_ORDER_KEY]) {
      categoryOrder = Array.isArray(changes[CATEGORY_ORDER_KEY].newValue)
        ? changes[CATEGORY_ORDER_KEY].newValue
        : [];
    }
    scheduleUpdate();
  });

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  scheduleUpdate();
  window.setInterval(refreshCategoryTotals, TOTALS_REFRESH_MS);
  window.setInterval(() => {
    lastRequestedLoginsSignature = '';
    scheduleUpdate();
  }, STREAM_COUNTS_REFRESH_MS);
  window.setInterval(() => {
    const root = document.getElementById(ROOT_ID);
    if (root) updateRefreshTimeLabel(root);
  }, 15 * 1000);
})();
