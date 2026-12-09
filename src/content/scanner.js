(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomBetween(min, max) {
    return Math.floor(min + Math.random() * Math.max(1, max - min));
  }

  // ---------- MAIN-World Bridge RPC Client ----------
  let reqSeq = 0;
  const pendingReqs = new Map();

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const msg = event.data;
      if (!msg || msg.channel !== 'XBF_BRIDGE_RES' || !msg.reqId) return;
      const entry = pendingReqs.get(msg.reqId);
      if (!entry) return;
      pendingReqs.delete(msg.reqId);
      clearTimeout(entry.timer);
      entry.resolve(msg);
    });
  }

  function callPageBridge(type, payload, timeoutMs) {
    return new Promise((resolve) => {
      reqSeq += 1;
      const reqId = `xbf_${Date.now()}_${reqSeq}`;
      const timer = setTimeout(() => {
        pendingReqs.delete(reqId);
        resolve({ ok: false, timeout: true, message: '页面桥接响应超时' });
      }, timeoutMs || 15000);

      pendingReqs.set(reqId, { resolve, timer });
      window.postMessage(
        {
          channel: 'XBF_BRIDGE_REQ',
          reqId,
          type,
          payload: payload || {},
        },
        window.location.origin
      );
    });
  }

  XBF.callPageBridge = callPageBridge;

  // ---------- Dual-Engine Followers Scanner (Silent API + DOM Fallback) ----------
  class FollowersScanner {
    constructor(options) {
      this.onProgress = options.onProgress || (() => {});
      this.onComplete = options.onComplete || (() => {});
      this.onError = options.onError || (() => {});
      this.onRateLimited = options.onRateLimited || (() => {});
      this.onNeedCaptureNav = options.onNeedCaptureNav || (() => {});

      this.running = false;
      this.paused = false;
      this.stopped = false;
      this.status = 'idle'; // idle | waiting | running | paused | rate_limited
      this.engine = 'api'; // api | dom
      this.observer = null;
      this.seenMap = new Map();
      this.orderList = [];
      this.config = null;
      this.lastEmitAt = 0;
    }

    isActive() {
      return this.running;
    }

    pause(reasonStatus) {
      if (!this.running) return;
      this.paused = true;
      this.status = reasonStatus || 'paused';
      this.emitProgress(true);
    }

    resume() {
      if (!this.running) return;
      this.paused = false;
      this.status = 'running';
      this.emitProgress(true);
    }

    stop(finishWithCurrentData) {
      if (!this.running) return;
      this.stopped = true;
      this.paused = false;
      this._finishWithPartial = Boolean(finishWithCurrentData);
    }

    addOrMergeUser(parsed) {
      if (!parsed || !parsed.handleLower) return false;
      const existing = this.seenMap.get(parsed.handleLower);
      if (!existing) {
        this.seenMap.set(parsed.handleLower, parsed);
        this.orderList.push(parsed.handleLower);
        return true;
      }

      if (!existing.bio && parsed.bio) existing.bio = parsed.bio;
      if (!existing.avatar && parsed.avatar) existing.avatar = parsed.avatar;
      if (!existing.userId && parsed.userId) existing.userId = parsed.userId;
      if (existing.followersCount == null && parsed.followersCount != null) {
        existing.followersCount = parsed.followersCount;
      }
      if (existing.followingCount == null && parsed.followingCount != null) {
        existing.followingCount = parsed.followingCount;
      }
      if (existing.followState === 'self_or_unknown' && parsed.followState !== 'self_or_unknown') {
        existing.followState = parsed.followState;
      }
      if (existing.badgeType === 'verified_hidden' && parsed.badgeType !== 'verified_hidden') {
        existing.badgeType = parsed.badgeType;
      }
      existing.hasFollowBackIntent = existing.hasFollowBackIntent || parsed.hasFollowBackIntent;
      return false;
    }

    buildStats() {
      let totalScanned = 0;
      let mutualCount = 0;
      let pendingCount = 0;
      const unfollowedUsers = [];
      const mutualHandles = [];

      const onlyBlue = Boolean(this.config?.onlyBlueBadge);
      const isVerifiedSource = this.config?.scanSource !== 'followers';

      for (const handleLower of this.orderList) {
        const user = this.seenMap.get(handleLower);
        if (!user) continue;
        if (user.followState === 'self_or_unknown') continue;

        if (!isVerifiedSource && !user.isVerified) {
          continue;
        }
        if (onlyBlue && user.badgeType !== 'blue') {
          continue;
        }

        totalScanned += 1;
        if (user.followState === 'following') {
          mutualCount += 1;
          mutualHandles.push(handleLower);
        } else if (user.followState === 'pending') {
          pendingCount += 1;
          unfollowedUsers.push(user);
        } else if (user.followState === 'not_following') {
          unfollowedUsers.push(user);
        }
      }

      return {
        status: this.status,
        engine: this.engine,
        mode: this.config?.scanMode || 'quick',
        source: this.config?.scanSource || 'verified_followers',
        quickLimit: this.config?.quickLimit || 150,
        rawSeenCount: this.seenMap.size,
        totalScanned,
        mutualCount,
        pendingCount,
        unfollowedCount: unfollowedUsers.length,
        unfollowedUsers,
        mutualHandles,
      };
    }

    emitProgress(force) {
      const now = Date.now();
      if (!force && now - this.lastEmitAt < 220) return;
      this.lastEmitAt = now;
      const stats = this.buildStats();
      this.onProgress({
        status: stats.status,
        engine: stats.engine,
        mode: stats.mode,
        source: stats.source,
        quickLimit: stats.quickLimit,
        rawSeenCount: stats.rawSeenCount,
        totalScanned: stats.totalScanned,
        mutualCount: stats.mutualCount,
        pendingCount: stats.pendingCount,
        unfollowedCount: stats.unfollowedCount,
        previewUsers: stats.unfollowedUsers.slice(0, 20),
      });
    }

    // ---------- Engine 1: Zero-Scroll Silent GraphQL Pagination ----------
    async runSilentApiScan() {
      this.engine = 'api';
      this.status = 'waiting';
      this.emitProgress(true);

      const preset = this.config.preset;
      const isVerifiedSource = this.config.scanSource !== 'followers';
      const opName = isVerifiedSource ? 'BlueVerifiedFollowers' : 'Followers';

      const ping = await callPageBridge('BRIDGE_PING', {}, 4000);
      if (!ping?.ok || !ping.hasCsrf) {
        return { outcome: 'fallback_dom', reason: '页面静默桥接未就绪' };
      }

      const resolved = await callPageBridge('BRIDGE_RESOLVE_USER', {
        handle: this.config.targetHandle || '',
      }, 8000);

      if (!resolved?.ok || !resolved.userId) {
        return { outcome: 'fallback_dom', reason: resolved?.error || '未能解析目标 userId' };
      }

      const targetUserId = resolved.userId;
      let cursor = null;
      let pageIndex = 0;

      // If we just navigated to /verified_followers for capture, give X up to 3.5s to fire its initial fetch
      if (this.config.afterCaptureNav) {
        const waitEnd = Date.now() + 3500;
        while (Date.now() < waitEnd) {
          if (this.stopped) return { outcome: 'stopped' };
          const check = await callPageBridge('BRIDGE_PING', {}, 2500);
          const ready = isVerifiedSource ? check?.hasBlueTemplate : check?.hasFollowersTemplate;
          if (ready) break;
          await sleep(300);
        }
      }

      this.status = 'running';
      this.emitProgress(true);

      while (!this.stopped) {
        if (this.paused) {
          await sleep(250);
          continue;
        }

        const res = await callPageBridge(
          'BRIDGE_FETCH_FOLLOWERS_PAGE',
          {
            opName,
            userId: targetUserId,
            count: 55,
            cursor,
            useCachedFirstPage: pageIndex === 0,
          },
          15000
        );

        if (this.stopped) break;

        if (!res?.ok) {
          if (res?.rateLimited) {
            this.pause('rate_limited');
            this.onRateLimited({
              message: res.message || 'X 接口暂时限流（429），请等待约 30-60 秒后点击继续',
              stats: this.buildStats(),
            });
            continue;
          }

          // If page 1 needs template capture and we haven't navigated yet, ask background to open page once (no scroll!)
          if (res?.needTemplateCapture && pageIndex === 0 && !this.config.afterCaptureNav) {
            return { outcome: 'need_capture_nav', reason: res.message };
          }

          // If we already collected data on later pages, complete gracefully as partial;
          // otherwise fall back to DOM scroll scanner
          if (pageIndex === 0) {
            return { outcome: 'fallback_dom', reason: res?.message || '静默拉取失败' };
          }

          this.pause('rate_limited');
          this.onRateLimited({
            message: `${res?.message || '拉取中断'}，可等待后继续或点击「保存已扫并停止」`,
            stats: this.buildStats(),
          });
          continue;
        }

        const parsed = XBF.GraphQLParser.parseFollowersResponse(res.data, {
          isVerifiedFollowersSource: isVerifiedSource,
        });

        if (!parsed.hasTimeline && pageIndex === 0) {
          return { outcome: 'fallback_dom', reason: '接口结构不匹配，切换滚屏模式' };
        }

        let newlyAdded = 0;
        for (const u of parsed.users) {
          if (this.addOrMergeUser(u)) newlyAdded += 1;
        }

        pageIndex += 1;
        this.emitProgress(true);

        // Quick mode limit check
        if (this.config.scanMode === 'quick') {
          const stats = this.buildStats();
          const metric = isVerifiedSource ? stats.totalScanned : this.seenMap.size;
          if (metric >= (this.config.quickLimit || 150)) {
            break;
          }
        }

        if (!parsed.bottomCursor || (parsed.users.length === 0 && newlyAdded === 0)) {
          break;
        }

        cursor = parsed.bottomCursor;

        // Gentle randomized delay between pages
        const waitMs = randomBetween(
          preset.apiMinDelayMs || 700,
          preset.apiMaxDelayMs || 1150
        );
        await sleep(waitMs);
      }

      return { outcome: 'done' };
    }

    // ---------- Engine 2: Smooth Virtual-List DOM Scroll Fallback ----------
    collectVisibleCells() {
      const cells = XBF.DomParser.getTimelineUserCells(document);
      let newlyAdded = 0;
      const pathInfo = XBF.DomParser.parsePathInfo(window.location.pathname);

      for (const cell of cells) {
        const parsed = XBF.DomParser.parseUserCell(cell, {
          isVerifiedFollowersPage: pathInfo.isVerifiedFollowersPage,
          isFollowersPage: pathInfo.isFollowersPage,
        });
        if (this.addOrMergeUser(parsed)) newlyAdded += 1;
      }

      if (newlyAdded > 0) {
        this.emitProgress(false);
      }
      return newlyAdded;
    }

    attachObserver() {
      this.detachObserver();
      const target = document.querySelector('[data-testid="primaryColumn"]') || document.body;
      if (!target) return;
      this.observer = new MutationObserver(() => {
        if (this.running && !this.stopped && this.engine === 'dom') {
          this.collectVisibleCells();
        }
      });
      this.observer.observe(target, { childList: true, subtree: true });
    }

    detachObserver() {
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
    }

    async waitForDomInitialLoad() {
      this.status = 'waiting';
      this.emitProgress(true);
      const deadline = Date.now() + 18000;
      while (Date.now() < deadline) {
        if (this.stopped) return false;
        if (XBF.DomParser.getTimelineUserCells(document).length > 0) return true;
        if (XBF.DomParser.detectEmptyFollowersState(document)) return true;
        const err = XBF.DomParser.detectRateLimitOrError(document);
        if (err) throw new Error(err);
        await sleep(350);
      }
      throw new Error('等待 X 粉丝列表加载超时，请确认已登录并刷新页面后重试');
    }

    async runDomScrollScan() {
      this.engine = 'dom';
      const preset = this.config.preset;
      const isVerifiedSource = this.config.scanSource !== 'followers';

      window.scrollTo({ top: 0, behavior: 'instant' });
      await sleep(250);

      const ready = await this.waitForDomInitialLoad();
      if (!ready || this.stopped) return { outcome: 'stopped' };

      this.status = 'running';
      this.attachObserver();
      this.collectVisibleCells();
      this.emitProgress(true);

      let stagnantRounds = 0;
      let lastSeenSize = this.seenMap.size;
      let lastScrollHeight = document.documentElement.scrollHeight;

      while (!this.stopped) {
        if (this.paused) {
          await sleep(250);
          continue;
        }

        if (this.config.scanMode === 'quick') {
          const stats = this.buildStats();
          const metric = isVerifiedSource ? stats.totalScanned : this.seenMap.size;
          if (metric >= (this.config.quickLimit || 150)) break;
        }

        const rateErr = XBF.DomParser.detectRateLimitOrError(document);
        if (rateErr) {
          this.pause('rate_limited');
          this.onRateLimited({ message: rateErr, stats: this.buildStats() });
          continue;
        }

        const step = Math.max(380, Math.floor(window.innerHeight * (preset.scrollFactor || 0.82)));
        window.scrollBy({ top: step, behavior: 'smooth' });
        await sleep(randomBetween(preset.minDelayMs, preset.maxDelayMs));
        this.collectVisibleCells();

        const hasSpinner = Boolean(
          document.querySelector('[data-testid="primaryColumn"] [role="progressbar"]')
        );
        if (hasSpinner) {
          await sleep(700);
          this.collectVisibleCells();
        }

        const currentSeenSize = this.seenMap.size;
        const currentScrollHeight = document.documentElement.scrollHeight;
        const nearBottom = window.innerHeight + window.scrollY >= currentScrollHeight - 120;

        if (currentSeenSize > lastSeenSize || currentScrollHeight > lastScrollHeight) {
          stagnantRounds = 0;
          lastSeenSize = currentSeenSize;
          lastScrollHeight = currentScrollHeight;
        } else if (nearBottom && !hasSpinner) {
          stagnantRounds += 1;
          if (stagnantRounds === 2 || stagnantRounds === 4) {
            window.scrollBy({ top: -280, behavior: 'instant' });
            await sleep(260);
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
            await sleep(950);
            this.collectVisibleCells();
          }
          if (stagnantRounds >= (preset.maxStagnantRounds || 7)) break;
        }
      }

      this.collectVisibleCells();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return { outcome: 'done' };
    }

    async start(config) {
      if (this.running) {
        this.stop(false);
        await sleep(200);
      }

      const preset = XBF.SPEED_PRESETS[config.speedPreset] || XBF.SPEED_PRESETS.balanced;
      const pathInfo = XBF.DomParser.parsePathInfo(window.location.pathname);

      this.config = {
        ...config,
        preset,
        targetHandle: config.targetHandle || pathInfo.pageOwner || '',
        scanSource: config.scanSource || 'verified_followers',
        scanMode: config.scanMode || 'quick',
        scanEngine: config.scanEngine || 'auto',
      };

      this.running = true;
      this.paused = false;
      this.stopped = false;
      this._finishWithPartial = false;
      this.seenMap.clear();
      this.orderList = [];
      this.lastEmitAt = 0;

      try {
        let result;
        const onExpectedFollowersPage =
          (this.config.scanSource === 'followers' && pathInfo.isFollowersPage) ||
          (this.config.scanSource !== 'followers' && pathInfo.isVerifiedFollowersPage);

        if (this.config.scanEngine === 'dom') {
          if (!onExpectedFollowersPage) {
            this.cleanup();
            this.onNeedCaptureNav({ forceDom: true, reason: '滚屏模式需要打开粉丝列表页' });
            return;
          }
          result = await this.runDomScrollScan();
        } else {
          // Auto: prefer zero-scroll silent GraphQL API pagination!
          result = await this.runSilentApiScan();

          if (result.outcome === 'need_capture_nav') {
            this.cleanup();
            this.onNeedCaptureNav({ forceDom: false, reason: result.reason });
            return;
          }

          if (result.outcome === 'fallback_dom') {
            if (!onExpectedFollowersPage) {
              this.cleanup();
              this.onNeedCaptureNav({ forceDom: true, reason: result.reason });
              return;
            }
            this.seenMap.clear();
            this.orderList = [];
            result = await this.runDomScrollScan();
          }
        }

        const finalStats = this.buildStats();
        const completed = !this.stopped || this._finishWithPartial;
        const usedEngine = this.engine;

        this.cleanup();

        if (completed && result.outcome !== 'stopped') {
          this.onComplete({
            accountHandle: this.config.targetHandle,
            scanSource: this.config.scanSource,
            scanMode: this.config.scanMode,
            scanEngine: usedEngine,
            partial: Boolean(this.stopped),
            totalScanned: finalStats.totalScanned,
            mutualCount: finalStats.mutualCount,
            pendingCount: finalStats.pendingCount,
            unfollowedCount: finalStats.unfollowedCount,
            unfollowedUsers: finalStats.unfollowedUsers,
            mutualHandles: finalStats.mutualHandles,
            scannedAt: Date.now(),
          });
        }
      } catch (err) {
        this.cleanup();
        this.onError(err?.message || String(err));
      }
    }

    cleanup() {
      this.detachObserver();
      this.running = false;
      this.paused = false;
      this.status = 'idle';
    }
  }

  XBF.FollowersScanner = FollowersScanner;
})(typeof globalThis !== 'undefined' ? globalThis : self);
