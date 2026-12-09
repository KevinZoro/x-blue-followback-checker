# 蓝友雷达 · X 未回关蓝V检测助手

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-1D9BF0?style=flat-square)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Local-38BDF8?style=flat-square)](./PRIVACY.md)

市面上的 X 插件大多只监控「谁取关了你」，却很少检查「**哪些蓝朋友关注了你，但你漏回关了**」。  
**蓝友雷达**是一款纯本地运行的 Chrome 侧边栏插件，一键帮你筛出所有尚未回关的蓝V（及金V/灰V认证粉丝），彻底告别漏回关焦虑。

## 核心功能

- **一键直达蓝V粉丝页检测**：自动识别你当前登录的 X 账号，跳转到 `x.com/<handle>/verified_followers` 执行纯本地只读扫描（也支持在设置中切换到全部粉丝页 `/followers` 并筛出认证账号）。
- **快速巡检 + 全量扫描双模式**：
  - **快速巡检（默认最近 150 位蓝V）**：十几秒完成，适合每天睡前检查有没有漏回新蓝朋友，且不会覆盖之前全量扫描的旧记录。
  - **全量扫描**：模拟真人随机间隔平滑滚动虚拟列表，彻底排查所有历史未回关蓝V。
- **Chrome 侧边栏常驻 + 实时回关同步**：
  - 点击卡片中的蓝朋友，直接在左侧当前 X 标签页打开 TA 主页看推文，不堆满一堆新标签页；
  - 支持 **「快捷回关」**（打开 X 官方 `x.com/intent/follow` 弹窗，零私有 API 风险）；
  - 只要你在 X 上点了「关注 / 回关」，插件会自动侦测并实时将该蓝朋友移入 **「已回关 ✓」**，同时更新工具栏角标数字。
- **增量对比标出 `NEW`**：对比上次扫描结果，一眼识别新关注但尚未回关的蓝朋友。
- **智能筛选 & 忽略名单**：
  - 支持按 **仅蓝V / 金V·灰V / 含互关词（互关、必回、follow back 等）** 快速筛选与搜索；
  - 不想回关的广告号或不感兴趣账号可点击 **「忽略」**，下次扫描不再打扰（随时可恢复）。
- **多格式导出**：一键导出当前名单为 **CSV（带 UTF-8 BOM，Excel / Numbers 无乱码）**、**Markdown 报告** 或 **JSON**。
- **100% 纯本地隐私 & 防风控**：零后端、不上传任何数据；内置快速 / 稳健 / 保守三档滚动速率，遇到 X 临时限流自动暂停保护。

## 安装方法（30 秒搞定）

### 方式一：直接下载 Release 安装包（推荐）

1. 前往本仓库右侧 [**Releases**](https://github.com/KevinZoro/x-blue-followback-checker/releases) 下载最新的 `x-blue-followback-checker-v1.0.0.zip` 并解压。
2. 在 Chrome 地址栏输入 `chrome://extensions` 并回车。
3. 打开右上角的 **「开发者模式」** 开关。
4. 点击左上角 **「加载已解压的扩展程序」**，选择刚刚解压出的文件夹。
5. 建议点击地址栏右侧拼图图标，将 **「蓝友雷达」** 固定到工具栏。

### 方式二：克隆仓库加载

```bash
git clone https://github.com/KevinZoro/x-blue-followback-checker.git
```

然后在 `chrome://extensions` 中加载该目录即可（纯原生 JS/CSS，无需 `npm install` 或构建步骤）。

## 使用方法

1. 在 Chrome 中打开并登录 `https://x.com`。
2. 点击工具栏中的 **蓝友雷达** 图标，右侧会滑出侧边栏面板。
3. 选择 **快速巡检** 或 **全量扫描**，点击 **「开始检测未回关蓝朋友」**。
4. 检测完成后，点击卡片看主页或点击「快捷回关」，关注后状态会自动同步。

## 开发与打包

```bash
# 运行语法检查与单元测试
node tests/extension.test.mjs

# 打包纯净发布版 zip（输出到 dist/）
bash scripts/package.sh
```

## 隐私与免责声明

- 本扩展为独立开源第三方工具，**与 X Corp（Twitter）无任何官方关联**。
- 所有解析逻辑均在浏览器本地只读执行，不上传任何账号数据，详见 [隐私政策 (PRIVACY.md)](./PRIVACY.md)。
