'use strict';

importScripts('/src/shared/constants.js', '/src/shared/state-merger.js');

const {
  STORAGE_KEYS,
  MSG,
  DEFAULT_SETTINGS,
  BATCH_SPEED_PRESETS,
  StateMerger,
  normalizeHandle,
  createEmptyAccountState,
} = globalThis.XBF;

let scanRuntime = {
  status: 'idle', // idle | navigating | waiting | running | paused | rate_limited | error
  engine: 'api', // api | dom
  tabId: null,
  accountHandle: '',
  mode: 'quick',
  source: 'verified_followers',
  quickLimit: 150,
  totalScanned: 0,
  mutualCount: 0,
  pendingCount: 0,
  unfollowedCount: 0,
  previewUsers: [],
  errorMessage: '',
};

let batchRuntime = {
  status: 'idle', // idle | running | paused | rate_limited
  total: 0,
  completed: 0,
  succeeded: 0,
  failed: 0,
  currentHandle: '',
  nextWaitSec: 0,
  stopReason: '',
};

let batchCancelFlag = false;
let batchPauseFlag = false;
let batchLoopRunning = false;
let lastScanConfig = null;

if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

// ---------- Storage Helpers ----------

async function loadAllData() {
  const raw = await chrome.storage.local.get([
    STORAGE_KEYS.ACCOUNT_STATE,
    STORAGE_KEYS.ACTIVE_ACCOUNT,
    STORAGE_KEYS.SETTINGS,
  ]);
  return {
    accountsMap: raw[STORAGE_KEYS.ACCOUNT_STATE] || {},
    activeAccount: raw[STORAGE_KEYS.ACTIVE_ACCOUNT] || '',
    settings: { ...DEFAULT_SETTINGS, ...(raw[STORAGE_KEYS.SETTINGS] || {}) },
  };
}

async function saveAccountsMap(accountsMap, activeAccount) {
  const payload = { [STORAGE_KEYS.ACCOUNT_STATE]: accountsMap };
  if (typeof activeAccount === 'string') {
    payload[STORAGE_KEYS.ACTIVE_ACCOUNT] = activeAccount;
  }
  await chrome.storage.local.set(payload);
}

async function saveSettings(partial) {
  const { settings } = await loadAllData();
  const next = { ...settings, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

async function updateToolbarBadge(accountsMap, activeAccount) {
  try {
    const account = activeAccount ? accountsMap[activeAccount] : null;
    const count = account ? StateMerger.countActionableUnfollowed(account) : 0;
    if (count > 0) {
      const text = count > 999 ? '999+' : String(count);
      await chrome.action.setBadgeText({ text });
      await chrome.action.setBadgeBackgroundColor({ color: '#1D9BF0' });
      if (chrome.action.setBadgeTextColor) {
        await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
      }
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch (_) {}
}

function broadcastMessage(type, payload) {
  try {
    chrome.runtime.sendMessage({ type, payload }, () => {
      void chrome.runtime.lastError;
    });
  } catch (_) {}
}

async function buildFullStateSnapshot() {
  const { accountsMap, activeAccount, settings } = await loadAllData();
  const accountList = Object.keys(accountsMap).map((key) => ({
    handle: accountsMap[key].handle,
    handleLower: key,
    lastScanAt: accountsMap[key].lastScanAt,
    unfollowedCount: StateMerger.countActionableUnfollowed(accountsMap[key]),
  }));

  const resolvedKey =
    (activeAccount && accountsMap[activeAccount] ? activeAccount : '') ||
    (accountList[0]?.handleLower || '');

  const currentAccount = resolvedKey
    ? accountsMap[resolvedKey]
    : activeAccount
      ? createEmptyAccountState(activeAccount)
      : null;

  return {
    activeAccount: resolvedKey || activeAccount || '',
    accountState: currentAccount,
    accounts: accountList,
    settings,
    scanRuntime,
    batchRuntime,
  };
}

async function broadcastStateUpdate() {
  const snapshot = await buildFullStateSnapshot();
  const { accountsMap, activeAccount } = await loadAllData();
  await updateToolbarBadge(accountsMap, activeAccount || snapshot.activeAccount);
  broadcastMessage(MSG.STATE_UPDATED, snapshot);
}

// ---------- Tab & Content Script Helpers ----------

function isXUrl(url) {
  return typeof url === 'string' && /^https:\/\/(x\.com|twitter\.com)(\/|$)/i.test(url);
}

async function findOrCreateXTab(focusTab) {
  const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTabs[0] && isXUrl(activeTabs[0].url)) {
    return activeTabs[0];
  }

  const xTabs = await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] });
  if (xTabs.length > 0) {
    const tab = xTabs[0];
    if (focusTab) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId != null) {
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
    }
    return tab;
  }

  const created = await chrome.tabs.create({ url: 'https://x.com/home', active: Boolean(focusTab) });
  await waitForTabComplete(created.id, 15000);
  return created;
}

