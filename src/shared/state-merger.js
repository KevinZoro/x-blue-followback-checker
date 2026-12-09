(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  function mergeScanResult(existingState, result) {
    const cleanHandle = XBF.normalizeHandle(result.accountHandle || existingState?.handle || '');
    const base = existingState
      ? {
          ...XBF.createEmptyAccountState(cleanHandle),
          ...existingState,
          handle: cleanHandle || existingState.handle,
          handleLower: (cleanHandle || existingState.handle || '').toLowerCase(),
          ignoredMap: { ...(existingState.ignoredMap || {}) },
          followedBackMap: { ...(existingState.followedBackMap || {}) },
          history: Array.isArray(existingState.history) ? [...existingState.history] : [],
        }
      : XBF.createEmptyAccountState(cleanHandle);

    const hadPreviousScan = Boolean(existingState && existingState.lastScanAt);
    const prevUnfollowedList = Array.isArray(existingState?.unfollowedUsers)
      ? existingState.unfollowedUsers
      : [];
    const prevHandleSet = new Set(prevUnfollowedList.map((u) => u.handleLower));

    const mutualSet = new Set((result.mutualHandles || []).map((h) => String(h).toLowerCase()));
    const incomingUsers = Array.isArray(result.unfollowedUsers) ? result.unfollowedUsers : [];
    const incomingMap = new Map();

    // Mark freshly scanned unfollowed users
    const freshOrdered = [];
    for (const rawUser of incomingUsers) {
      if (!rawUser || !rawUser.handle) continue;
      const handleLower = (rawUser.handleLower || rawUser.handle).toLowerCase();
      const user = {
        ...rawUser,
        handleLower,
        isNew: hadPreviousScan ? !prevHandleSet.has(handleLower) : false,
        lastSeenAt: result.scannedAt || Date.now(),
      };
      incomingMap.set(handleLower, user);
      freshOrdered.push(user);

      // If previously marked followed back, they are no longer followed now
      if (base.followedBackMap[handleLower]) {
        delete base.followedBackMap[handleLower];
      }
    }

    let mergedUnfollowed;
    const isAuthoritativeFullScan = result.scanMode === 'full' && !result.partial;

    if (isAuthoritativeFullScan) {
      // Mark any previously unfollowed users that are now confirmed mutual as followedBack
      for (const prevUser of prevUnfollowedList) {
        if (mutualSet.has(prevUser.handleLower) && !base.followedBackMap[prevUser.handleLower]) {
          base.followedBackMap[prevUser.handleLower] = {
            followedAt: result.scannedAt || Date.now(),
            user: prevUser,
          };
        }
      }
      mergedUnfollowed = freshOrdered;
    } else {
      // Quick scan or partial stop: preserve older unfollowed users that were outside the quick window,
      // while removing any confirmed mutuals from this scan
      const preservedOlder = [];
      for (const prevUser of prevUnfollowedList) {
        const hl = prevUser.handleLower;
        if (incomingMap.has(hl)) continue; // already placed at fresh position
        if (mutualSet.has(hl)) {
          base.followedBackMap[hl] = {
            followedAt: result.scannedAt || Date.now(),
            user: prevUser,
          };
          continue;
        }
        preservedOlder.push({
          ...prevUser,
          isNew: false,
        });
      }
      mergedUnfollowed = [...freshOrdered, ...preservedOlder];
    }

    // Update ignoredMap snapshots with fresher user metadata if present
    for (const u of mergedUnfollowed) {
      if (base.ignoredMap[u.handleLower]) {
        base.ignoredMap[u.handleLower] = {
          ...base.ignoredMap[u.handleLower],
          user: u,
        };
      }
    }

    const activeUnfollowedCount = countActionableUnfollowed({
      ...base,
      unfollowedUsers: mergedUnfollowed,
    });

    const historyEntry = {
      scannedAt: result.scannedAt || Date.now(),
      scanMode: result.scanMode || 'quick',
      scanSource: result.scanSource || 'verified_followers',
      partial: Boolean(result.partial),
      totalScanned: result.totalScanned || 0,
      mutualCount: result.mutualCount || 0,
      unfollowedCount: freshOrdered.length,
      newCount: freshOrdered.filter((u) => u.isNew).length,
    };

    return {
      ...base,
      lastScanAt: result.scannedAt || Date.now(),
      lastScanSource: result.scanSource || 'verified_followers',
      lastScanMode: result.scanMode || 'quick',
      lastScanEngine: result.scanEngine || 'api',
      totalScanned: result.totalScanned || 0,
      mutualCount: result.mutualCount || 0,
      pendingCount: result.pendingCount || 0,
      unfollowedCount: activeUnfollowedCount,
      unfollowedUsers: mergedUnfollowed,
      previousUnfollowedHandles: prevUnfollowedList.map((u) => u.handleLower),
      history: [historyEntry, ...base.history].slice(0, 12),
    };
  }

  function applyFollowStateChange(accountState, handle, isFollowing) {
    if (!accountState || !handle) return { changed: false, state: accountState };
    const hl = XBF.normalizeHandle(handle).toLowerCase();
    if (!hl) return { changed: false, state: accountState };

    const next = {
      ...accountState,
      unfollowedUsers: [...(accountState.unfollowedUsers || [])],
      ignoredMap: { ...(accountState.ignoredMap || {}) },
      followedBackMap: { ...(accountState.followedBackMap || {}) },
    };

    const idx = next.unfollowedUsers.findIndex((u) => u.handleLower === hl);

    if (isFollowing) {
      if (idx !== -1) {
        const [removed] = next.unfollowedUsers.splice(idx, 1);
        next.followedBackMap[hl] = {
          followedAt: Date.now(),
          user: { ...removed, followState: 'following' },
        };
        delete next.ignoredMap[hl];
        next.unfollowedCount = countActionableUnfollowed(next);
        next.mutualCount = (next.mutualCount || 0) + 1;
        return { changed: true, state: next };
      }
      if (next.ignoredMap[hl]) {
        const ignoredUser = next.ignoredMap[hl].user;
        delete next.ignoredMap[hl];
        if (ignoredUser) {
          next.followedBackMap[hl] = {
            followedAt: Date.now(),
            user: { ...ignoredUser, followState: 'following' },
          };
        }
        next.unfollowedCount = countActionableUnfollowed(next);
        return { changed: true, state: next };
      }
      return { changed: false, state: accountState };
    } else {
      // Unmarked / moved back to unfollowed
      if (next.followedBackMap[hl]) {
        const prev = next.followedBackMap[hl].user;
        delete next.followedBackMap[hl];
        if (prev && idx === -1) {
          next.unfollowedUsers.unshift({ ...prev, followState: 'not_following' });
        }
        next.unfollowedCount = countActionableUnfollowed(next);
        return { changed: true, state: next };
      }
      return { changed: false, state: accountState };
    }
  }

  function toggleIgnoreUser(accountState, handle) {
    if (!accountState || !handle) return accountState;
    const hl = XBF.normalizeHandle(handle).toLowerCase();
    const next = {
      ...accountState,
      ignoredMap: { ...(accountState.ignoredMap || {}) },
    };

    if (next.ignoredMap[hl]) {
      delete next.ignoredMap[hl];
    } else {
      const found = (accountState.unfollowedUsers || []).find((u) => u.handleLower === hl);
      next.ignoredMap[hl] = {
        ignoredAt: Date.now(),
        user: found || { handle: XBF.normalizeHandle(handle), handleLower: hl, name: handle, url: `https://x.com/${handle}` },
      };
    }

    next.unfollowedCount = countActionableUnfollowed(next);
    return next;
  }

  function countActionableUnfollowed(accountState) {
    if (!accountState) return 0;
    const ignoredMap = accountState.ignoredMap || {};
    const followedMap = accountState.followedBackMap || {};
    let count = 0;
    for (const u of accountState.unfollowedUsers || []) {
      if (ignoredMap[u.handleLower] || followedMap[u.handleLower]) continue;
      count += 1;
    }
    return count;
  }

  XBF.StateMerger = {
    mergeScanResult,
    applyFollowStateChange,
    toggleIgnoreUser,
    countActionableUnfollowed,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF.StateMerger;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
