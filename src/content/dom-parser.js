(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  const RESERVED_PATHS = new Set([
    '',
    'home',
    'explore',
    'notifications',
    'messages',
    'i',
    'search',
    'settings',
    'compose',
    'intent',
    'login',
    'logout',
    'signup',
    'tos',
    'privacy',
    'jobs',
    'lists',
    'bookmarks',
    'communities',
    'grok',
  ]);

  function extractRichText(node) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== 1) return '';
    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'IMG') {
      return node.getAttribute('alt') || '';
    }
    if (tag === 'BR') {
      return '\n';
    }
    let out = '';
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i += 1) {
      out += extractRichText(children[i]);
    }
    return out;
  }

  function cleanSingleLine(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function parsePathInfo(pathname) {
    const cleanPath = String(pathname || '/').split('?')[0].split('#')[0];
    const segments = cleanPath.split('/').filter(Boolean);
    const first = segments[0] || '';
    const second = (segments[1] || '').toLowerCase();

    if (!first || RESERVED_PATHS.has(first.toLowerCase())) {
      return {
        pageType: first.toLowerCase() === 'intent' ? 'intent' : 'other',
        pageOwner: '',
        isVerifiedFollowersPage: false,
        isFollowersPage: false,
        isProfilePage: false,
      };
    }

    const isVerifiedFollowersPage = second === 'verified_followers';
    const isFollowersPage = second === 'followers';
    const isProfilePage = segments.length === 1;

    return {
      pageType: isVerifiedFollowersPage
        ? 'verified_followers'
        : isFollowersPage
          ? 'followers'
          : isProfilePage
            ? 'profile'
            : 'user_subpage',
      pageOwner: first,
      isVerifiedFollowersPage,
      isFollowersPage,
      isProfilePage,
    };
  }

  function detectLoggedInHandle(doc, pathname) {
    if (!doc) return '';

    // 1. Primary: left sidebar "Profile" link
    const profileLink = doc.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    if (profileLink) {
      const href = profileLink.getAttribute('href') || '';
      const seg = href.replace(/^\//, '').split('/')[0];
      if (seg && !RESERVED_PATHS.has(seg.toLowerCase())) {
        return seg;
      }
    }

    // 2. Secondary: bottom-left account switcher button contains @handle
    const switcher = doc.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
    if (switcher) {
      const spans = switcher.querySelectorAll('span');
      for (const sp of spans) {
        const txt = (sp.textContent || '').trim();
        if (/^@[A-Za-z0-9_]{1,30}$/.test(txt)) {
          return txt.slice(1);
        }
      }
    }

    // 3. Fallback: if on /<handle>/verified_followers or /<handle>/followers
    const pathInfo = parsePathInfo(pathname || (doc.location ? doc.location.pathname : ''));
    if (pathInfo.isVerifiedFollowersPage || pathInfo.isFollowersPage) {
      return pathInfo.pageOwner;
    }

    return '';
  }

  function detectFollowStateFromButton(btn) {
    if (!btn) return null;
    const testId = (btn.getAttribute('data-testid') || '').trim();
    if (testId) {
      const match = testId.match(/^(\d+)-(follow|unfollow|cancel|unblock)$/i);
      if (match) {
        const userId = match[1];
        const action = match[2].toLowerCase();
        const stateMap = {
          follow: 'not_following',
          unfollow: 'following',
          cancel: 'pending',
          unblock: 'blocked',
        };
        return {
          userId,
          followState: stateMap[action] || 'unknown',
          button: btn,
        };
      }
    }

    // Text / aria-label multilingual fallback
    const aria = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
    const label = cleanSingleLine(btn.textContent || '').toLowerCase();
    const combined = `${aria} ${label}`;

    if (
      /^(following|正在关注|正在跟隨|フォロー中|팔로잉)\b/.test(label) ||
      /(^|\s)(following|正在关注|正在跟隨|フォロー中)\s*@/.test(combined)
    ) {
      return { userId: '', followState: 'following', button: btn };
    }
    if (
      /^(pending|等待批准|待處理|リクエスト済み)\b/.test(label) ||
      /(pending|等待批准)/.test(combined)
    ) {
      return { userId: '', followState: 'pending', button: btn };
    }
    if (
      /^(follow|follow back|关注|回关|跟隨|回粉|フォロー|フォローバック|팔로우)$/.test(label) ||
      /(^|\s)(follow|follow back|关注|回关|フォロー)\s*@/.test(combined)
    ) {
      return { userId: '', followState: 'not_following', button: btn };
    }
    return null;
  }

  function findFollowActionInCell(cell) {
    if (!cell) return { userId: '', followState: 'self_or_unknown', button: null };

    // Preferred: exact data-testid match (language-independent)
    const testIdBtn = cell.querySelector(
      'button[data-testid$="-follow"], button[data-testid$="-unfollow"], button[data-testid$="-cancel"], button[data-testid$="-unblock"], [role="button"][data-testid$="-follow"], [role="button"][data-testid$="-unfollow"], [role="button"][data-testid$="-cancel"]'
    );
    if (testIdBtn) {
      const parsed = detectFollowStateFromButton(testIdBtn);
      if (parsed) return parsed;
    }

    // Fallback: inspect buttons inside cell
    const buttons = cell.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      const parsed = detectFollowStateFromButton(btn);
      if (parsed) return parsed;
    }

    return { userId: '', followState: 'self_or_unknown', button: null };
  }

  function classifyVerifiedSvg(svg) {
    if (!svg) return 'none';

    const ariaLabel = (svg.getAttribute('aria-label') || '').toLowerCase();
    const html = (svg.innerHTML || '').toLowerCase();

    // Check inline fill/gradient for Gold (Organization) or Gray (Gov)
    if (
      html.includes('lineargradient') ||
      html.includes('url(#') ||
      html.includes('#e2b719') ||
      html.includes('#d4af37') ||
      html.includes('#f4c430') ||
      html.includes('#e8b923') ||
      html.includes('rgb(226, 183, 25)') ||
      ariaLabel.includes('gold') ||
      ariaLabel.includes('business') ||
      ariaLabel.includes('organization')
    ) {
      return 'gold';
    }

    if (
      html.includes('#829aab') ||
      html.includes('rgb(130, 154, 171)') ||
      ariaLabel.includes('government') ||
      ariaLabel.includes('gray')
    ) {
      return 'gray';
    }

    // Inspect computed color/fill in real browser DOM if available
    if (typeof root.getComputedStyle === 'function') {
      try {
        const style = root.getComputedStyle(svg);
        const colorStr = `${style.color || ''} ${style.fill || ''}`.toLowerCase();
        if (colorStr.includes('130, 154, 171')) return 'gray';
        if (colorStr.includes('226, 183, 25') || colorStr.includes('212, 175, 55')) return 'gold';
      } catch (_) {
        // ignore detached node errors
      }
    }

    return 'blue';
  }

  function detectBadge(cell, isVerifiedFollowersPage) {
    const svg = cell.querySelector('svg[data-testid="icon-verified"]');
    if (svg) {
      const badgeType = classifyVerifiedSvg(svg);
      return {
        isVerified: true,
        badgeType,
      };
    }

    // On /verified_followers, X server-side guarantees every listed follower is verified,
    // even if they enabled "Hide your checkmark" in X Premium settings.
    if (isVerifiedFollowersPage) {
      return {
        isVerified: true,
        badgeType: 'verified_hidden',
      };
    }

    return {
      isVerified: false,
      badgeType: 'none',
    };
  }

  function extractHandleFromCell(cell) {
    // 1. Most reliable: avatar container testid = "UserAvatar-Container-<handle>"
    const avatarContainer = cell.querySelector('[data-testid^="UserAvatar-Container-"]');
    if (avatarContainer) {
      const tid = avatarContainer.getAttribute('data-testid') || '';
      const handle = tid.replace(/^UserAvatar-Container-/, '').trim();
      if (handle && /^[A-Za-z0-9_]{1,30}$/.test(handle)) {
        return handle;
      }
    }

    // 2. Explicit @handle span
    const spans = cell.querySelectorAll('span');
    for (const sp of spans) {
      const txt = (sp.textContent || '').trim();
      if (/^@[A-Za-z0-9_]{1,30}$/.test(txt)) {
        return txt.slice(1);
      }
    }

    // 3. Fallback: profile anchor href="/<handle>"
    const links = cell.querySelectorAll('a[href^="/"]');
    for (const a of links) {
      const href = (a.getAttribute('href') || '').split('?')[0];
      const m = href.match(/^\/([A-Za-z0-9_]{1,30})$/);
      if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
        return m[1];
      }
    }

    return '';
  }

  function extractDisplayNameFromCell(cell, handle) {
    const handleLower = handle.toLowerCase();
    const links = cell.querySelectorAll('a[href^="/"]');
    for (const a of links) {
      const href = (a.getAttribute('href') || '').split('?')[0].replace(/^\//, '');
      if (href.toLowerCase() !== handleLower) continue;
      // Skip avatar link
      if (a.querySelector('[data-testid^="UserAvatar-Container-"]')) continue;
      const text = cleanSingleLine(extractRichText(a));
      if (!text) continue;
      if (text.toLowerCase() === `@${handleLower}`) continue;
      return text;
    }
    return handle;
  }

  function extractBioFromCell(cell, name, handle) {
    const explicit = cell.querySelector('[data-testid="UserDescription"]');
    if (explicit) {
      return cleanSingleLine(extractRichText(explicit));
    }

    const handleTag = `@${handle.toLowerCase()}`;
    const nameLower = (name || '').toLowerCase();
    const ignoredPhrases = new Set([
      'follows you',
      '关注了你',
      '正在关注你',
      '跟隨了你',
      'フォローされています',
      'follow',
      'follow back',
      'following',
      'pending',
      '关注',
      '回关',
      '正在关注',
      '等待批准',
    ]);

    const candidates = cell.querySelectorAll('div[dir="auto"]');
    let bestBio = '';

    for (const div of candidates) {
      if (div.closest('button, [role="button"], [data-testid="userFollowIndicator"]')) {
        continue;
      }
      // Skip the header row container that wraps the profile link + handle
      const insideProfileLink = div.closest(`a[href="/${handle}" i]`);
      if (insideProfileLink) continue;

      // Avoid container divs that wrap the entire UserCell header (contain @handle + Follow button)
      if (div.querySelector('button, [data-testid^="UserAvatar-Container-"]')) {
        continue;
      }

      const txt = cleanSingleLine(extractRichText(div));
      if (!txt) continue;
      const lower = txt.toLowerCase();
      if (lower === handleTag || lower === nameLower || ignoredPhrases.has(lower)) {
        continue;
      }
      if (txt.length > bestBio.length) {
        bestBio = txt;
      }
    }

    return bestBio;
  }

  function parseUserCell(cell, options) {
    const opts = options || {};
    const handle = extractHandleFromCell(cell);
    if (!handle) return null;

    const handleLower = handle.toLowerCase();
    const name = extractDisplayNameFromCell(cell, handle);
    const bio = extractBioFromCell(cell, name, handle);
    const followAction = findFollowActionInCell(cell);
    const badge = detectBadge(cell, Boolean(opts.isVerifiedFollowersPage));

    const avatarImg = cell.querySelector('img[src*="profile_images"], img[src*="pbs.twimg.com"]');
    const avatar = avatarImg ? avatarImg.getAttribute('src') || '' : '';

    const followsYouIndicator = Boolean(cell.querySelector('[data-testid="userFollowIndicator"]'));
    const followsYou = followsYouIndicator || Boolean(opts.isVerifiedFollowersPage) || Boolean(opts.isFollowersPage);

    return {
      handle,
      handleLower,
      userId: followAction.userId || '',
      name: name || handle,
      bio,
      avatar,
      url: `https://x.com/${handle}`,
      followState: followAction.followState, // 'not_following' | 'following' | 'pending' | 'blocked' | 'self_or_unknown'
      isVerified: badge.isVerified,
      badgeType: badge.badgeType, // 'blue' | 'gold' | 'gray' | 'verified_hidden' | 'none'
      followsYou,
      hasFollowBackIntent: XBF.hasFollowBackIntent ? XBF.hasFollowBackIntent(name, bio) : false,
    };
  }

  function getTimelineUserCells(doc) {
    if (!doc) return [];
    const primary = doc.querySelector('[data-testid="primaryColumn"]') || doc.querySelector('main') || doc;
    const sectionCells = primary.querySelectorAll('section [data-testid="UserCell"]');
    const rawList = sectionCells.length > 0
      ? sectionCells
      : primary.querySelectorAll('[data-testid="UserCell"]');

    const result = [];
    for (const cell of rawList) {
      // Never pick up sidebar "Who to follow" recommendations
      if (cell.closest('aside, [aria-label="Who to follow"], [aria-label="推荐关注"]')) {
        continue;
      }
      result.push(cell);
    }
    return result;
  }

  function detectRateLimitOrError(doc) {
    const primary = doc.querySelector('[data-testid="primaryColumn"]');
    if (!primary) return null;

    const retryBtn = primary.querySelector('[data-testid="empty_state_button_text"]');
    if (retryBtn) {
      const containerText = cleanSingleLine(primary.textContent || '');
      if (
        /something went wrong|try reloading|rate limit|出错了|请重试|重试|加载失败/i.test(containerText)
      ) {
        return 'X 暂时触发加载限制或网络错误，已自动暂停扫描';
      }
    }

    // Check inline timeline retry buttons
    const buttons = primary.querySelectorAll('section button');
    for (const btn of buttons) {
      const txt = cleanSingleLine(btn.textContent || '');
      if (/^(retry|try again|重试)$/i.test(txt)) {
        return '列表加载遇到 X 限流或临时错误，已自动暂停';
      }
    }

    return null;
  }

  function detectEmptyFollowersState(doc) {
    const primary = doc.querySelector('[data-testid="primaryColumn"]');
    if (!primary) return false;
    const emptyHeader = primary.querySelector('[data-testid="empty_state_header_text"]');
    if (!emptyHeader) return false;
    const txt = cleanSingleLine(emptyHeader.textContent || '');
    return /looking for followers|no verified followers|还没有.*关注者|暂无/i.test(txt);
  }

  function detectProfileFollowState(doc, pathname) {
    const pathInfo = parsePathInfo(pathname || (doc.location ? doc.location.pathname : ''));
    if (!pathInfo.isProfilePage || !pathInfo.pageOwner) return null;

    const primary = doc.querySelector('[data-testid="primaryColumn"]');
    if (!primary) return null;

    const placement = primary.querySelector('[data-testid="placementTracking"]');
    if (!placement) return null;

    const btn = placement.querySelector(
      'button[data-testid$="-follow"], button[data-testid$="-unfollow"], button[data-testid$="-cancel"]'
    );
    if (!btn) return null;

    const parsed = detectFollowStateFromButton(btn);
    if (!parsed) return null;

    return {
      handle: pathInfo.pageOwner,
      handleLower: pathInfo.pageOwner.toLowerCase(),
      followState: parsed.followState,
      userId: parsed.userId,
    };
  }

  XBF.DomParser = {
    extractRichText,
    parsePathInfo,
    detectLoggedInHandle,
    detectFollowStateFromButton,
    parseUserCell,
    getTimelineUserCells,
    detectRateLimitOrError,
    detectEmptyFollowersState,
    detectProfileFollowState,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF.DomParser;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