function waitForTabComplete(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };

    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        done();
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(done, timeoutMs || 15000);

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        done();
        return;
      }
      if (tab.status === 'complete') {
        done();
      }
    });
  });
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
      } else {
        resolve(response || null);
      }
    });
  });
}

async function ensureContentScriptReady(tabId) {
  // Always ensure MAIN-world bridge is present (idempotent guard inside page-bridge.js)
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      files: ['src/content/page-bridge.js'],
    });
  } catch (_) {}

  const ping = await sendTabMessage(tabId, { type: MSG.CS_PING });
  if (ping && ping.ok) return true;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        'src/shared/constants.js',
        'src/shared/graphql-parser.js',
        'src/content/dom-parser.js',
        'src/content/hud.js',
        'src/content/scanner.js',
        'src/content/content-main.js',
      ],
    });
    await new Promise((r) => setTimeout(r, 250));
    const retry = await sendTabMessage(tabId, { type: MSG.CS_PING });
    return Boolean(retry && retry.ok);
  } catch (err) {
    console.warn('[XBF] Failed to inject content script:', err);
    return false;
  }
}

async function detectHandleFromActiveXTab() {
  const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
  let targetTab = activeTabs[0] && isXUrl(activeTabs[0].url) ? activeTabs[0] : null;

  if (!targetTab) {
    const xTabs = await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] });
    targetTab = xTabs[0] || null;
  }

  if (!targetTab) return { handle: '', tabId: null, onX: false };

  const ready = await ensureContentScriptReady(targetTab.id);
  if (!ready) return { handle: '', tabId: targetTab.id, onX: true };

  const info = await sendTabMessage(targetTab.id, { type: MSG.CS_GET_PAGE_INFO });
  return {
    handle: info?.loggedInHandle || '',
    pageOwner: info?.pageOwner || '',
    pageType: info?.pageType || 'other',
    tabId: targetTab.id,
    onX: true,
  };
}

// ---------- Scan Orchestration (Zero-Scroll Silent First!) ----------

async function launchScanInTab(tabId, scanPayload) {
  const ready = await ensureContentScriptReady(tabId);
  if (!ready) {
    scanRuntime.status = 'error';
    scanRuntime.errorMessage = '无法连接到 X 页面脚本，请刷新 X 页面后重试。';
    await broadcastStateUpdate();
    return { ok: false, error: scanRuntime.errorMessage };
  }

  const startRes = await sendTabMessage(tabId, {
    type: MSG.CS_BEGIN_SCAN,
    payload: scanPayload,
  });

  if (!startRes || !startRes.ok) {
    scanRuntime.status = 'error';
    scanRuntime.errorMessage = '启动扫描失败，请确认 X 页面已完全加载。';
    await broadcastStateUpdate();
    return { ok: false, error: scanRuntime.errorMessage };
  }

  return { ok: true, handle: scanPayload.targetHandle };
}

async function navigateAndCaptureThenScan(tabId, baseConfig, forceDom) {
  const handle = baseConfig.targetHandle;
  const suffix = baseConfig.scanSource === 'followers' ? 'followers' : 'verified_followers';
  const targetUrl = `https://x.com/${handle}/${suffix}`;

  scanRuntime = {
    ...scanRuntime,
    status: 'navigating',
    engine: forceDom ? 'dom' : 'api',
    tabId,
    errorMessage: '',
  };
  await broadcastStateUpdate();

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const currentUrl = (tab?.url || '').split('?')[0].replace(/\/$/, '').toLowerCase();
  if (currentUrl !== targetUrl.toLowerCase()) {
    await chrome.tabs.update(tabId, { url: targetUrl, active: true });
    await waitForTabComplete(tabId, 18000);
    await new Promise((r) => setTimeout(r, 1100));
  } else {
    await chrome.tabs.update(tabId, { active: true });
  }

  return await launchScanInTab(tabId, {
    ...baseConfig,
    scanEngine: forceDom ? 'dom' : 'auto',
    afterCaptureNav: true,
  });
}

