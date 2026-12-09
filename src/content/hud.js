(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  class PageHud {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.scanBarEl = null;
      this.entryPillEl = null;
      this.handlers = {
        onPause: null,
        onResume: null,
        onStop: null,
        onOpenPanel: null,
      };
      this.entryVisible = false;
      this.scanState = null;
    }

    ensureMounted() {
      if (this.host && document.documentElement.contains(this.host)) {
        return;
      }
      this.host = document.createElement('div');
      this.host.id = 'xbf-hud-root';
      this.host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483640;';
      this.shadow = this.host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; font-family: "PingFang SC", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; }

        .xbf-entry-pill {
          position: fixed;
          right: 20px;
          bottom: 22px;
          pointer-events: auto;
          display: none;
          align-items: center;
          gap: 8px;
          padding: 9px 14px 9px 11px;
          border-radius: 999px;
          background: rgba(10, 14, 22, 0.92);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: 1px solid rgba(56, 189, 248, 0.34);
          color: #f1f5f9;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: 0.01em;
          cursor: pointer;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(29, 155, 240, 0.12) inset;
          transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
        }
        .xbf-entry-pill:hover {
          transform: translateY(-2px);
          border-color: rgba(56, 189, 248, 0.65);
          box-shadow: 0 14px 32px rgba(29, 155, 240, 0.22), 0 0 0 1px rgba(56, 189, 248, 0.25) inset;
        }
        .xbf-entry-pill.visible { display: inline-flex; }
        .xbf-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: #1d9bf0;
          box-shadow: 0 0 10px rgba(29, 155, 240, 0.9);
          flex-shrink: 0;
        }

        .xbf-scan-hud {
          position: fixed;
          left: 50%;
          bottom: 22px;
          transform: translateX(-50%);
          pointer-events: auto;
          display: none;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          border-radius: 16px;
          background: rgba(9, 13, 20, 0.94);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(56, 189, 248, 0.32);
          color: #f8fafc;
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55), 0 0 24px rgba(29, 155, 240, 0.15);
          min-width: 340px;
          max-width: calc(100vw - 32px);
        }
        .xbf-scan-hud.visible { display: flex; }

        .xbf-radar {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: #38bdf8;
          position: relative;
          flex-shrink: 0;
        }
        .xbf-radar.running::after {
          content: "";
          position: absolute;
          inset: -5px;
          border-radius: 50%;
          border: 2px solid rgba(56, 189, 248, 0.7);
          animation: xbf-pulse 1.4s cubic-bezier(0, 0, 0.2, 1) infinite;
        }
        .xbf-radar.paused {
          background: #f59e0b;
        }
        @keyframes xbf-pulse {
          0% { transform: scale(0.7); opacity: 0.9; }
          100% { transform: scale(2.1); opacity: 0; }
        }

        .xbf-info {
          display: flex;
          flex-direction: column;
          gap: 2px;
          flex: 1;
          min-width: 0;
        }
        .xbf-title {
          font-size: 13px;
          font-weight: 600;
          color: #f8fafc;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .xbf-meta {
          font-size: 11.5px;
          color: #94a3b8;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .xbf-meta strong {
          color: #38bdf8;
          font-weight: 700;
        }
        .xbf-meta .warn {
          color: #fbbf24;
        }

        .xbf-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .xbf-btn {
          border: 1px solid rgba(148, 163, 184, 0.22);
          background: rgba(30, 41, 59, 0.72);
          color: #e2e8f0;
          font-size: 12px;
          font-weight: 600;
          padding: 5px 10px;
          border-radius: 9px;
          cursor: pointer;
          transition: background 0.14s ease, border-color 0.14s ease;
        }
        .xbf-btn:hover {
          background: rgba(51, 65, 85, 0.9);
          border-color: rgba(148, 163, 184, 0.42);
        }
        .xbf-btn-danger {
          border-color: rgba(248, 113, 113, 0.3);
          color: #fca5a5;
          background: rgba(127, 29, 29, 0.25);
        }
        .xbf-btn-danger:hover {
          background: rgba(153, 27, 27, 0.48);
          border-color: rgba(248, 113, 113, 0.55);
        }
      `;

      this.entryPillEl = document.createElement('button');
      this.entryPillEl.type = 'button';
      this.entryPillEl.className = 'xbf-entry-pill';
      this.entryPillEl.innerHTML = `<span class="xbf-dot"></span><span>蓝友雷达 · 查未回关</span>`;
      this.entryPillEl.addEventListener('click', () => {
        if (this.handlers.onOpenPanel) this.handlers.onOpenPanel();
      });

      this.scanBarEl = document.createElement('div');
      this.scanBarEl.className = 'xbf-scan-hud';
      this.scanBarEl.innerHTML = `
        <span class="xbf-radar running" data-role="radar"></span>
        <div class="xbf-info">
          <div class="xbf-title" data-role="title">正在扫描蓝朋友…</div>
          <div class="xbf-meta" data-role="meta">已扫描 0 · 未回关 0</div>
        </div>
        <div class="xbf-actions">
          <button type="button" class="xbf-btn" data-action="toggle-pause">暂停</button>
          <button type="button" class="xbf-btn xbf-btn-danger" data-action="stop">停止</button>
        </div>
      `;

      const toggleBtn = this.scanBarEl.querySelector('[data-action="toggle-pause"]');
      const stopBtn = this.scanBarEl.querySelector('[data-action="stop"]');
      toggleBtn.addEventListener('click', () => {
        if (this.scanState && this.scanState.status === 'paused') {
          if (this.handlers.onResume) this.handlers.onResume();
        } else if (this.handlers.onPause) {
          this.handlers.onPause();
        }
      });
      stopBtn.addEventListener('click', () => {
        if (this.handlers.onStop) this.handlers.onStop();
      });

      this.shadow.appendChild(style);
      this.shadow.appendChild(this.entryPillEl);
      this.shadow.appendChild(this.scanBarEl);
      document.documentElement.appendChild(this.host);
    }

    setHandlers(handlers) {
      this.handlers = { ...this.handlers, ...handlers };
    }

    setEntryVisible(visible) {
      this.entryVisible = Boolean(visible);
      if (!visible && !this.host) return;
      this.ensureMounted();
      const showEntry = this.entryVisible && !this.scanState;
      this.entryPillEl.classList.toggle('visible', showEntry);
    }

    showScanProgress(state) {
      this.scanState = state;
      this.ensureMounted();
      this.entryPillEl.classList.remove('visible');
      this.scanBarEl.classList.add('visible');

      const radar = this.scanBarEl.querySelector('[data-role="radar"]');
      const titleEl = this.scanBarEl.querySelector('[data-role="title"]');
      const metaEl = this.scanBarEl.querySelector('[data-role="meta"]');
      const toggleBtn = this.scanBarEl.querySelector('[data-action="toggle-pause"]');

      const isPaused = state.status === 'paused' || state.status === 'rate_limited';
      radar.classList.toggle('running', !isPaused);
      radar.classList.toggle('paused', isPaused);

      if (state.status === 'rate_limited') {
        titleEl.textContent = '触发 X 限流，已暂停（稍后可继续）';
      } else if (state.status === 'paused') {
        titleEl.textContent = '扫描已暂停';
      } else if (state.status === 'waiting') {
        titleEl.textContent = state.engine === 'api'
          ? '正在初始化静默拉取…'
          : '等待 X 列表加载…';
      } else if (state.engine === 'api') {
        titleEl.textContent = state.mode === 'quick'
          ? `蓝友雷达 · 静默巡检中 (目标 ${state.quickLimit} 人)`
          : '蓝友雷达 · 零滚屏静默全量扫描中…';
      } else {
        titleEl.textContent = state.mode === 'quick'
          ? `蓝友雷达 · 滚屏巡检中 (目标 ${state.quickLimit} 人)`
          : '蓝友雷达 · 滚屏全量扫描中…';
      }

      const unfollowedText = `<strong class="warn">${state.unfollowedCount || 0}</strong>`;
      metaEl.innerHTML = `已扫 <strong>${state.totalScanned || 0}</strong> · 已互关 ${state.mutualCount || 0} · 未回关 ${unfollowedText}`;
      toggleBtn.textContent = isPaused ? '继续' : '暂停';
    }

    hideScanProgress() {
      this.scanState = null;
      if (!this.scanBarEl) return;
      this.scanBarEl.classList.remove('visible');
      if (this.entryVisible) {
        this.entryPillEl.classList.add('visible');
      }
    }
  }

  XBF.PageHud = PageHud;
})(typeof globalThis !== 'undefined' ? globalThis : self);
