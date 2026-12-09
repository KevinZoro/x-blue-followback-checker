(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  function escapeCsvCell(value) {
    const str = String(value == null ? '' : value).replace(/\r?\n/g, ' ');
    if (/[",]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function escapeMarkdownCell(value) {
    return String(value == null ? '' : value)
      .replace(/\r?\n/g, ' ')
      .replace(/\|/g, '\\|')
      .trim();
  }

  function badgeLabel(badgeType) {
    switch (badgeType) {
      case 'blue':
        return '蓝V';
      case 'gold':
        return '金V';
      case 'gray':
        return '灰V';
      case 'verified_hidden':
        return '已认证(隐藏标)';
      default:
        return '普通';
    }
  }

  function formatTimestamp(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  XBF.badgeLabel = badgeLabel;
  XBF.formatTimestamp = formatTimestamp;

  XBF.exportToCsv = function exportToCsv(users) {
    const header = ['序号', '昵称', '用户名', '认证类型', '是否新增', '含互关关键词', '状态', '主页链接', '简介'];
    const rows = [header.map(escapeCsvCell).join(',')];

    (users || []).forEach((u, idx) => {
      const statusText = u._status === 'followed'
        ? '已回关'
        : u._status === 'ignored'
          ? '已忽略'
          : u.followState === 'pending'
            ? '等待批准'
            : '未回关';

      rows.push([
        idx + 1,
        u.name || '',
        `@${u.handle}`,
        badgeLabel(u.badgeType),
        u.isNew ? '是' : '否',
        u.hasFollowBackIntent ? '是' : '否',
        statusText,
        u.url || `https://x.com/${u.handle}`,
        u.bio || '',
      ].map(escapeCsvCell).join(','));
    });

    // UTF-8 BOM for Excel / Numbers compatibility with Chinese characters
    return '\uFEFF' + rows.join('\n');
  };

  XBF.exportToMarkdown = function exportToMarkdown(accountState, users, listLabel) {
    const handle = accountState?.handle ? `@${accountState.handle}` : '当前账号';
    const scannedAt = formatTimestamp(accountState?.lastScanAt || Date.now());
    const lines = [
      `# X 未回关蓝朋友检测报告（${handle}）`,
      '',
      `- **检测时间**：${scannedAt}`,
      `- **扫描模式**：${accountState?.lastScanSource === 'followers' ? '全部粉丝（筛选认证）' : '已认证关注者（蓝V粉丝页）'} / ${accountState?.lastScanMode === 'full' ? '全量扫描' : '快速巡检'}`,
      `- **本次扫描总数**：${accountState?.totalScanned || 0}`,
      `- **已互关**：${accountState?.mutualCount || 0}`,
      `- **导出清单（${listLabel || '未回关'}）**：${(users || []).length} 人`,
      '',
      '| # | 昵称 | 用户名 | 认证 | 标签 | 简介 |',
      '| ---: | :--- | :--- | :--- | :--- | :--- |',
    ];

    (users || []).forEach((u, idx) => {
      const tags = [];
      if (u.isNew) tags.push('NEW');
      if (u.hasFollowBackIntent) tags.push('互关词');
      if (u.followState === 'pending') tags.push('待批准');
      const url = u.url || `https://x.com/${u.handle}`;
      lines.push(
        `| ${idx + 1} | ${escapeMarkdownCell(u.name || u.handle)} | [@${escapeMarkdownCell(u.handle)}](${url}) | ${badgeLabel(u.badgeType)} | ${tags.join(' / ') || '—'} | ${escapeMarkdownCell(u.bio || '')} |`
      );
    });

    return lines.join('\n');
  };

  XBF.exportToJson = function exportToJson(accountState, users) {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        account: accountState?.handle ? `@${accountState.handle}` : null,
        lastScanAt: accountState?.lastScanAt || null,
        scanSource: accountState?.lastScanSource || 'verified_followers',
        scanMode: accountState?.lastScanMode || 'quick',
        summary: {
          totalScanned: accountState?.totalScanned || 0,
          mutualCount: accountState?.mutualCount || 0,
          unfollowedCount: (users || []).length,
        },
        users: (users || []).map((u) => ({
          name: u.name,
          handle: `@${u.handle}`,
          userId: u.userId || null,
          url: u.url || `https://x.com/${u.handle}`,
          badgeType: u.badgeType,
          isVerified: Boolean(u.isVerified),
          followState: u.followState,
          isNew: Boolean(u.isNew),
          hasFollowBackIntent: Boolean(u.hasFollowBackIntent),
          bio: u.bio || '',
        })),
      },
      null,
      2
    );
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