async function handleStartScan(options) {
  const { settings, accountsMap, activeAccount } = await loadAllData();
  const mergedOpts = {
    ...settings,
    ...(options || {}),
  };

  // In auto (silent API) mode, we can stay right on whatever X page the user is reading!
  const tab = await findOrCreateXTab(mergedOpts.scanEngine === 'dom');
  const ready = await ensureContentScriptReady(tab.id);

  let handle = normalizeHandle(mergedOpts.targetHandle || '');
  if (!handle && ready) {
    for (let i = 0; i < 6; i += 1) {
      const info = await sendTabMessage(tab.id, { type: MSG.CS_GET_PAGE_INFO });
      if (info?.loggedInHandle) {
        handle = normalizeHandle(info.loggedInHandle);
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!handle && activeAccount) {
    handle = normalizeHandle(activeAccount);
  }

  if (!handle) {
    scanRuntime = {
      ...scanRuntime,
      status: 'error',
      errorMessage: '未检测到 X 登录账号。请先在左侧 X 页面登录，或在面板中输入你的 @用户名。',
    };
    await broadcastStateUpdate();
    return { ok: false, error: scanRuntime.errorMessage };
  }

  const handleLower = handle.toLowerCase();
  if (!accountsMap[handleLower]) {
    accountsMap[handleLower] = createEmptyAccountState(handle);
  }
  await saveAccountsMap(accountsMap, handleLower);

  const scanPayload = {
    targetHandle: handle,
    scanSource: mergedOpts.scanSource || 'verified_followers',
    scanMode: mergedOpts.scanMode || 'quick',
    scanEngine: mergedOpts.scanEngine || 'auto',
    quickLimit: Number(mergedOpts.quickLimit) || 150,
    speedPreset: mergedOpts.speedPreset || 'balanced',
    onlyBlueBadge: Boolean(mergedOpts.onlyBlueBadge),
    afterCaptureNav: false,
  };
  lastScanConfig = scanPayload;

  scanRuntime = {
    status: 'waiting',
    engine: scanPayload.scanEngine === 'dom' ? 'dom' : 'api',
    tabId: tab.id,
    accountHandle: handle,
    mode: scanPayload.scanMode,
    source: scanPayload.scanSource,
    quickLimit: scanPayload.quickLimit,
    totalScanned: 0,
    mutualCount: 0,
    pendingCount: 0,
    unfollowedCount: 0,
    previewUsers: [],
    errorMessage: '',
  };
  await broadcastStateUpdate();

  if (scanPayload.scanEngine === 'dom') {
    return await navigateAndCaptureThenScan(tab.id, scanPayload, true);
  }

  // Zero-scroll silent scan directly on current X tab without jumping pages!
  return await launchScanInTab(tab.id, scanPayload);
}

// ---------- In-Place Follow / Unfollow Action ----------

async function handleFollowUser({ handle, userId, action }) {
  const cleanHandle = normalizeHandle(handle || '');
  if (!cleanHandle && !userId) {
    return { ok: false, message: '缺少目标账号信息' };
  }

  // Prefer an open x.com tab silently without stealing focus
  const tab = await findOrCreateXTab(false);
  const ready = await ensureContentScriptReady(tab.id);
  if (!ready) {
    return {
      ok: false,
      fallbackSuggested: true,
      message: '未连接到 X 页面，请先打开或刷新 x.com',
    };
  }

  const res = await sendTabMessage(tab.id, {
    type: MSG.CS_FOLLOW_ACTION,
    payload: {
      handle: cleanHandle,
      userId: userId || '',
      action: action === 'unfollow' ? 'unfollow' : 'follow',
    },
  });

  if (!res || !res.ok) {
    return {
      ok: false,
      rateLimited: Boolean(res?.rateLimited),
      fallbackSuggested: Boolean(res?.fallbackSuggested ?? true),
      message: res?.message || '原地回关失败，可改用主页手动回关',
    };
  }

  // Update local state immediately so Side Panel & Badge reflect the change right away
  const { accountsMap, activeAccount } = await loadAllData();
  const isFollowing = action !== 'unfollow';
  const key = activeAccount && accountsMap[activeAccount]
    ? activeAccount
    : Object.keys(accountsMap)[0];

  if (key && accountsMap[key]) {
    const updated = StateMerger.applyFollowStateChange(accountsMap[key], cleanHandle, isFollowing);
    if (updated.changed) {
      accountsMap[key] = updated.state;
      await saveAccountsMap(accountsMap, key);
      await broadcastStateUpdate();
    }
  }

  return {
    ok: true,
    following: Boolean(res.following),
    pending: Boolean(res.pending),
  };
}

// ---------- Safe Paced Batch Follow-Back Queue ----------

function randomDelayMs(min, max) {
  return Math.floor(min + Math.random() * Math.max(1, max - min));
}

async function interruptibleSleep(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (batchCancelFlag) return false;
    while (batchPauseFlag && !batchCancelFlag) {
      await new Promise((r) => setTimeout(r, 220));
    }
    if (batchCancelFlag) return false;
    const step = Math.min(250, Math.max(40, end - Date.now()));
    await new Promise((r) => setTimeout(r, step));
  }
  return !batchCancelFlag;
}

async function handleStartBatchFollow({ items }) {
  if (batchLoopRunning) {
    return { ok: false, message: '已有批量回关队列正在运行中' };
  }

  const deduped = [];
  const seen = new Set();
  for (const raw of items || []) {
    const h = normalizeHandle(raw?.handle || '');
    if (!h) continue;
    const hl = h.toLowerCase();
    if (seen.has(hl)) continue;
    seen.add(hl);
    deduped.push({ handle: h, userId: raw?.userId || '' });
  }

  if (deduped.length === 0) {
    return { ok: false, message: '请先勾选至少一位蓝朋友' };
  }

  const { settings } = await loadAllData();
  const preset = BATCH_SPEED_PRESETS[settings.batchSpeed] || BATCH_SPEED_PRESETS.balanced;

  batchCancelFlag = false;
  batchPauseFlag = false;
  batchLoopRunning = true;
  batchRuntime = {
    status: 'running',
    total: deduped.length,
    completed: 0,
    succeeded: 0,
    failed: 0,
    currentHandle: deduped[0].handle,
    nextWaitSec: 0,
    stopReason: '',
  };

  broadcastMessage(MSG.BATCH_EVENT, { kind: 'progress', runtime: batchRuntime });

  // Run queue asynchronously so START_BATCH_FOLLOW replies immediately
  (async () => {
    try {
      for (let i = 0; i < deduped.length; i += 1) {
        if (batchCancelFlag) break;

        while (batchPauseFlag && !batchCancelFlag) {
          await new Promise((r) => setTimeout(r, 220));
        }
        if (batchCancelFlag) break;

        const target = deduped[i];
        batchRuntime = {
          ...batchRuntime,
          status: 'running',
          currentHandle: target.handle,
          nextWaitSec: 0,
        };
        broadcastMessage(MSG.BATCH_EVENT, { kind: 'progress', runtime: batchRuntime });

        const res = await handleFollowUser({
          handle: target.handle,
          userId: target.userId,
          action: 'follow',
        });

        if (res.ok) {
          batchRuntime.completed += 1;
          batchRuntime.succeeded += 1;
        } else if (res.rateLimited || res.fallbackSuggested) {
          // Immediate Circuit Breaker to protect user's X account!
          const reason = res.message || '触发 X 风控或频率限制，已自动熔断停止队列';
          batchRuntime = {
            ...batchRuntime,
            status: 'rate_limited',
            stopReason: reason,
            nextWaitSec: 0,
          };
          broadcastMessage(MSG.BATCH_EVENT, {
            kind: 'circuit_break',
            reason,
            runtime: batchRuntime,
          });
          batchLoopRunning = false;
          await broadcastStateUpdate();
          return;
        } else {
          batchRuntime.completed += 1;
          batchRuntime.failed += 1;
        }

        // Wait randomized safe delay before next follow
        if (i < deduped.length - 1 && !batchCancelFlag) {
          const delayMs = randomDelayMs(preset.minDelayMs, preset.maxDelayMs);
          batchRuntime = {
            ...batchRuntime,
            nextWaitSec: Number((delayMs / 1000).toFixed(1)),
          };
          broadcastMessage(MSG.BATCH_EVENT, { kind: 'progress', runtime: batchRuntime });
          const keepGoing = await interruptibleSleep(delayMs);
          if (!keepGoing) break;
        }
      }

      const wasStopped = batchCancelFlag;
      const summary = {
        total: batchRuntime.total,
        succeeded: batchRuntime.succeeded,
        failed: batchRuntime.failed,
        stopped: wasStopped,
      };
      batchRuntime = {
        status: 'idle',
        total: 0,
        completed: 0,
        succeeded: 0,
        failed: 0,
        currentHandle: '',
        nextWaitSec: 0,
        stopReason: '',
      };
      batchLoopRunning = false;
      await broadcastStateUpdate();
      broadcastMessage(MSG.BATCH_EVENT, { kind: 'complete', summary });
    } catch (err) {
      batchRuntime = {
        status: 'idle',
        total: 0,
        completed: 0,
        succeeded: 0,
        failed: 0,
        currentHandle: '',
        nextWaitSec: 0,
        stopReason: err?.message || '批量回关异常中止',
      };
      batchLoopRunning = false;
      await broadcastStateUpdate();
      broadcastMessage(MSG.BATCH_EVENT, {
        kind: 'circuit_break',
        reason: err?.message || '批量回关异常中止',
        runtime: batchRuntime,
      });
    }
  })();

  return { ok: true, total: deduped.length };
}

// ---------- Event Listeners ----------

chrome.tabs.onRemoved.addListener((tabId) => {
  if (scanRuntime.tabId === tabId && scanRuntime.status !== 'idle') {
    scanRuntime.status = 'idle';
    scanRuntime.tabId = null;
    broadcastStateUpdate();
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const { accountsMap, activeAccount } = await loadAllData();
  await updateToolbarBadge(accountsMap, activeAccount);
});

chrome.runtime.onStartup.addListener(async () => {
  const { accountsMap, activeAccount } = await loadAllData();
  await updateToolbarBadge(accountsMap, activeAccount);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  const handleAsync = async () => {
    switch (message.type) {
      case MSG.OPEN_SIDEPANEL: {
        if (chrome.sidePanel && chrome.sidePanel.open && sender?.tab?.windowId != null) {
          try {
            await chrome.sidePanel.open({ windowId: sender.tab.windowId });
          } catch (_) {}
        }
        return { ok: true };
      }

      case MSG.GET_STATE: {
        const snapshot = await buildFullStateSnapshot();
        return { ok: true, data: snapshot };
      }

      case MSG.DETECT_CURRENT_USER: {
        const detected = await detectHandleFromActiveXTab();
        if (detected.handle) {
          const { accountsMap } = await loadAllData();
          const hl = detected.handle.toLowerCase();
          if (!accountsMap[hl]) {
            accountsMap[hl] = createEmptyAccountState(detected.handle);
          }
          await saveAccountsMap(accountsMap, hl);
          await updateToolbarBadge(accountsMap, hl);
        }
        const snapshot = await buildFullStateSnapshot();
        return { ok: true, detected, data: snapshot };
      }

      case MSG.START_SCAN:
        return await handleStartScan(message.payload || {});

      case MSG.PAUSE_SCAN:
        if (scanRuntime.tabId) {
          await sendTabMessage(scanRuntime.tabId, { type: MSG.CS_PAUSE_SCAN });
        }
        scanRuntime.status = 'paused';
        await broadcastStateUpdate();
        return { ok: true };

      case MSG.RESUME_SCAN:
        if (scanRuntime.tabId) {
          await sendTabMessage(scanRuntime.tabId, { type: MSG.CS_RESUME_SCAN });
        }
        scanRuntime.status = 'running';
        await broadcastStateUpdate();
        return { ok: true };

      case MSG.STOP_SCAN:
        if (scanRuntime.tabId) {
          await sendTabMessage(scanRuntime.tabId, {
            type: MSG.CS_STOP_SCAN,
            payload: { savePartial: Boolean(message.payload?.savePartial) },
          });
        }
        if (!message.payload?.savePartial) {
          scanRuntime.status = 'idle';
          scanRuntime.tabId = null;
          await broadcastStateUpdate();
        }
        return { ok: true };

      case MSG.FOLLOW_USER:
        return await handleFollowUser(message.payload || {});

      case MSG.START_BATCH_FOLLOW:
        return await handleStartBatchFollow(message.payload || {});

      case MSG.PAUSE_BATCH_FOLLOW:
        if (batchLoopRunning) {
          batchPauseFlag = true;
          batchRuntime.status = 'paused';
          broadcastMessage(MSG.BATCH_EVENT, { kind: 'progress', runtime: batchRuntime });
        }
        return { ok: true };

      case MSG.RESUME_BATCH_FOLLOW:
        if (batchLoopRunning) {
          batchPauseFlag = false;
          batchRuntime.status = 'running';
          broadcastMessage(MSG.BATCH_EVENT, { kind: 'progress', runtime: batchRuntime });
        }
        return { ok: true };

      case MSG.STOP_BATCH_FOLLOW:
        batchCancelFlag = true;
        batchPauseFlag = false;
        if (!batchLoopRunning) {
          batchRuntime.status = 'idle';
          batchRuntime.stopReason = '';
          await broadcastStateUpdate();
        }
        return { ok: true };

      case MSG.OPEN_PROFILE: {
        const handle = normalizeHandle(message.payload?.handle || '');
        if (!handle) return { ok: false };
        const url = `https://x.com/${handle}`;
        const newTab = Boolean(message.payload?.newTab);

        if (newTab) {
          await chrome.tabs.create({ url, active: true });
        } else {
          const tab = await findOrCreateXTab(true);
          await chrome.tabs.update(tab.id, { url, active: true });
        }
        return { ok: true };
      }

      case MSG.OPEN_FOLLOW_INTENT: {
        const handle = normalizeHandle(message.payload?.handle || '');
        if (!handle) return { ok: false };
        const url = `https://x.com/intent/follow?screen_name=${encodeURIComponent(handle)}`;
        await chrome.windows.create({
          url,
          type: 'popup',
          width: 540,
          height: 620,
          focused: true,
        });
        return { ok: true };
      }

      case MSG.TOGGLE_IGNORE: {
        const handle = normalizeHandle(message.payload?.handle || '');
        const { accountsMap, activeAccount } = await loadAllData();
        const key = (message.payload?.accountKey || activeAccount || '').toLowerCase();
        if (!key || !accountsMap[key]) return { ok: false };
        accountsMap[key] = StateMerger.toggleIgnoreUser(accountsMap[key], handle);
        await saveAccountsMap(accountsMap, key);
        await broadcastStateUpdate();
        return { ok: true };
      }

      case MSG.MARK_FOLLOWED: {
        const handle = normalizeHandle(message.payload?.handle || '');
        const isFollowing = Boolean(message.payload?.isFollowing);
        const { accountsMap, activeAccount } = await loadAllData();
        const key = (message.payload?.accountKey || activeAccount || '').toLowerCase();
        if (!key || !accountsMap[key]) return { ok: false };
        const res = StateMerger.applyFollowStateChange(accountsMap[key], handle, isFollowing);
        if (res.changed) {
          accountsMap[key] = res.state;
          await saveAccountsMap(accountsMap, key);
          await broadcastStateUpdate();
        }
        return { ok: true, changed: res.changed };
      }

      case MSG.UPDATE_SETTINGS: {
        const next = await saveSettings(message.payload || {});
        if (message.payload?.switchAccount) {
          const { accountsMap } = await loadAllData();
          const key = normalizeHandle(message.payload.switchAccount).toLowerCase();
          if (key) {
            if (!accountsMap[key]) {
              accountsMap[key] = createEmptyAccountState(message.payload.switchAccount);
            }
            await saveAccountsMap(accountsMap, key);
          }
        }
        await broadcastStateUpdate();
        return { ok: true, settings: next };
      }

      case MSG.CLEAR_ACCOUNT_DATA: {
        const { accountsMap, activeAccount } = await loadAllData();
        const key = (message.payload?.accountKey || activeAccount || '').toLowerCase();
        if (key && accountsMap[key]) {
          accountsMap[key] = createEmptyAccountState(accountsMap[key].handle);
          await saveAccountsMap(accountsMap, key);
          await broadcastStateUpdate();
        }
        return { ok: true };
      }

      // ---------- Content Script Events ----------
      case MSG.CS_NEED_CAPTURE_NAV: {
        const tabId = sender?.tab?.id || scanRuntime.tabId;
        if (tabId && lastScanConfig) {
          const forceDom = Boolean(message.payload?.forceDom);
          await navigateAndCaptureThenScan(tabId, lastScanConfig, forceDom);
        }
        return { ok: true };
      }

      case MSG.CS_DETECTED_ACCOUNT: {
        const handle = normalizeHandle(message.payload?.handle || '');
        if (!handle) return { ok: false };
        const { accountsMap, activeAccount } = await loadAllData();
        const hl = handle.toLowerCase();
        if (!accountsMap[hl]) {
          accountsMap[hl] = createEmptyAccountState(handle);
          await saveAccountsMap(accountsMap, activeAccount || hl);
          await broadcastStateUpdate();
        } else if (!activeAccount) {
          await saveAccountsMap(accountsMap, hl);
          await broadcastStateUpdate();
        }
        return { ok: true };
      }

      case MSG.CS_SCAN_PROGRESS: {
        const p = message.payload || {};
        scanRuntime = {
          ...scanRuntime,
          status: p.status || 'running',
          engine: p.engine || scanRuntime.engine || 'api',
          tabId: sender?.tab?.id || scanRuntime.tabId,
          totalScanned: p.totalScanned || 0,
          mutualCount: p.mutualCount || 0,
          pendingCount: p.pendingCount || 0,
          unfollowedCount: p.unfollowedCount || 0,
          previewUsers: p.previewUsers || [],
          errorMessage: '',
        };
        broadcastMessage(MSG.SCAN_EVENT, { kind: 'progress', runtime: scanRuntime });
        return { ok: true };
      }

      case MSG.CS_SCAN_RATE_LIMITED: {
        const info = message.payload || {};
        scanRuntime = {
          ...scanRuntime,
          status: 'rate_limited',
          errorMessage: info.message || '触发 X 加载限流，已暂停扫描',
        };
        broadcastMessage(MSG.SCAN_EVENT, { kind: 'rate_limited', runtime: scanRuntime });
        return { ok: true };
      }

      case MSG.CS_SCAN_COMPLETE: {
        const result = message.payload || {};
        const { accountsMap, activeAccount } = await loadAllData();
        const handle = normalizeHandle(result.accountHandle || scanRuntime.accountHandle || activeAccount || '');
        const key = handle.toLowerCase();
        if (key) {
          accountsMap[key] = StateMerger.mergeScanResult(accountsMap[key], {
            ...result,
            accountHandle: handle,
          });
          await saveAccountsMap(accountsMap, key);
        }
        scanRuntime = {
          ...scanRuntime,
          status: 'idle',
          tabId: null,
          previewUsers: [],
          errorMessage: '',
        };
        await broadcastStateUpdate();
        broadcastMessage(MSG.SCAN_EVENT, {
          kind: 'complete',
          summary: {
            totalScanned: result.totalScanned || 0,
            mutualCount: result.mutualCount || 0,
            unfollowedCount: result.unfollowedCount || 0,
            scanEngine: result.scanEngine || 'api',
            partial: Boolean(result.partial),
          },
        });
        return { ok: true };
      }

      case MSG.CS_SCAN_ERROR: {
        scanRuntime = {
          ...scanRuntime,
          status: 'error',
          tabId: null,
          errorMessage: message.payload?.message || '扫描过程发生异常',
        };
        await broadcastStateUpdate();
        return { ok: true };
      }

      case MSG.CS_FOLLOW_STATE_CHANGED: {
        const handle = normalizeHandle(message.payload?.handle || '');
        const isFollowing = Boolean(message.payload?.isFollowing);
        if (!handle) return { ok: false };
        const { accountsMap, activeAccount } = await loadAllData();
        let anyChanged = false;
        const targetKeys = activeAccount && accountsMap[activeAccount]
          ? [activeAccount]
          : Object.keys(accountsMap);

        for (const key of targetKeys) {
          const res = StateMerger.applyFollowStateChange(accountsMap[key], handle, isFollowing);
          if (res.changed) {
            accountsMap[key] = res.state;
            anyChanged = true;
          }
        }
        if (anyChanged) {
          await saveAccountsMap(accountsMap, activeAccount);
          await broadcastStateUpdate();
        }
        return { ok: true, changed: anyChanged };
      }

      default:
        return { ok: false };
    }
  };

  handleAsync()
    .then((res) => sendResponse(res))
    .catch((err) => {
      console.error('[XBF] Background error:', err);
      sendResponse({ ok: false, error: err?.message || String(err) });
    });

  return true;
});
