(function () {
  'use strict';

  const { MSG, SPEED_PRESETS, DEFAULT_SETTINGS, normalizeHandle, formatTimestamp, exportToCsv, exportToMarkdown, exportToJson } = window.XBF;

  const uiState = {
    activeAccount: '',
    accountState: null,
    settings: { ...DEFAULT_SETTINGS },
    scanRuntime: { status: 'idle' },
    activeTab: 'unfollowed', // unfollowed | new | followed | ignored
    activeFilter: 'all', // all | blue | org | intent
    searchQuery: '',
    toastTimer: null,
  };

  // ---------- DOM References ----------
  const els = {
    accountChipBtn: document.getElementById('accountChipBtn'),
    accountDot: document.getElementById('accountDot'),
    accountHandleText: document.getElementById('accountHandleText'),
    detectBtn: document.getElementById('detectBtn'),
    exportMenuBtn: document.getElementById('exportMenuBtn'),
    exportMenu: document.getElementById('exportMenu'),
    settingsBtn: document.getElementById('settingsBtn'),

    accountEditor: document.getElementById('accountEditor'),
    handleInput: document.getElementById('handleInput'),
    saveHandleBtn: document.getElementById('saveHandleBtn'),
    cancelHandleBtn: document.getElementById('cancelHandleBtn'),

    kpiUnfollowed: document.getElementById('kpiUnfollowed'),
    kpiScanned: document.getElementById('kpiScanned'),
    kpiMutual: document.getElementById('kpiMutual'),
    kpiRatio: document.getElementById('kpiRatio'),

    idleControls: document.getElementById('idleControls'),
    modeQuickBtn: document.getElementById('modeQuickBtn'),
    modeFullBtn: document.getElementById('modeFullBtn'),
    quickLimitBadge: document.getElementById('quickLimitBadge'),
    startScanBtn: document.getElementById('startScanBtn'),
    startScanLabel: document.getElementById('startScanLabel'),
    lastScanMeta: document.getElementById('lastScanMeta'),
    sourceTag: document.getElementById('sourceTag'),

    activeScanConsole: document.getElementById('activeScanConsole'),
    consoleRadarDot: document.getElementById('consoleRadarDot'),
    consoleStatusText: document.getElementById('consoleStatusText'),
    consoleProgressBar: document.getElementById('consoleProgressBar'),
    consoleStatsText: document.getElementById('consoleStatsText'),
    pauseResumeBtn: document.getElementById('pauseResumeBtn'),
    stopSaveBtn: document.getElementById('stopSaveBtn'),

    errorBanner: document.getElementById('errorBanner'),
    errorBannerText: document.getElementById('errorBannerText'),
    dismissErrorBtn: document.getElementById('dismissErrorBtn'),

    tabCountUnfollowed: document.getElementById('tabCountUnfollowed'),
    tabCountNew: document.getElementById('tabCountNew'),
    tabCountFollowed: document.getElementById('tabCountFollowed'),
    tabCountIgnored: document.getElementById('tabCountIgnored'),

    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    filterChips: document.getElementById('filterChips'),
    userList: document.getElementById('userList'),
    emptyState: document.getElementById('emptyState'),

    settingsDrawer: document.getElementById('settingsDrawer'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    speedSelect: document.getElementById('speedSelect'),
    speedHint: document.getElementById('speedHint'),
    quickLimitSelect: document.getElementById('quickLimitSelect'),
    openInCurrentTabToggle: document.getElementById('openInCurrentTabToggle'),
    onlyBlueBadgeToggle: document.getElementById('onlyBlueBadgeToggle'),
    showPageButtonToggle: document.getElementById('showPageButtonToggle'),
    clearDataBtn: document.getElementById('clearDataBtn'),

    toast: document.getElementById('toast'),
  };

  // ---------- Helpers ----------

  function sendMsg(type, payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type, payload }, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(res || { ok: false });
        }
      });
    });
  }

  function showToast(text, durationMs) {
    if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
    els.toast.textContent = text;
    els.toast.classList.remove('hidden');
    uiState.toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, durationMs || 2400);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getVerifiedSvgHtml(badgeType) {
    if (badgeType === 'blue') {
      return `<span class="badge-svg" title="蓝V认证"><svg viewBox="0 0 22 22" width="14" height="14" fill="#1D9BF0"><path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg></span>`;
    }
    if (badgeType === 'gold') {
      return `<span class="badge-svg" title="金V认证"><svg viewBox="0 0 22 22" width="14" height="14" fill="#F59E0B"><path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg></span>`;
    }
    if (badgeType === 'gray') {
      return `<span class="badge-svg" title="灰V认证"><svg viewBox="0 0 22 22" width="14" height="14" fill="#94A3B8"><path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg></span>`;
    }
    if (badgeType === 'verified_hidden') {
      return `<span class="badge-svg" title="已认证（隐藏了蓝标）"><svg viewBox="0 0 22 22" width="14" height="14" fill="none" stroke="#38BDF8" stroke-width="1.8"><circle cx="11" cy="11" r="8"/><path d="M7.5 11.2l2.3 2.3 4.8-5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    }
    return '';
  }

  function getPartitionedUsers() {
    const acc = uiState.accountState;
    if (!acc) {
      return { unfollowed: [], newlyAdded: [], followed: [], ignored: [] };
    }

    const ignoredMap = acc.ignoredMap || {};
    const followedMap = acc.followedBackMap || {};
    const unfollowed = [];
    const newlyAdded = [];

    for (const u of acc.unfollowedUsers || []) {
      if (ignoredMap[u.handleLower] || followedMap[u.handleLower]) continue;
      const item = { ...u, _status: 'unfollowed' };
      unfollowed.push(item);
      if (u.isNew) newlyAdded.push(item);
    }

    const followed = Object.values(followedMap)
      .sort((a, b) => (b.followedAt || 0) - (a.followedAt || 0))
      .map((entry) => ({ ...(entry.user || {}), _status: 'followed', _at: entry.followedAt }));

    const ignored = Object.values(ignoredMap)
      .sort((a, b) => (b.ignoredAt || 0) - (a.ignoredAt || 0))
      .map((entry) => ({ ...(entry.user || {}), _status: 'ignored', _at: entry.ignoredAt }));

    return { unfollowed, newlyAdded, followed, ignored };
  }

  function getFilteredList() {
    const { unfollowed, newlyAdded, followed, ignored } = getPartitionedUsers();
    let list;
    switch (uiState.activeTab) {
      case 'new':
        list = newlyAdded;
        break;
      case 'followed':
        list = followed;
        break;
      case 'ignored':
        list = ignored;
        break;
      default:
        list = unfollowed;
    }

    // Secondary badge/keyword filter
    if (uiState.activeFilter === 'blue') {
      list = list.filter((u) => u.badgeType === 'blue');
    } else if (uiState.activeFilter === 'org') {
      list = list.filter((u) => u.badgeType === 'gold' || u.badgeType === 'gray');
    } else if (uiState.activeFilter === 'intent') {
      list = list.filter((u) => Boolean(u.hasFollowBackIntent));
    }

    // Search query
    const q = uiState.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((u) => {
        const hay = `${u.name || ''} @${u.handle || ''} ${u.bio || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    return list;
  }

  // ---------- Rendering ----------

  function renderHeader() {
    const handle = uiState.accountState?.handle || uiState.activeAccount;
    if (handle) {
      els.accountHandleText.textContent = `@${handle}`;
      els.accountDot.classList.add('online');
    } else {
      els.accountHandleText.textContent = '点击输入或识别账号';
      els.accountDot.classList.remove('online');
    }
  }

  function renderCockpit() {
    const acc = uiState.accountState;
    const rt = uiState.scanRuntime || { status: 'idle' };
    const isScanning = ['navigating', 'waiting', 'running', 'paused', 'rate_limited'].includes(rt.status);

    const { unfollowed, newlyAdded, followed, ignored } = getPartitionedUsers();

    // KPI values: live during scan, persisted when idle
    const kpiUnfollowed = isScanning ? (rt.unfollowedCount || 0) : unfollowed.length;
    const kpiScanned = isScanning ? (rt.totalScanned || 0) : (acc?.totalScanned || 0);
    const kpiMutual = isScanning ? (rt.mutualCount || 0) : (acc?.mutualCount || 0);

    els.kpiUnfollowed.textContent = String(kpiUnfollowed);
    els.kpiScanned.textContent = String(kpiScanned);
    els.kpiMutual.textContent = String(kpiMutual);

    if (kpiScanned > 0) {
      const pct = Math.min(100, Math.round((kpiMutual / kpiScanned) * 100));
      els.kpiRatio.textContent = `${pct}%`;
    } else {
      els.kpiRatio.textContent = '';
    }

    // Tab counters
    els.tabCountUnfollowed.textContent = String(unfollowed.length);
    els.tabCountNew.textContent = String(newlyAdded.length);
    els.tabCountFollowed.textContent = String(followed.length);
    els.tabCountIgnored.textContent = String(ignored.length);

    // Mode toggle state
    const mode = uiState.settings.scanMode || 'quick';
    els.modeQuickBtn.classList.toggle('active', mode === 'quick');
    els.modeFullBtn.classList.toggle('active', mode === 'full');
    els.quickLimitBadge.textContent = String(uiState.settings.quickLimit || 150);

    els.sourceTag.textContent =
      uiState.settings.scanSource === 'followers' ? '全部粉丝·筛认证' : '蓝V粉丝页';

    if (acc?.lastScanAt) {
      const modeName = acc.lastScanMode === 'full' ? '全量' : '快速';
      els.lastScanMeta.textContent = `上次${modeName}检测：${formatTimestamp(acc.lastScanAt)}`;
      els.startScanLabel.textContent = '重新检测未回关蓝朋友';
    } else {
      els.lastScanMeta.textContent = '纯本地只读扫描 · 自动避开风控';
      els.startScanLabel.textContent = '开始检测未回关蓝朋友';
    }

    // Toggle Idle vs Live Scan Console
    els.idleControls.classList.toggle('hidden', isScanning);
    els.activeScanConsole.classList.toggle('hidden', !isScanning);

    if (isScanning) {
      const isPaused = rt.status === 'paused' || rt.status === 'rate_limited';
      els.consoleRadarDot.classList.toggle('paused', isPaused);

      if (rt.status === 'navigating') {
        els.consoleStatusText.textContent = `正在打开 @${rt.accountHandle} 的粉丝列表…`;
      } else if (rt.status === 'waiting') {
        els.consoleStatusText.textContent = '等待 X 列表渲染…';
      } else if (rt.status === 'rate_limited') {
        els.consoleStatusText.textContent = '遇到 X 限流已暂停，请等待半分钟后继续';
      } else if (rt.status === 'paused') {
        els.consoleStatusText.textContent = '扫描已暂停';
      } else {
        els.consoleStatusText.textContent =
          rt.mode === 'quick'
            ? `正在快速巡检最近 ${rt.quickLimit || 150} 位蓝V…`
            : '正在全量扫描蓝朋友列表…';
      }

      if (rt.mode === 'quick' && rt.quickLimit > 0 && rt.status === 'running') {
        const pct = Math.min(98, Math.max(6, Math.round(((rt.totalScanned || 0) / rt.quickLimit) * 100)));
        els.consoleProgressBar.classList.remove('indeterminate');
        els.consoleProgressBar.style.width = `${pct}%`;
      } else {
        els.consoleProgressBar.classList.add('indeterminate');
        els.consoleProgressBar.style.width = '';
      }

      els.consoleStatsText.textContent = `已扫 ${rt.totalScanned || 0} · 已互关 ${rt.mutualCount || 0} · 发现 ${rt.unfollowedCount || 0} 位未回关`;
      els.pauseResumeBtn.textContent = isPaused ? '继续扫描' : '暂停';
    }

    // Error banner
    if (rt.status === 'error' && rt.errorMessage) {
      els.errorBannerText.textContent = rt.errorMessage;
      els.errorBanner.classList.remove('hidden');
    } else if (rt.status === 'rate_limited' && rt.errorMessage) {
      els.errorBannerText.textContent = rt.errorMessage;
      els.errorBanner.classList.remove('hidden');
    } else {
      els.errorBanner.classList.add('hidden');
    }
  }

  function renderUserCard(user, index) {
    const initials = escapeHtml((user.name || user.handle || '?').slice(0, 1).toUpperCase());
    const avatarHtml = user.avatar
      ? `<img src="${escapeHtml(user.avatar)}" alt="" loading="lazy" />`
      : initials;

    const tags = [];
    if (user.isNew && uiState.activeTab !== 'followed' && uiState.activeTab !== 'ignored') {
      tags.push('<span class="micro-tag new">NEW</span>');
    }
    if (user.hasFollowBackIntent) {
      tags.push('<span class="micro-tag intent">互关词</span>');
    }
    if (user.followState === 'pending') {
      tags.push('<span class="micro-tag pending">待批准</span>');
    }

    let actionButtons = '';
    if (uiState.activeTab === 'ignored') {
      actionButtons = `
        <button type="button" class="act-btn" data-act="profile" data-handle="${escapeHtml(user.handle)}">看主页</button>
        <button type="button" class="act-btn primary" data-act="unignore" data-handle="${escapeHtml(user.handle)}">恢复到待回关</button>
      `;
    } else if (uiState.activeTab === 'followed') {
      actionButtons = `
        <button type="button" class="act-btn" data-act="profile" data-handle="${escapeHtml(user.handle)}">看主页</button>
        <button type="button" class="act-btn subtle" data-act="unmark-followed" data-handle="${escapeHtml(user.handle)}">撤销已回</button>
      `;
    } else {
      actionButtons = `
        <button type="button" class="act-btn" data-act="profile" data-handle="${escapeHtml(user.handle)}" title="在左侧 X 页面打开主页查看推文">看主页</button>
        <button type="button" class="act-btn primary" data-act="follow-intent" data-handle="${escapeHtml(user.handle)}" title="打开 X 官方回关弹窗，点击关注后自动同步状态">快捷回关</button>
        <button type="button" class="act-btn success" data-act="mark-followed" data-handle="${escapeHtml(user.handle)}" title="手动标记为已回关">已回✓</button>
        <button type="button" class="act-btn subtle" data-act="ignore" data-handle="${escapeHtml(user.handle)}" title="暂不回关，移入忽略名单">忽略</button>
      `;
    }

    const delayMs = Math.min(index * 18, 220);

    return `
      <article class="user-card" style="animation-delay:${delayMs}ms" data-handle="${escapeHtml(user.handle)}">
        <div class="card-top">
          <div class="avatar-wrap" data-act="profile" data-handle="${escapeHtml(user.handle)}" data-initials="${initials}">${avatarHtml}</div>
          <div class="user-main">
            <div class="name-line">
              <span class="display-name" data-act="profile" data-handle="${escapeHtml(user.handle)}">${escapeHtml(user.name || user.handle)}</span>
              ${getVerifiedSvgHtml(user.badgeType)}
              ${tags.join('')}
            </div>
            <div class="handle-line">@${escapeHtml(user.handle)}</div>
          </div>
        </div>
        ${user.bio ? `<p class="bio-text" title="${escapeHtml(user.bio)}">${escapeHtml(user.bio)}</p>` : ''}
        <div class="card-actions">
          ${actionButtons}
        </div>
      </article>
    `;
  }

  function renderEmptyState() {
    const acc = uiState.accountState;
    const hasScanned = Boolean(acc && acc.lastScanAt);
    const hasFilter = uiState.searchQuery.trim() || uiState.activeFilter !== 'all';

    if (hasFilter) {
      els.emptyState.innerHTML = `
        <div class="empty-icon">🔍</div>
        <div class="empty-title">没有匹配的蓝朋友</div>
        <div class="empty-desc">尝试清空搜索关键词或切换到「全部」筛选查看。</div>
      `;
      return;
    }

    if (!hasScanned) {
      els.emptyState.innerHTML = `
        <div class="empty-icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="9" stroke-opacity="0.35"/>
            <path d="M12 3a9 9 0 0 1 9 9" stroke-linecap="round"/>
            <path d="M8.5 12.2l2.3 2.3 4.8-5.1" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="empty-title">准备就绪，一键排查漏回蓝朋友</div>
        <div class="empty-desc">点击上方「开始检测未回关蓝朋友」，插件会自动打开你的 X 蓝V粉丝页，纯本地只读扫描并列出尚未回关的蓝V。</div>
      `;
      return;
    }

    if (uiState.activeTab === 'unfollowed') {
      els.emptyState.innerHTML = `
        <div class="empty-icon">✓</div>
        <div class="empty-title">太棒了，没有漏回的蓝朋友！</div>
        <div class="empty-desc">已扫描的蓝V粉丝都已互关（或已归入忽略名单）。建议每天睡前点一次「快速巡检」保持零遗漏。</div>
      `;
    } else if (uiState.activeTab === 'new') {
      els.emptyState.innerHTML = `
        <div class="empty-icon">✨</div>
        <div class="empty-title">本次暂无新增未回关蓝朋友</div>
        <div class="empty-desc">相比上次扫描，没有发现新关注但未回关的蓝V。</div>
      `;
    } else if (uiState.activeTab === 'followed') {
      els.emptyState.innerHTML = `
        <div class="empty-icon">🤝</div>
        <div class="empty-title">暂无回关记录</div>
        <div class="empty-desc">在左侧 X 页面或通过「快捷回关」关注蓝朋友后，会自动同步记录在这里。</div>
      `;
    } else {
      els.emptyState.innerHTML = `
        <div class="empty-icon">🗂️</div>
        <div class="empty-title">忽略名单为空</div>
        <div class="empty-desc">不想回关的广告号或不感兴趣账号可点击「忽略」，下次扫描不再打扰。</div>
      `;
    }
  }

  function renderList() {
    const rt = uiState.scanRuntime || { status: 'idle' };
    const isScanning = ['navigating', 'waiting', 'running', 'paused', 'rate_limited'].includes(rt.status);

    // If first-ever scan is running, show live preview users found so far
    if (isScanning && (!uiState.accountState || !uiState.accountState.lastScanAt) && (rt.previewUsers || []).length > 0 && uiState.activeTab === 'unfollowed') {
      els.emptyState.classList.add('hidden');
      els.userList.innerHTML = rt.previewUsers.map((u, idx) => renderUserCard(u, idx)).join('');
      return;
    }

    const list = getFilteredList();
    if (list.length === 0) {
      els.userList.innerHTML = '';
      renderEmptyState();
      els.emptyState.classList.remove('hidden');
      return;
    }

    els.emptyState.classList.add('hidden');
    els.userList.innerHTML = list.map((u, idx) => renderUserCard(u, idx)).join('');
  }

  function syncSettingsDrawerInputs() {
    const s = uiState.settings;
    const radios = document.querySelectorAll('input[name="scanSource"]');
    radios.forEach((r) => {
      r.checked = r.value === (s.scanSource || 'verified_followers');
    });

    els.speedSelect.value = s.speedPreset || 'balanced';
    const preset = SPEED_PRESETS[els.speedSelect.value] || SPEED_PRESETS.balanced;
    els.speedHint.textContent = preset.desc;

    els.quickLimitSelect.value = String(s.quickLimit || 150);
    els.openInCurrentTabToggle.checked = s.openInCurrentTab !== false;
    els.onlyBlueBadgeToggle.checked = Boolean(s.onlyBlueBadge);
    els.showPageButtonToggle.checked = s.showPageButton !== false;
  }

  function renderAll() {
    renderHeader();
    renderCockpit();
    renderList();
  }

  function applySnapshot(data) {
    if (!data) return;
    uiState.activeAccount = data.activeAccount || '';
    uiState.accountState = data.accountState || null;
    uiState.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
    uiState.scanRuntime = data.scanRuntime || { status: 'idle' };
    renderAll();
  }

  // ---------- Export Download ----------

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExport(format) {
    els.exportMenu.classList.add('hidden');
    const list = getFilteredList();
    if (list.length === 0) {
      showToast('当前列表为空，暂无可导出的数据');
      return;
    }
    const handle = uiState.accountState?.handle || 'x_account';
    const dateStr = new Date().toISOString().slice(0, 10);
    const tabLabels = {
      unfollowed: '待回关蓝朋友',
      new: '新增未回关蓝朋友',
      followed: '已回关蓝朋友',
      ignored: '已忽略名单',
    };
    const label = tabLabels[uiState.activeTab] || '未回关蓝朋友';

    if (format === 'csv') {
      downloadFile(exportToCsv(list), `x_blue_unfollowed_${handle}_${dateStr}.csv`, 'text/csv;charset=utf-8');
      showToast(`已导出 ${list.length} 条记录为 CSV`);
    } else if (format === 'md') {
      downloadFile(exportToMarkdown(uiState.accountState, list, label), `x_blue_unfollowed_${handle}_${dateStr}.md`, 'text/markdown;charset=utf-8');
      showToast(`已导出 ${list.length} 条记录为 Markdown`);
    } else if (format === 'json') {
      downloadFile(exportToJson(uiState.accountState, list), `x_blue_unfollowed_${handle}_${dateStr}.json`, 'application/json;charset=utf-8');
      showToast(`已导出 ${list.length} 条记录为 JSON`);
    }
  }

  // ---------- Event Bindings ----------

  function bindEvents() {
    // Account chip -> inline manual handle editor
    els.accountChipBtn.addEventListener('click', () => {
      els.handleInput.value = uiState.accountState?.handle || uiState.activeAccount || '';
      els.accountEditor.classList.toggle('hidden');
      if (!els.accountEditor.classList.contains('hidden')) {
        els.handleInput.focus();
      }
    });

    els.cancelHandleBtn.addEventListener('click', () => {
      els.accountEditor.classList.add('hidden');
    });

    const saveHandle = async () => {
      const clean = normalizeHandle(els.handleInput.value);
      if (!clean) {
        showToast('请输入有效的 X 用户名');
        return;
      }
      await sendMsg(MSG.UPDATE_SETTINGS, { switchAccount: clean });
      els.accountEditor.classList.add('hidden');
      showToast(`已切换到 @${clean}`);
    };

    els.saveHandleBtn.addEventListener('click', saveHandle);
    els.handleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveHandle();
      if (e.key === 'Escape') els.accountEditor.classList.add('hidden');
    });

    // Re-detect handle from active X tab
    els.detectBtn.addEventListener('click', async () => {
      const res = await sendMsg(MSG.DETECT_CURRENT_USER);
      if (res?.data) applySnapshot(res.data);
      if (res?.detected?.handle) {
        showToast(`已识别登录账号 @${res.detected.handle}`);
      } else {
        showToast('未检测到已打开的 X 登录页，可点击账号栏手动输入');
      }
    });

    // Mode toggle
    els.modeQuickBtn.addEventListener('click', async () => {
      uiState.settings.scanMode = 'quick';
      renderCockpit();
      await sendMsg(MSG.UPDATE_SETTINGS, { scanMode: 'quick' });
    });

    els.modeFullBtn.addEventListener('click', async () => {
      uiState.settings.scanMode = 'full';
      renderCockpit();
      await sendMsg(MSG.UPDATE_SETTINGS, { scanMode: 'full' });
    });

    // Start scan
    els.startScanBtn.addEventListener('click', async () => {
      const res = await sendMsg(MSG.START_SCAN, {
        targetHandle: uiState.accountState?.handle || uiState.activeAccount || '',
        scanMode: uiState.settings.scanMode,
        scanSource: uiState.settings.scanSource,
        quickLimit: uiState.settings.quickLimit,
        speedPreset: uiState.settings.speedPreset,
        onlyBlueBadge: uiState.settings.onlyBlueBadge,
      });
      if (!res?.ok && res?.error) {
        showToast(res.error, 3200);
      }
    });

    // Pause / Resume & Stop
    els.pauseResumeBtn.addEventListener('click', async () => {
      const st = uiState.scanRuntime?.status;
      if (st === 'paused' || st === 'rate_limited') {
        await sendMsg(MSG.RESUME_SCAN);
      } else {
        await sendMsg(MSG.PAUSE_SCAN);
      }
    });

    els.stopSaveBtn.addEventListener('click', async () => {
      await sendMsg(MSG.STOP_SCAN, { savePartial: true });
      showToast('正在保存已扫描的蓝朋友结果…');
    });

    els.dismissErrorBtn.addEventListener('click', () => {
      uiState.scanRuntime.errorMessage = '';
      if (uiState.scanRuntime.status === 'error') {
        uiState.scanRuntime.status = 'idle';
      }
      renderCockpit();
    });

    // Main Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        uiState.activeTab = btn.dataset.tab;
        renderList();
      });
    });

    // Filter chips
    els.filterChips.addEventListener('click', (e) => {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      els.filterChips.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      uiState.activeFilter = chip.dataset.filter;
      renderList();
    });

    // Search
    els.searchInput.addEventListener('input', () => {
      uiState.searchQuery = els.searchInput.value;
      els.clearSearchBtn.classList.toggle('hidden', !uiState.searchQuery);
      renderList();
    });
    els.clearSearchBtn.addEventListener('click', () => {
      els.searchInput.value = '';
      uiState.searchQuery = '';
      els.clearSearchBtn.classList.add('hidden');
      renderList();
    });

    // Avatar load error fallback (MV3 CSP compliant: no inline onerror)
    els.userList.addEventListener(
      'error',
      (e) => {
        if (e.target && e.target.tagName === 'IMG') {
          const wrap = e.target.closest('.avatar-wrap');
          e.target.remove();
          if (wrap && !wrap.textContent.trim()) {
            wrap.textContent = wrap.dataset.initials || '?';
          }
        }
      },
      true
    );

    // Card actions delegation
    els.userList.addEventListener('click', async (e) => {
      const trigger = e.target.closest('[data-act]');
      if (!trigger) return;
      const act = trigger.dataset.act;
      const handle = trigger.dataset.handle;
      if (!handle) return;

      if (act === 'profile') {
        const forceNewTab = e.metaKey || e.ctrlKey || uiState.settings.openInCurrentTab === false;
        await sendMsg(MSG.OPEN_PROFILE, { handle, newTab: forceNewTab });
      } else if (act === 'follow-intent') {
        await sendMsg(MSG.OPEN_FOLLOW_INTENT, { handle });
      } else if (act === 'mark-followed') {
        await sendMsg(MSG.MARK_FOLLOWED, { handle, isFollowing: true });
        showToast(`已将 @${handle} 标记为已回关 ✓`);
      } else if (act === 'unmark-followed') {
        await sendMsg(MSG.MARK_FOLLOWED, { handle, isFollowing: false });
        showToast(`已将 @${handle} 移回待回关`);
      } else if (act === 'ignore') {
        await sendMsg(MSG.TOGGLE_IGNORE, { handle });
        showToast(`已忽略 @${handle}（可在「已忽略」恢复）`);
      } else if (act === 'unignore') {
        await sendMsg(MSG.TOGGLE_IGNORE, { handle });
        showToast(`已将 @${handle} 恢复到待回关`);
      }
    });

    // Export dropdown
    els.exportMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      els.exportMenu.classList.toggle('hidden');
    });
    els.exportMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-export]');
      if (btn) handleExport(btn.dataset.export);
    });
    document.addEventListener('click', () => {
      els.exportMenu.classList.add('hidden');
    });

    // Settings drawer
    const openDrawer = () => {
      syncSettingsDrawerInputs();
      els.settingsDrawer.classList.remove('hidden');
      els.settingsDrawer.setAttribute('aria-hidden', 'false');
    };
    const closeDrawer = () => {
      els.settingsDrawer.classList.add('hidden');
      els.settingsDrawer.setAttribute('aria-hidden', 'true');
    };
    els.settingsBtn.addEventListener('click', openDrawer);
    els.closeSettingsBtn.addEventListener('click', closeDrawer);
    els.drawerBackdrop.addEventListener('click', closeDrawer);

    document.querySelectorAll('input[name="scanSource"]').forEach((radio) => {
      radio.addEventListener('change', async () => {
        if (radio.checked) {
          await sendMsg(MSG.UPDATE_SETTINGS, { scanSource: radio.value });
        }
      });
    });

    els.speedSelect.addEventListener('change', async () => {
      const preset = SPEED_PRESETS[els.speedSelect.value] || SPEED_PRESETS.balanced;
      els.speedHint.textContent = preset.desc;
      await sendMsg(MSG.UPDATE_SETTINGS, { speedPreset: els.speedSelect.value });
    });

    els.quickLimitSelect.addEventListener('change', async () => {
      await sendMsg(MSG.UPDATE_SETTINGS, { quickLimit: Number(els.quickLimitSelect.value) || 150 });
    });

    els.openInCurrentTabToggle.addEventListener('change', async () => {
      await sendMsg(MSG.UPDATE_SETTINGS, { openInCurrentTab: els.openInCurrentTabToggle.checked });
    });

    els.onlyBlueBadgeToggle.addEventListener('change', async () => {
      await sendMsg(MSG.UPDATE_SETTINGS, { onlyBlueBadge: els.onlyBlueBadgeToggle.checked });
    });

    els.showPageButtonToggle.addEventListener('change', async () => {
      await sendMsg(MSG.UPDATE_SETTINGS, { showPageButton: els.showPageButtonToggle.checked });
    });

    els.clearDataBtn.addEventListener('click', async () => {
      const handle = uiState.accountState?.handle || uiState.activeAccount || '当前账号';
      if (!confirm(`确定要清空 @${handle} 的历史扫描结果和忽略名单吗？`)) return;
      await sendMsg(MSG.CLEAR_ACCOUNT_DATA);
      closeDrawer();
      showToast('已清空当前账号本地记录');
    });
  }

  // ---------- Background Push Updates ----------

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || !message.type) return;

    if (message.type === MSG.STATE_UPDATED && message.payload) {
      applySnapshot(message.payload);
    } else if (message.type === MSG.SCAN_EVENT && message.payload) {
      if (message.payload.kind === 'progress' || message.payload.kind === 'rate_limited') {
        uiState.scanRuntime = message.payload.runtime || uiState.scanRuntime;
        renderCockpit();
        renderList();
      } else if (message.payload.kind === 'complete') {
        const s = message.payload.summary || {};
        showToast(
          `检测完成：共扫 ${s.totalScanned || 0} 位，发现 ${s.unfollowedCount || 0} 位未回关蓝朋友`,
          3400
        );
      }
    }
  });

  // ---------- Init ----------

  async function init() {
    bindEvents();
    const res = await sendMsg(MSG.GET_STATE);
    if (res?.ok && res.data) {
      applySnapshot(res.data);
    }
    // Proactively detect logged-in user if not yet set
    if (!uiState.activeAccount) {
      const det = await sendMsg(MSG.DETECT_CURRENT_USER);
      if (det?.ok && det.data) {
        applySnapshot(det.data);
      }
    }
  }

  init();
})();
