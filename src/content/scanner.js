(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomBetween(min, max) {
    return Math.floor(min + Math.random() * Math.max(1, max - min));
  }

  class FollowersScanner {
    constructor(options) {
      this.onProgress = options.onProgress || (() => {});
      this.onComplete = options.onComplete || (() => {});
      this.onError = options.onError || (() => {});
      this.onRateLimited = options.onRateLimited || (() => {});

      this.running = false;
      this.paused = false;
      this.stopped = false;
      this.status = 'idle'; // idle | waiting | running | paused | rate_limited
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

    buildStats() {
      let totalScanned = 0;
      let mutualCount = 0;
      let pendingCount = 0;
      const unfollowedUsers = [];
      const mutualHandles = [];

      const onlyBlue = Boolean(this.config?.onlyBlueBadge);
      const isVerifiedPage = Boolean(this.config?.isVerifiedFollowersPage);

      for (const handleLower of this.orderList) {
        const user = this.seenMap.get(handleLower);
        if (!user) continue;
        if (user.followState === 'self_or_unknown') continue;

        // Filter verified users if scanning general /followers page
        if (!isVerifiedPage && !user.isVerified) {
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
      if (!force && now - this.lastEmitAt < 260) return;
      this.lastEmitAt = now;
      const stats = this.buildStats();
      this.onProgress({
        status: stats.status,
        mode: stats.mode,
        source: stats.source,
        quickLimit: stats.quickLimit,
        rawSeenCount: stats.rawSeenCount,
        totalScanned: stats.totalScanned,
        mutualCount: stats.mutualCount,
        pendingCount: stats.pendingCount,
        unfollowedCount: stats.unfollowedCount,
        // Stream first 20 preview users so Side Panel feels alive during scanning
        previewUsers: stats.unfollowedUsers.slice(0, 20),
      });
    }

    collectVisibleCells() {
      const cells = XBF.DomParser.getTimelineUserCells(document);
      let newlyAdded = 0;

      for (const cell of cells) {
        const parsed = XBF.DomParser.parseUserCell(cell, {
          isVerifiedFollowersPage: this.config.isVerifiedFollowersPage,
          isFollowersPage: this.config.isFollowersPage,
        });
        if (!parsed || !parsed.handleLower) continue;

        const existing = this.seenMap.get(parsed.handleLower);
        if (!existing) {
          this.seenMap.set(parsed.handleLower, parsed);
          this.orderList.push(parsed.handleLower);
          newlyAdded += 1;
        } else {
          // Merge richer bio/avatar/state if later render hydrated more fields
          if (!existing.bio && parsed.bio) existing.bio = parsed.bio;
          if (!existing.avatar && parsed.avatar) existing.avatar = parsed.avatar;
          if (!existing.userId && parsed.userId) existing.userId = parsed.userId;
          if (existing.followState === 'self_or_unknown' && parsed.followState !== 'self_or_unknown') {
            existing.followState = parsed.followState;
          }
          if (existing.badgeType === 'verified_hidden' && parsed.badgeType !== 'verified_hidden') {
            existing.badgeType = parsed.badgeType;
          }
          existing.hasFollowBackIntent = existing.hasFollowBackIntent || parsed.hasFollowBackIntent;
        }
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
        if (this.running && !this.stopped) {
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

    async waitForInitialLoad() {
      this.status = 'waiting';
      this.emitProgress(true);

      const deadline = Date.now() + 18000;
      while (Date.now() < deadline) {
        if (this.stopped) return false;
        const cells = XBF.DomParser.getTimelineUserCells(document);
        if (cells.length > 0) {
          return true;
        }
        if (XBF.DomParser.detectEmptyFollowersState(document)) {
          return true;
        }
        const err = XBF.DomParser.detectRateLimitOrError(document);
        if (err) {
          throw new Error(err);
        }
        await sleep(350);
      }
      throw new Error('等待 X 粉丝列表加载超时，请确认已登录并刷新页面后重试');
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
        isVerifiedFollowersPage: pathInfo.isVerifiedFollowersPage,
        isFollowersPage: pathInfo.isFollowersPage,
        pageOwner: pathInfo.pageOwner || config.targetHandle || '',
      };

      this.running = true;
      this.paused = false;
      this.stopped = false;
      this._finishWithPartial = false;
      this.seenMap.clear();
      this.orderList = [];
      this.lastEmitAt = 0;

      try {
        // Scroll back to top cleanly before scanning
        window.scrollTo({ top: 0, behavior: 'instant' });
        await sleep(250);

        const ready = await this.waitForInitialLoad();
        if (!ready || this.stopped) {
          this.cleanup();
          return;
        }

        this.status = 'running';
        this.attachObserver();
        this.collectVisibleCells();
        this.emitProgress(true);

        let stagnantRounds = 0;
        let lastSeenSize = this.seenMap.size;
        let lastScrollHeight = document.documentElement.scrollHeight;

        while (!this.stopped) {
          // Pause loop
          if (this.paused) {
            await sleep(250);
            continue;
          }

          // Quick mode target check
          if (this.config.scanMode === 'quick') {
            const currentStats = this.buildStats();
            const countMetric = this.config.isVerifiedFollowersPage
              ? currentStats.totalScanned
              : this.seenMap.size;
            if (countMetric >= (this.config.quickLimit || 150)) {
              break;
            }
          }

          // Check rate limit / error screen
          const rateErr = XBF.DomParser.detectRateLimitOrError(document);
          if (rateErr) {
            this.pause('rate_limited');
            this.onRateLimited({
              message: rateErr,
              stats: this.buildStats(),
            });
            continue;
          }

          // Smooth step scroll
          const step = Math.max(
            380,
            Math.floor(window.innerHeight * (preset.scrollFactor || 0.82))
          );
          window.scrollBy({ top: step, behavior: 'smooth' });

          const waitMs = randomBetween(preset.minDelayMs, preset.maxDelayMs);
          await sleep(waitMs);

          this.collectVisibleCells();

          // If X is showing a loading spinner, give it extra grace time
          const hasSpinner = Boolean(
            document.querySelector('[data-testid="primaryColumn"] [role="progressbar"]')
          );
          if (hasSpinner) {
            await sleep(700);
            this.collectVisibleCells();
          }

          const currentSeenSize = this.seenMap.size;
          const currentScrollHeight = document.documentElement.scrollHeight;
          const nearBottom =
            window.innerHeight + window.scrollY >= currentScrollHeight - 120;

          if (currentSeenSize > lastSeenSize || currentScrollHeight > lastScrollHeight) {
            stagnantRounds = 0;
            lastSeenSize = currentSeenSize;
            lastScrollHeight = currentScrollHeight;
          } else if (nearBottom && !hasSpinner) {
            stagnantRounds += 1;

            // On round 2 and 4, perform a gentle nudge up & down to wake X's virtualized IntersectionObserver
            if (stagnantRounds === 2 || stagnantRounds === 4) {
              window.scrollBy({ top: -280, behavior: 'instant' });
              await sleep(260);
              window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
              await sleep(950);
              this.collectVisibleCells();
            }

            if (stagnantRounds >= (preset.maxStagnantRounds || 7)) {
              break;
            }
          }
        }

        // Final collection pass
        this.collectVisibleCells();
        const finalStats = this.buildStats();
        const completed = !this.stopped || this._finishWithPartial;

        this.cleanup();

        if (completed) {
          // Scroll smoothly back to top so page is tidy
          window.scrollTo({ top: 0, behavior: 'smooth' });
          this.onComplete({
            accountHandle: this.config.pageOwner,
            scanSource: this.config.scanSource,
            scanMode: this.config.scanMode,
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
