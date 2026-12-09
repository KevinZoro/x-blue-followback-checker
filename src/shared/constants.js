(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  XBF.VERSION = '2.1.0';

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
    FOLLOW_USER: 'XBF_FOLLOW_USER',
    START_BATCH_FOLLOW: 'XBF_START_BATCH_FOLLOW',
    PAUSE_BATCH_FOLLOW: 'XBF_PAUSE_BATCH_FOLLOW',
    RESUME_BATCH_FOLLOW: 'XBF_RESUME_BATCH_FOLLOW',
    STOP_BATCH_FOLLOW: 'XBF_STOP_BATCH_FOLLOW',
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
    CS_FOLLOW_ACTION: 'XBF_CS_FOLLOW_ACTION',

    // Content Script -> Background
    CS_SCAN_PROGRESS: 'XBF_CS_SCAN_PROGRESS',
    CS_SCAN_COMPLETE: 'XBF_CS_SCAN_COMPLETE',
    CS_SCAN_ERROR: 'XBF_CS_SCAN_ERROR',
    CS_SCAN_RATE_LIMITED: 'XBF_CS_SCAN_RATE_LIMITED',
    CS_NEED_CAPTURE_NAV: 'XBF_CS_NEED_CAPTURE_NAV',
    CS_FOLLOW_STATE_CHANGED: 'XBF_CS_FOLLOW_STATE_CHANGED',
    CS_DETECTED_ACCOUNT: 'XBF_CS_DETECTED_ACCOUNT',

    // Background -> Sidepanel broadcast
    STATE_UPDATED: 'XBF_STATE_UPDATED',
    SCAN_EVENT: 'XBF_SCAN_EVENT',
    BATCH_EVENT: 'XBF_BATCH_EVENT',
  };

  XBF.BATCH_SPEED_PRESETS = {
    balanced: {
      id: 'balanced',
      label: '稳健节奏（推荐 · 2.5–4.5s/人）',
      minDelayMs: 2500,
      maxDelayMs: 4500,
    },
    conservative: {
      id: 'conservative',
      label: '超保守节奏（4.0–7.0s/人）',
      minDelayMs: 4000,
      maxDelayMs: 7000,
    },
  };

  XBF.SPEED_PRESETS = {
    fast: {
      id: 'fast',
      label: '快速模式',
      desc: '极速静默拉取（0.4–0.7s/页），滚屏兜底 0.5–0.8s',
      apiMinDelayMs: 400,
      apiMaxDelayMs: 700,
      minDelayMs: 500,
      maxDelayMs: 820,
      scrollFactor: 0.9,
      maxStagnantRounds: 6,
    },
    balanced: {
      id: 'balanced',
      label: '稳健模式（推荐）',
      desc: '静默分页（0.7–1.1s/页），兼顾速度与防限流',
      apiMinDelayMs: 700,
      apiMaxDelayMs: 1150,
      minDelayMs: 900,
      maxDelayMs: 1350,
      scrollFactor: 0.82,
      maxStagnantRounds: 7,
    },
    safe: {
      id: 'safe',
      label: '保守模式',
      desc: '慢速静默（1.3–2.0s/页），适合数千蓝V深度全量扫描',
      apiMinDelayMs: 1300,
      apiMaxDelayMs: 2000,
      minDelayMs: 1500,
      maxDelayMs: 2200,
      scrollFactor: 0.72,
      maxStagnantRounds: 8,
    },
  };

  XBF.DEFAULT_SETTINGS = {
    speedPreset: 'balanced',
    batchSpeed: 'balanced', // 'balanced' (2.5-4.5s) | 'conservative' (4-7s)
    scanSource: 'verified_followers', // 'verified_followers' | 'followers'
    scanMode: 'quick', // 'quick' | 'full'
    scanEngine: 'auto', // 'auto' (silent API + DOM fallback) | 'dom'
    quickLimit: 150,
    sortBy: 'recent', // 'recent' | 'followers_desc' | 'followers_asc'
    openInCurrentTab: true, // click profile opens in active X tab beside SidePanel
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

  XBF.formatCompactNumber = function formatCompactNumber(num) {
    const n = Number(num);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
    if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(Math.floor(n));
  };

  XBF.createEmptyAccountState = function createEmptyAccountState(handle) {
    const clean = XBF.normalizeHandle(handle);
    return {
      handle: clean,
      handleLower: clean.toLowerCase(),
      lastScanAt: null,
      lastScanSource: 'verified_followers',
      lastScanMode: 'quick',
      lastScanEngine: 'api',
      totalScanned: 0,
      mutualCount: 0,
      pendingCount: 0,
      unfollowedCount: 0,
      unfollowedUsers: [],
      previousUnfollowedHandles: [],
      ignoredMap: {},
      followedBackMap: {},
      history: [],
    };
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
