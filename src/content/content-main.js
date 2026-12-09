(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  if (root.__XBF_CONTENT_INITIALIZED__) {
    return;
  }
  root.__XBF_CONTENT_INITIALIZED__ = true;

  const { MSG } = XBF;
  const hud = new XBF.PageHud();
  let lastDetectedHandle = '';
  let lastCheckedPath = '';
  let showPageButton = true;

  function safeSendMessage(payload) {
    try {
      chrome.runtime.sendMessage(payload, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {
      // ignore reloaded context
    }
  }

  const scanner = new XBF.FollowersScanner({
    onProgress(progress) {
      hud.showScanProgress(progress);
      safeSendMessage({
        type: MSG.CS_SCAN_PROGRESS,
        payload: progress,
      });
    },
    onComplete(result) {
      hud.hideScanProgress();
      safeSendMessage({
        type: MSG.CS_SCAN_COMPLETE,
        payload: result,
      });
    },
    onError(errorMessage) {
      hud.hideScanProgress();
      safeSendMessage({
        type: MSG.CS_SCAN_ERROR,
        payload: { message: errorMessage },
      });
    },
    onRateLimited(info) {
      hud.showScanProgress({
        ...info.stats,
        status: 'rate_limited',
      });
      safeSendMessage({
        type: MSG.CS_SCAN_RATE_LIMITED,
        payload: info,
      });
    },
    onNeedCaptureNav(info) {
      hud.hideScanProgress();
      safeSendMessage({
        type: MSG.CS_NEED_CAPTURE_NAV,
        payload: info,
      });
    },
  });

  hud.setHandlers({
    onPause: () => scanner.pause('paused'),
    onResume: () => scanner.resume(),
    onStop: () => {
      scanner.stop(true);
      hud.hideScanProgress();
    },
    onOpenPanel: () => {
      safeSendMessage({ type: MSG.OPEN_SIDEPANEL });
    },
  });

  function refreshPageContext() {
    const pathInfo = XBF.DomParser.parsePathInfo(window.location.pathname);
    const loggedIn = XBF.DomParser.detectLoggedInHandle(document, window.location.pathname);

    if (loggedIn && loggedIn.toLowerCase() !== lastDetectedHandle.toLowerCase()) {
      lastDetectedHandle = loggedIn;
      safeSendMessage({
        type: MSG.CS_DETECTED_ACCOUNT,
        payload: { handle: loggedIn },
      });
    }

    const onFollowersList = pathInfo.isVerifiedFollowersPage || pathInfo.isFollowersPage;
    hud.setEntryVisible(showPageButton && onFollowersList);

    if (pathInfo.isProfilePage && window.location.pathname !== lastCheckedPath) {
      lastCheckedPath = window.location.pathname;
      setTimeout(() => {
        const profileState = XBF.DomParser.detectProfileFollowState(document, window.location.pathname);
        if (profileState && (profileState.followState === 'following' || profileState.followState === 'pending')) {
          safeSendMessage({
            type: MSG.CS_FOLLOW_STATE_CHANGED,
            payload: {
              handle: profileState.handle,
              isFollowing: true,
              followState: profileState.followState,
            },
          });
        }
      }, 1500);
    }
  }

  try {
    chrome.storage.local.get(XBF.STORAGE_KEYS.SETTINGS, (res) => {
      const settings = res?.[XBF.STORAGE_KEYS.SETTINGS];
      if (settings && typeof settings.showPageButton === 'boolean') {
        showPageButton = settings.showPageButton;
        refreshPageContext();
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[XBF.STORAGE_KEYS.SETTINGS]) {
        const next = changes[XBF.STORAGE_KEYS.SETTINGS].newValue;
        if (next && typeof next.showPageButton === 'boolean') {
          showPageButton = next.showPageButton;
          refreshPageContext();
        }
      }
    });
  } catch (_) {}

  // Passive click watcher when user manually follows on X
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const confirmBtn = target.closest('[data-testid="confirmationSheetConfirm"]');
      if (confirmBtn && window.location.pathname.toLowerCase().startsWith('/intent/follow')) {
        const params = new URLSearchParams(window.location.search);
        const screenName = XBF.normalizeHandle(params.get('screen_name') || '');
        if (screenName) {
          setTimeout(() => {
            safeSendMessage({
              type: MSG.CS_FOLLOW_STATE_CHANGED,
              payload: { handle: screenName, isFollowing: true, followState: 'following' },
            });
          }, 500);
        }
        return;
      }

      const actionBtn = target.closest(
        'button[data-testid$="-follow"], button[data-testid$="-unfollow"], [role="button"][data-testid$="-follow"], [role="button"][data-testid$="-unfollow"]'
      );
      if (!actionBtn) return;

      const beforeState = XBF.DomParser.detectFollowStateFromButton(actionBtn);
      if (!beforeState) return;

      let targetHandle = '';
      const aria = actionBtn.getAttribute('aria-label') || '';
      const ariaMatch = aria.match(/@([A-Za-z0-9_]{1,30})/);
      if (ariaMatch) targetHandle = ariaMatch[1];

      if (!targetHandle) {
        const cell = actionBtn.closest('[data-testid="UserCell"]');
        if (cell) {
          const parsed = XBF.DomParser.parseUserCell(cell, {});
          if (parsed?.handle) targetHandle = parsed.handle;
        }
      }

      if (!targetHandle) {
        const pathInfo = XBF.DomParser.parsePathInfo(window.location.pathname);
        if (pathInfo.pageOwner) targetHandle = pathInfo.pageOwner;
      }

      if (!targetHandle) return;

      if (beforeState.followState === 'not_following') {
        setTimeout(() => {
          safeSendMessage({
            type: MSG.CS_FOLLOW_STATE_CHANGED,
            payload: {
              handle: targetHandle,
              isFollowing: true,
              followState: 'following',
            },
          });
        }, 450);
      }
    },
    true
  );

  let prevHref = window.location.href;
  setInterval(() => {
    if (window.location.href !== prevHref) {
      prevHref = window.location.href;
      refreshPageContext();
    } else if (!lastDetectedHandle) {
      refreshPageContext();
    }
  }, 1200);

  setTimeout(refreshPageContext, 700);
  setTimeout(refreshPageContext, 2500);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    switch (message.type) {
      case MSG.CS_PING:
        sendResponse({ ok: true, scanning: scanner.isActive() });
        return false;

      case MSG.CS_GET_PAGE_INFO: {
        const pathInfo = XBF.DomParser.parsePathInfo(window.location.pathname);
        const loggedInHandle = XBF.DomParser.detectLoggedInHandle(document, window.location.pathname);
        if (loggedInHandle) lastDetectedHandle = loggedInHandle;
        sendResponse({
          ok: true,
          url: window.location.href,
          loggedInHandle,
          ...pathInfo,
          scanning: scanner.isActive(),
        });
        return false;
      }

      case MSG.CS_BEGIN_SCAN:
        scanner.start(message.payload || {});
        sendResponse({ ok: true });
        return false;

      case MSG.CS_PAUSE_SCAN:
        scanner.pause('paused');
        sendResponse({ ok: true });
        return false;

      case MSG.CS_RESUME_SCAN:
        scanner.resume();
        sendResponse({ ok: true });
        return false;

      case MSG.CS_STOP_SCAN:
        scanner.stop(Boolean(message.payload?.savePartial));
        hud.hideScanProgress();
        sendResponse({ ok: true });
        return false;

      case MSG.CS_FOLLOW_ACTION: {
        XBF.callPageBridge('BRIDGE_FOLLOW_ACTION', message.payload || {}, 15000)
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ ok: false, message: err?.message || String(err) }));
        return true; // async response
      }

      default:
        return false;
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
