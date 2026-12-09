(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  XBF.VERSION = '1.0.0';

  XBF.STORAGE_KEYS = {
    ACCOUNT_STATE: 'xbf_account_state_v1', // map: handleLower -> AccountSnapshot
    ACTIVE_ACCOUNT: 'xbf_active_account_v1', // string: handleLower
    SETTINGS: 'xbf_settings_v1',
    SCAN_RUNTIME: 'xbf_scan_runtime_v1',
  };

  XBF.MSG = {
    // Sidepanel -> Background
    GET_STATE: 'XBF_GET_STATE',
    START_SCAN: 'XBF_START_SCAN',
    PAUSE_SCAN: 'XBF_PAUSE_SCAN',
    RESUME_SCAN: 'XBF_RESUME_SCAN',
    STOP_SCAN: 'XBF_STOP_SCAN',
    OPEN_PROFILE: 'XBF_OPEN_PROFILE',
    OPEN_FOLLOW_INTENT: 'XBF_OPEN_FOLLOW_INTENT',
    TOGGLE_IGNORE: 'XBF_TOGGLE_IGNORE',
    MARK_FOLLOWED: 'XBF_MARK_FOLLOWED',
    UPDATE_SETTINGS: 'XBF_UPDATE_SETTINGS',
    CLEAR_ACCOUNT_DATA: 'XBF_CLEAR_ACCOUNT_DATA',
    DETECT_CURRENT_USER: 'XBF_DETECT_CURRENT_USER',
    OPEN_SIDEPANEL: 'XBF_OPEN_SIDEPANEL',

    // Background -> Content Script
    CS_PING: 'XBF_CS_PING',
    CS_GET_PAGE_INFO: 'XBF_CS_GET_PAGE_INFO',
    CS_BEGIN_SCAN: 'XBF_CS_BEGIN_SCAN',
    CS_PAUSE_SCAN: 'XBF_CS_PAUSE_SCAN',
    CS_RESUME_SCAN: 'XBF_CS_RESUME_SCAN',
    CS_STOP_SCAN: 'XBF_CS_STOP_SCAN',

    // Content Script -> Background
    CS_SCAN_PROGRESS: 'XBF_CS_SCAN_PROGRESS',
    CS_SCAN_COMPLETE: 'XBF_CS_SCAN_COMPLETE',
    CS_SCAN_ERROR: 'XBF_CS_SCAN_ERROR',
    CS_SCAN_RATE_LIMITED: 'XBF_CS_SCAN_RATE_LIMITED',
    CS_FOLLOW_STATE_CHANGED: 'XBF_CS_FOLLOW_STATE_CHANGED',
    CS_DETECTED_ACCOUNT: 'XBF_CS_DETECTED_ACCOUNT',

    // Background -> Sidepanel broadcast
    STATE_UPDATED: 'XBF_STATE_UPDATED',
    SCAN_EVENT: 'XBF_SCAN_EVENT',
  };

  XBF.SPEED_PRESETS = {
    fast: {
      id: 'fast',
      label: '快速模式',
      desc: '0.5–0.8s 滚动间隔，适合几百粉快速扫描',
      minDelayMs: 500,
      maxDelayMs: 820,
      scrollFactor: 0.9,
      maxStagnantRounds: 6,
    },
    balanced: {
      id: 'balanced',
      label: '稳健模式（推荐）',
      desc: '0.9–1.3s 随机间隔，模拟真人浏览，稳定防限流',
      minDelayMs: 900,
      maxDelayMs: 1350,
      scrollFactor: 0.82,
      maxStagnantRounds: 7,
    },
    safe: {
      id: 'safe',
      label: '保守模式',
      desc: '1.5–2.2s 慢速间隔，适合数千蓝V深度全量扫描',
      minDelayMs: 1500,
      maxDelayMs: 2200,
      scrollFactor: 0.72,
      maxStagnantRounds: 8,
    },
  };

  XBF.DEFAULT_SETTINGS = {
    speedPreset: 'balanced',
    scanSource: 'verified_followers', // 'verified_followers' | 'followers'
    scanMode: 'quick', // 'quick' | 'full'
    quickLimit: 150,
    openInCurrentTab: true, // click card navigates active X tab so SidePanel stays beside it
    showPageButton: true,
    onlyBlueBadge: false, // false = all verified (blue/gold/gray/hidden); true = blue only
  };

  XBF.FOLLOW_BACK_KEYWORDS = [
    '互关',
    '必回',
    '回关',
    '有关必回',
    '关必回',
    '蓝v互',
    '蓝朋友',
    '互粉',
    '互浇',
    'follow back',
    'followback',
    'f4f',
    'fb',
    'mutual',
  ];

  XBF.hasFollowBackIntent = function hasFollowBackIntent(name, bio) {
    const text = `${name || ''} ${bio || ''}`.toLowerCase();
    return XBF.FOLLOW_BACK_KEYWORDS.some((kw) => text.includes(kw));
  };

  XBF.normalizeHandle = function normalizeHandle(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/^@+/, '').replace(/\/.*$/, '').trim();
  };

  XBF.createEmptyAccountState = function createEmptyAccountState(handle) {
    const clean = XBF.normalizeHandle(handle);
    return {
      handle: clean,
      handleLower: clean.toLowerCase(),
      lastScanAt: null,
      lastScanSource: 'verified_followers',
      lastScanMode: 'quick',
      totalScanned: 0,
      mutualCount: 0,
      pendingCount: 0,
      unfollowedCount: 0,
      // Array of UserRecord objects in scan order (newest follower first)
      unfollowedUsers: [],
      // handles (lowercase) from previous scan so we can tag NEW unfollowed blue friends
      previousUnfollowedHandles: [],
      // handles (lowercase) that were manually ignored by user -> { [handleLower]: { ignoredAt, user } }
      ignoredMap: {},
      // handles (lowercase) that user followed back since last scan -> { [handleLower]: { followedAt, user } }
      followedBackMap: {},
      // Scan history summary (last 10 runs)
      history: [],
    };
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
