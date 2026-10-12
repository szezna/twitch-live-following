const TWITCH_WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const CATEGORY_TOTAL_TTL_MS = 90 * 1000;
const CATEGORY_TOTAL_QUERY = `
  query CategoryViewerCount($name: String!) {
    game(name: $name) {
      name
      slug
      viewersCount
    }
  }
`;
const STREAM_VIEWER_COUNT_TTL_MS = 60 * 1000;
const STREAM_VIEWER_COUNT_QUERY = `
  query FollowedStreamViewerCounts($logins: [String!]!) {
    users(logins: $logins) {
      login
      stream {
        viewersCount
      }
    }
  }
`;
const STREAM_TITLE_QUERY = `
  query FollowedStreamTitles($logins: [String!]!) {
    users(logins: $logins) {
      login
      stream {
        title
      }
    }
  }
`;

const categoryTotalsCache = new Map();
const streamViewerCountsCache = new Map();

async function queryTwitch(query, variables) {
  const response = await fetch('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers: {
      'Client-ID': TWITCH_WEB_CLIENT_ID,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
    credentials: 'omit',
  });
  if (!response.ok) throw new Error(`Twitch lookup failed: ${response.status}`);
  const result = await response.json();
  if (result?.errors?.length) throw new Error('Twitch returned a GraphQL error');
  return result?.data;
}

async function getCategoryViewerTotal(name) {
  const key = name.toLocaleLowerCase();
  const cached = categoryTotalsCache.get(key);
  if (cached && Date.now() - cached.loadedAt < CATEGORY_TOTAL_TTL_MS) {
    return cached;
  }

  const data = await queryTwitch(CATEGORY_TOTAL_QUERY, { name });
  const game = data?.game;
  const viewersCount = Number(game?.viewersCount);
  if (!game || !Number.isFinite(viewersCount)) throw new Error('Twitch returned no category viewer total');

  const category = { viewersCount, slug: typeof game.slug === 'string' ? game.slug : null };
  categoryTotalsCache.set(key, { ...category, loadedAt: Date.now() });
  return category;
}

async function getStreamViewerCounts(logins) {
  const now = Date.now();
  const viewerCounts = {};
  const streamTitles = {};
  const missing = [];
  for (const login of logins) {
    const cached = streamViewerCountsCache.get(login);
    if (cached && now - cached.loadedAt < STREAM_VIEWER_COUNT_TTL_MS) {
      viewerCounts[login] = cached.viewersCount;
      streamTitles[login] = cached.title || '';
    } else {
      missing.push(login);
    }
  }

  for (let offset = 0; offset < missing.length; offset += 100) {
    const batch = missing.slice(offset, offset + 100);
    const [countResult, titleResult] = await Promise.allSettled([
      queryTwitch(STREAM_VIEWER_COUNT_QUERY, { logins: batch }),
      queryTwitch(STREAM_TITLE_QUERY, { logins: batch }),
    ]);
    if (countResult.status === 'rejected') throw countResult.reason;
    const data = countResult.value;
    const byLogin = new Map((data?.users || []).map((user) => [user.login.toLowerCase(), user]));
    const titlesByLogin = titleResult.status === 'fulfilled'
      ? new Map((titleResult.value?.users || []).map((user) => [user.login.toLowerCase(), user.stream?.title]))
      : new Map();
    batch.forEach((login) => {
      const stream = byLogin.get(login)?.stream;
      const count = stream?.viewersCount;
      const viewersCount = Number.isFinite(Number(count)) ? Number(count) : null;
      const titleValue = titlesByLogin.get(login);
      const title = typeof titleValue === 'string' ? titleValue.trim() : '';
      streamViewerCountsCache.set(login, { viewersCount, title, loadedAt: Date.now() });
      viewerCounts[login] = viewersCount;
      streamTitles[login] = title;
    });
  }
  return { viewerCounts, streamTitles };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender.url?.startsWith('https://www.twitch.tv/')) {
    sendResponse({ error: 'Unsupported sender' });
    return false;
  }

  if (message?.type === 'getStreamViewerCounts') {
    const logins = Array.isArray(message.logins)
      ? [...new Set(message.logins
        .filter((login) => typeof login === 'string' && /^[a-z0-9_]{1,25}$/i.test(login))
        .map((login) => login.toLowerCase()))].slice(0, 100)
      : [];
    getStreamViewerCounts(logins)
      .then((counts) => sendResponse(counts))
      .catch(() => sendResponse({ viewerCounts: {}, streamTitles: {} }));
    return true;
  }

  if (message?.type !== 'getCategoryViewerTotals') return false;

  const categories = Array.isArray(message.categories)
    ? [...new Set(message.categories.filter((name) => typeof name === 'string').map((name) => name.trim()))].slice(0, 50)
    : [];

  Promise.all(categories.map(async (name) => {
    if (!name || name.length > 100 || name === 'Other / No category') return [name, null];
    try {
      return [name, await getCategoryViewerTotal(name)];
    } catch {
      return [name, null];
    }
  })).then((entries) => {
    const categoriesByName = Object.fromEntries(entries);
    sendResponse({
      totals: Object.fromEntries(Object.entries(categoriesByName).map(([name, category]) => [
        name,
        category?.viewersCount ?? null,
      ])),
      slugs: Object.fromEntries(Object.entries(categoriesByName).map(([name, category]) => [name, category?.slug ?? null])),
    });
  });

  return true;
});
