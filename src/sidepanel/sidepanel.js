(function () {
  'use strict';

  const {
    MSG,
    SPEED_PRESETS,
    DEFAULT_SETTINGS,
    normalizeHandle,
    formatTimestamp,
    formatCompactNumber,
    exportToCsv,
    exportToMarkdown,
    exportToJson,
  } = window.XBF;

  const uiState = {
    activeAccount: '',
    accountState: null,
    settings: { ...DEFAULT_SETTINGS },
    scanRuntime: { status: 'idle' },
    batchRuntime: { status: 'idle' },
    activeTab: 'unfollowed', // unfollowed | new | followed | ignored
    activeFilter: 'all', // all | blue | org | intent
    searchQuery: '',
    selectedHandles: new Set(),
    pendingFollowHandles: new Set(),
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
    sortSelect: document.getElementById('sortSelect'),
    batchToolbar: document.getElementById('batchToolbar'),
    selectAllCheckbox: document.getElementById('selectAllCheckbox'),
    selectAllLabel: document.getElementById('selectAllLabel'),
    selectTop20Btn: document.getElementById('selectTop20Btn'),
    startBatchFollowBtn: document.getElementById('startBatchFollowBtn'),
    selectedCountNum: document.getElementById('selectedCountNum'),
    batchConsole: document.getElementById('batchConsole'),
    batchDot: document.getElementById('batchDot'),
    batchStatusText: document.getElementById('batchStatusText'),
    batchProgressBar: document.getElementById('batchProgressBar'),
    batchMetaText: document.getElementById('batchMetaText'),
    batchPauseResumeBtn: document.getElementById('batchPauseResumeBtn'),
    batchStopBtn: document.getElementById('batchStopBtn'),
    userList: document.getElementById('userList'),
    emptyState: document.getElementById('emptyState'),

    settingsDrawer: document.getElementById('settingsDrawer'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    speedSelect: document.getElementById('speedSelect'),
    speedHint: document.getElementById('speedHint'),
    batchSpeedSelect: document.getElementById('batchSpeedSelect'),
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
    }, durationMs || 2500);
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

    if (uiState.activeFilter === 'blue') {
      list = list.filter((u) => u.badgeType === 'blue');
    } else if (uiState.activeFilter === 'org') {
      list = list.filter((u) => u.badgeType === 'gold' || u.badgeType === 'gray');
    } else if (uiState.activeFilter === 'intent') {
      list = list.filter((u) => Boolean(u.hasFollowBackIntent));
    }

    const q = uiState.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((u) => {
        const hay = `${u.name || ''} @${u.handle || ''} ${u.bio || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const sortBy = uiState.settings.sortBy || 'recent';
    if (sortBy === 'followers_desc') {
      list = [...list].sort((a, b) => (b.followersCount ?? -1) - (a.followersCount ?? -1));
    } else if (sortBy === 'followers_asc') {
      list = [...list].sort((a, b) => {
        const av = a.followersCount == null ? Number.MAX_SAFE_INTEGER : a.followersCount;
        const bv = b.followersCount == null ? Number.MAX_SAFE_INTEGER : b.followersCount;
        return av - bv;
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

    els.tabCountUnfollowed.textContent = String(unfollowed.length);
    els.tabCountNew.textContent = String(newlyAdded.length);
    els.tabCountFollowed.textContent = String(followed.length);
    els.tabCountIgnored.textContent = String(ignored.length);

    const mode = uiState.settings.scanMode || 'quick';
    els.modeQuickBtn.classList.toggle('active', mode === 'quick');
    els.modeFullBtn.classList.toggle('active', mode === 'full');
    els.quickLimitBadge.textContent = String(uiState.settings.quickLimit || 150);
    els.sortSelect.value = uiState.settings.sortBy || 'recent';

    const engineBadge = uiState.settings.scanEngine === 'dom' ? '页面滚屏' : '静默极速';
    const srcBadge = uiState.settings.scanSource === 'followers' ? '全部粉丝' : '蓝V粉丝';
    els.sourceTag.textContent = `${engineBadge} · ${srcBadge}`;

    if (acc?.lastScanAt) {
      const modeName = acc.lastScanMode === 'full' ? '全量' : '快速';
      els.lastScanMeta.textContent = `上次${modeName}检测：${formatTimestamp(acc.lastScanAt)}`;
      els.startScanLabel.textContent = '重新检测未回关蓝朋友';
    } else {
      els.lastScanMeta.textContent = '零滚屏后台静默拉取 · 纯本地运行';
      els.startScanLabel.textContent = '开始检测未回关蓝朋友';
    }

    els.idleControls.classList.toggle('hidden', isScanning);
    els.activeScanConsole.classList.toggle('hidden', !isScanning);

    if (isScanning) {
      const isPaused = rt.status === 'paused' || rt.status === 'rate_limited';
      const isApi = rt.engine !== 'dom';
      els.consoleRadarDot.classList.toggle('paused', isPaused);

      if (rt.status === 'navigating') {
        els.consoleStatusText.textContent = isApi
          ? `首次捕获 @${rt.accountHandle} 接口模板（无需滚屏）…`
          : `正在打开 @${rt.accountHandle} 的粉丝列表…`;
      } else if (rt.status === 'waiting') {
        els.consoleStatusText.textContent = isApi ? '正在初始化静默极速拉取…' : '等待 X 列表渲染…';
      } else if (rt.status === 'rate_limited') {
        els.consoleStatusText.textContent = '遇到 X 限流已暂停，请等待约 30 秒后继续';
      } else if (rt.status === 'paused') {
        els.consoleStatusText.textContent = '扫描已暂停';
      } else {
        const prefix = isApi ? '零滚屏静默拉取中' : '页面滚屏扫描中';
        els.consoleStatusText.textContent =
          rt.mode === 'quick'
            ? `${prefix}（目标最近 ${rt.quickLimit || 150} 位）…`
            : `${prefix}（全量扫描）…`;
      }

      if (rt.mode === 'quick' && rt.quickLimit > 0 && rt.status === 'running') {
        const pct = Math.min(98, Math.max(8, Math.round(((rt.totalScanned || 0) / rt.quickLimit) * 100)));
        els.consoleProgressBar.classList.remove('indeterminate');
        els.consoleProgressBar.style.width = `${pct}%`;
      } else {
        els.consoleProgressBar.classList.add('indeterminate');
        els.consoleProgressBar.style.width = '';
      }

      els.consoleStatsText.textContent = `已扫 ${rt.totalScanned || 0} · 已互关 ${rt.mutualCount || 0} · 发现 ${rt.unfollowedCount || 0} 位未回关`;
      els.pauseResumeBtn.textContent = isPaused ? '继续扫描' : '暂停';
    }

    if ((rt.status === 'error' || rt.status === 'rate_limited') && rt.errorMessage) {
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

    const followersPill =
      user.followersCount != null
        ? `<span class="stat-pill" title="粉丝 ${user.followersCount} / 关注 ${user.followingCount ?? '—'}">${formatCompactNumber(user.followersCount)} 粉</span>`
        : '';

    const handleLower = (user.handleLower || user.handle || '').toLowerCase();
    const isBusy = uiState.pendingFollowHandles.has(handleLower);
    const isSelectable = uiState.activeTab === 'unfollowed' || uiState.activeTab === 'new';
    const isChecked = isSelectable && uiState.selectedHandles.has(handleLower);
    const batchRunning = ['running', 'paused'].includes(uiState.batchRuntime?.status);
    const uidAttr = escapeHtml(user.userId || '');
    const handleAttr = escapeHtml(user.handle);

    let actionButtons = '';
    if (uiState.activeTab === 'ignored') {
      actionButtons = `
        <button type="button" class="act-btn" data-act="profile" data-handle="${handleAttr}">看主页</button>
        <button type="button" class="act-btn primary" data-act="unignore" data-handle="${handleAttr}">恢复到待回关</button>
      `;
    } else if (uiState.activeTab === 'followed') {
      actionButtons = `
        <button type="button" class="act-btn" data-act="profile" data-handle="${handleAttr}">看主页</button>
        <button type="button" class="act-btn subtle" data-act="unfollow-direct" data-handle="${handleAttr}" data-uid="${uidAttr}" ${isBusy ? 'disabled' : ''}>
          ${isBusy ? '<span class="btn-spinner"></span>处理中' : '取消关注'}
        </button>
      `;
    } else {
      actionButtons = `
        <button type="button" class="act-btn primary" data-act="follow-direct" data-handle="${handleAttr}" data-uid="${uidAttr}" ${isBusy || batchRunning ? 'disabled' : ''} title="原地静默回关，不跳页、不弹窗">
          ${isBusy ? '<span class="btn-spinner"></span>回关中…' : '一键回关'}
        </button>
        <button type="button" class="act-btn" data-act="profile" data-handle="${handleAttr}" title="在左侧 X 页面打开主页查看推文">看主页</button>
        <button type="button" class="act-btn subtle" data-act="ignore" data-handle="${handleAttr}" title="暂不回关，移入忽略名单">忽略</button>
      `;
    }

    const delayMs = Math.min(index * 15, 180);

    return `
      <article class="user-card ${isChecked ? 'selected' : ''}" style="animation-delay:${delayMs}ms" data-handle="${handleAttr}">
        <div class="card-top">
          ${
            isSelectable
              ? `<div class="card-check-wrap"><input type="checkbox" class="card-checkbox" data-select-handle="${handleAttr}" ${isChecked ? 'checked' : ''} ${batchRunning ? 'disabled' : ''} aria-label="勾选 @${handleAttr}" /></div>`
              : ''
          }
          <div class="avatar-wrap" data-act="profile" data-handle="${handleAttr}" data-initials="${initials}">${avatarHtml}</div>
          <div class="user-main">
            <div class="name-line">
              <span class="display-name" data-act="profile" data-handle="${handleAttr}">${escapeHtml(user.name || user.handle)}</span>
              ${getVerifiedSvgHtml(user.badgeType)}
              ${tags.join('')}
            </div>
            <div class="handle-line">
              <span class="handle-text">@${handleAttr}</span>
              ${followersPill}
            </div>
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
        <div class="empty-title">准备就绪，零滚屏排查漏回蓝朋友</div>
        <div class="empty-desc">点击上方「开始检测未回关蓝朋友」，插件会在后台静默拉取你的蓝V粉丝并列出未回关名单，支持在侧边栏原地一键回关。</div>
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
        <div class="empty-desc">点击卡片上的「一键回关」或在 X 页面关注蓝朋友后，都会实时记录在这里。</div>
      `;
    } else {
      els.emptyState.innerHTML = `
        <div class="empty-icon">🗂️</div>
        <div class="empty-title">忽略名单为空</div>
        <div class="empty-desc">不想回关的广告号或不感兴趣账号可点击「忽略」，下次扫描不再打扰。</div>
      `;
    }
  }

  function renderBatchControls(filteredList) {
    const bt = uiState.batchRuntime || { status: 'idle' };
    const isBatchActive = ['running', 'paused', 'rate_limited'].includes(bt.status);
    const isSelectableTab = uiState.activeTab === 'unfollowed' || uiState.activeTab === 'new';

    // Prune selected handles that are no longer in the current actionable list
    const validHandles = new Set(
      (filteredList || []).map((u) => (u.handleLower || u.handle || '').toLowerCase())
    );
    for (const h of Array.from(uiState.selectedHandles)) {
      if (!validHandles.has(h)) {
        uiState.selectedHandles.delete(h);
      }
    }

    // Batch toolbar visibility
    const showToolbar = isSelectableTab && filteredList.length > 0 && !isBatchActive;
    els.batchToolbar.classList.toggle('hidden', !showToolbar);

    if (showToolbar) {
      const selCount = uiState.selectedHandles.size;
      const allSelected = selCount > 0 && selCount === filteredList.length;
      els.selectAllCheckbox.checked = allSelected;
      els.selectAllCheckbox.indeterminate = selCount > 0 && selCount < filteredList.length;
      els.selectAllLabel.textContent = `全选 (${filteredList.length})`;
      els.selectedCountNum.textContent = String(selCount);
      els.startBatchFollowBtn.disabled = selCount === 0;
      els.selectTop20Btn.classList.toggle('hidden', filteredList.length <= 20);
    }

    // Batch console visibility
    els.batchConsole.classList.toggle('hidden', !isBatchActive);
    if (isBatchActive) {
      const isPaused = bt.status === 'paused';
      const isRateLimited = bt.status === 'rate_limited';
      els.batchConsole.classList.toggle('warn-box', isRateLimited);
      els.batchDot.classList.toggle('paused', isPaused);
      els.batchDot.classList.toggle('error', isRateLimited);

      const total = Math.max(1, bt.total || 1);
      const pct = Math.min(100, Math.round(((bt.completed || 0) / total) * 100));
      els.batchProgressBar.style.width = `${Math.max(4, pct)}%`;

      if (isRateLimited) {
        els.batchStatusText.textContent = bt.stopReason || '触发 X 风控或频率限制，已自动熔断停止';
        els.batchMetaText.textContent = `已安全完成 ${bt.succeeded || 0} / ${bt.total || 0}`;
        els.batchPauseResumeBtn.classList.add('hidden');
        els.batchStopBtn.textContent = '关闭提示';
      } else if (isPaused) {
        els.batchStatusText.textContent = '批量回关队列已暂停';
        els.batchMetaText.textContent = `已完成 ${bt.completed || 0} / ${bt.total || 0}`;
        els.batchPauseResumeBtn.classList.remove('hidden');
        els.batchPauseResumeBtn.textContent = '继续';
        els.batchStopBtn.textContent = '停止';
      } else {
        const waitHint = bt.nextWaitSec ? ` · 安全间隔 ${bt.nextWaitSec}s` : '';
        els.batchStatusText.textContent = `安全队列回关：@${bt.currentHandle || ''}${waitHint}`;
        els.batchMetaText.textContent = `${bt.completed || 0} / ${bt.total || 0}（成功 ${bt.succeeded || 0}）`;
        els.batchPauseResumeBtn.classList.remove('hidden');
        els.batchPauseResumeBtn.textContent = '暂停';
        els.batchStopBtn.textContent = '停止';
      }
    }
  }

  function renderList() {
    const rt = uiState.scanRuntime || { status: 'idle' };
    const isScanning = ['navigating', 'waiting', 'running', 'paused', 'rate_limited'].includes(rt.status);

    if (isScanning && (!uiState.accountState || !uiState.accountState.lastScanAt) && (rt.previewUsers || []).length > 0 && uiState.activeTab === 'unfollowed') {
      renderBatchControls([]);
      els.emptyState.classList.add('hidden');
      els.userList.innerHTML = rt.previewUsers.map((u, idx) => renderUserCard(u, idx)).join('');
      return;
    }

    const list = getFilteredList();
    renderBatchControls(list);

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
    document.querySelectorAll('input[name="scanEngine"]').forEach((r) => {
      r.checked = r.value === (s.scanEngine || 'auto');
    });
    document.querySelectorAll('input[name="scanSource"]').forEach((r) => {
      r.checked = r.value === (s.scanSource || 'verified_followers');
    });

    els.speedSelect.value = s.speedPreset || 'balanced';
    const preset = SPEED_PRESETS[els.speedSelect.value] || SPEED_PRESETS.balanced;
    els.speedHint.textContent = preset.desc;

    els.batchSpeedSelect.value = s.batchSpeed || 'balanced';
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
    if (data.batchRuntime) {
      uiState.batchRuntime = data.batchRuntime;
    }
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

    els.detectBtn.addEventListener('click', async () => {
      const res = await sendMsg(MSG.DETECT_CURRENT_USER);
      if (res?.data) applySnapshot(res.data);
      if (res?.detected?.handle) {
        showToast(`已识别登录账号 @${res.detected.handle}`);
      } else {
        showToast('未检测到已打开的 X 登录页，可点击账号栏手动输入');
      }
    });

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

    els.startScanBtn.addEventListener('click', async () => {
      const res = await sendMsg(MSG.START_SCAN, {
        targetHandle: uiState.accountState?.handle || uiState.activeAccount || '',
        scanMode: uiState.settings.scanMode,
        scanSource: uiState.settings.scanSource,
        scanEngine: uiState.settings.scanEngine,
        quickLimit: uiState.settings.quickLimit,
        speedPreset: uiState.settings.speedPreset,
        onlyBlueBadge: uiState.settings.onlyBlueBadge,
      });
      if (!res?.ok && res?.error) {
        showToast(res.error, 3200);
      }
    });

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

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        uiState.activeTab = btn.dataset.tab;
        renderList();
      });
    });

    els.filterChips.addEventListener('click', (e) => {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      els.filterChips.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      uiState.activeFilter = chip.dataset.filter;
      renderList();
    });

    els.sortSelect.addEventListener('change', async () => {
      uiState.settings.sortBy = els.sortSelect.value;
      renderList();
      await sendMsg(MSG.UPDATE_SETTINGS, { sortBy: els.sortSelect.value });
    });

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

    // Batch selection controls
    els.selectAllCheckbox.addEventListener('change', () => {
      const list = getFilteredList();
      if (els.selectAllCheckbox.checked) {
        list.forEach((u) => uiState.selectedHandles.add((u.handleLower || u.handle).toLowerCase()));
      } else {
        uiState.selectedHandles.clear();
      }
      renderList();
    });

    els.selectTop20Btn.addEventListener('click', () => {
      const list = getFilteredList();
      uiState.selectedHandles.clear();
      list.slice(0, 20).forEach((u) => {
        uiState.selectedHandles.add((u.handleLower || u.handle).toLowerCase());
      });
      renderList();
      showToast(`已选中前 ${uiState.selectedHandles.size} 位蓝朋友（推荐安全批次）`);
    });

    els.startBatchFollowBtn.addEventListener('click', async () => {
      const list = getFilteredList();
      const selectedItems = list
        .filter((u) => uiState.selectedHandles.has((u.handleLower || u.handle).toLowerCase()))
        .map((u) => ({ handle: u.handle, userId: u.userId || '' }));

      if (selectedItems.length === 0) return;

      if (selectedItems.length > 30) {
        const ok = confirm(
          `你共勾选了 ${selectedItems.length} 位蓝朋友。\n\n为了保护 X 账号不触发短期关注频率限制，建议每批控制在 20–30 人以内（队列会自动按随机慢速间隔逐个回关，遇限流立即熔断）。\n\n确认继续回关这 ${selectedItems.length} 位吗？`
        );
        if (!ok) return;
      }

      uiState.selectedHandles.clear();
      const res = await sendMsg(MSG.START_BATCH_FOLLOW, { items: selectedItems });
      if (!res?.ok) {
        showToast(res?.message || '启动批量回关失败', 3200);
      } else {
        showToast(`已启动安全队列回关（共 ${res.total} 位）`);
      }
    });

    els.batchPauseResumeBtn.addEventListener('click', async () => {
      if (uiState.batchRuntime?.status === 'paused') {
        await sendMsg(MSG.RESUME_BATCH_FOLLOW);
      } else {
        await sendMsg(MSG.PAUSE_BATCH_FOLLOW);
      }
    });

    els.batchStopBtn.addEventListener('click', async () => {
      await sendMsg(MSG.STOP_BATCH_FOLLOW);
      if (uiState.batchRuntime?.status === 'rate_limited') {
        uiState.batchRuntime = { status: 'idle' };
        renderList();
      } else {
        showToast('正在停止批量回关队列…');
      }
    });

    // Card checkbox change delegation
    els.userList.addEventListener('change', (e) => {
      const cb = e.target.closest('.card-checkbox');
      if (!cb) return;
      const h = (cb.dataset.selectHandle || '').toLowerCase();
      if (!h) return;
      if (cb.checked) {
        uiState.selectedHandles.add(h);
      } else {
        uiState.selectedHandles.delete(h);
      }
      const card = cb.closest('.user-card');
      if (card) card.classList.toggle('selected', cb.checked);
      renderBatchControls(getFilteredList());
    });

    // Avatar load error fallback (MV3 CSP compliant)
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
      const userId = trigger.dataset.uid || '';
      if (!handle) return;

      const hl = handle.toLowerCase();

      if (act === 'follow-direct') {
        if (uiState.pendingFollowHandles.has(hl)) return;
        uiState.pendingFollowHandles.add(hl);
        renderList();

        const res = await sendMsg(MSG.FOLLOW_USER, { handle, userId, action: 'follow' });
        uiState.pendingFollowHandles.delete(hl);

        if (res?.ok) {
          showToast(res.pending ? `已向 @${handle} 发送关注请求` : `已原地回关 @${handle} ✓`);
        } else if (res?.rateLimited) {
          showToast(res.message || '操作过快，请稍后再试', 3400);
          renderList();
        } else {
          showToast(res?.message || `原地回关受限，已为你打开 @${handle} 主页`, 3400);
          if (res?.fallbackSuggested) {
            await sendMsg(MSG.OPEN_PROFILE, { handle, newTab: uiState.settings.openInCurrentTab === false });
          }
          renderList();
        }
      } else if (act === 'unfollow-direct') {
        if (uiState.pendingFollowHandles.has(hl)) return;
        uiState.pendingFollowHandles.add(hl);
        renderList();

        const res = await sendMsg(MSG.FOLLOW_USER, { handle, userId, action: 'unfollow' });
        uiState.pendingFollowHandles.delete(hl);

        if (res?.ok) {
          showToast(`已取消关注 @${handle} 并移回待回关`);
        } else {
          showToast(res?.message || '取消关注失败', 3000);
          renderList();
        }
      } else if (act === 'profile') {
        const forceNewTab = e.metaKey || e.ctrlKey || uiState.settings.openInCurrentTab === false;
        await sendMsg(MSG.OPEN_PROFILE, { handle, newTab: forceNewTab });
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

    document.querySelectorAll('input[name="scanEngine"]').forEach((radio) => {
      radio.addEventListener('change', async () => {
        if (radio.checked) {
          await sendMsg(MSG.UPDATE_SETTINGS, { scanEngine: radio.value });
        }
      });
    });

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

    els.batchSpeedSelect.addEventListener('change', async () => {
      await sendMsg(MSG.UPDATE_SETTINGS, { batchSpeed: els.batchSpeedSelect.value });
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
        const via = s.scanEngine === 'dom' ? '滚屏模式' : '静默极速';
        showToast(
          `检测完成（${via}）：共扫 ${s.totalScanned || 0} 位，发现 ${s.unfollowedCount || 0} 位未回关蓝朋友`,
          3400
        );
      }
    } else if (message.type === MSG.BATCH_EVENT && message.payload) {
      if (message.payload.kind === 'progress' || message.payload.kind === 'circuit_break') {
        uiState.batchRuntime = message.payload.runtime || uiState.batchRuntime;
        renderList();
        if (message.payload.kind === 'circuit_break') {
          showToast(message.payload.reason || '触发 X 限流，批量队列已自动熔断停止', 4200);
        }
      } else if (message.payload.kind === 'complete') {
        uiState.batchRuntime = { status: 'idle' };
        const s = message.payload.summary || {};
        const prefix = s.stopped ? '已停止批量回关' : '批量回关完成';
        showToast(`${prefix}：成功回关 ${s.succeeded || 0} 位蓝朋友 ✓`, 3500);
        renderList();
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
    if (!uiState.activeAccount) {
      const det = await sendMsg(MSG.DETECT_CURRENT_USER);
      if (det?.ok && det.data) {
        applySnapshot(det.data);
      }
    }
  }

  init();
})();
