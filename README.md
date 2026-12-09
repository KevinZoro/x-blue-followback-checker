# 蓝友雷达 · X 未回关蓝V检测助手

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-1D9BF0?style=flat-square)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Version](https://img.shields.io/badge/Version-v2.1.0-38BDF8?style=flat-square)](https://github.com/KevinZoro/x-blue-followback-checker/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Local-0EA5E9?style=flat-square)](./PRIVACY.md)

市面上的 X 插件大多只监控「谁取关了你」，却很少检查「**哪些蓝朋友关注了你，但你漏回关了**」。  
**蓝友雷达 v2.0** 是一款纯本地运行的 Chrome 侧边栏插件：**零滚屏后台静默极速拉取**你的蓝V粉丝列表，并支持在**侧边栏原地一键回关**，彻底告别滚屏干扰与弹窗跳页。

## 核心亮点（v2.1）

- **零滚屏静默极速拉取**：利用当前浏览器 `x.com` 登录态，在后台静默分页拉取蓝V粉丝（`BlueVerifiedFollowers` / `Followers`），**不滚动页面、不抢焦点**，你在前台照常刷推，几秒即可扫完；若遇到接口变化，自动无缝回退到页面滚屏模式兜底。
- **侧边栏原地「一键回关」**：点击卡片上的 **「一键回关」** 直接原地完成关注，**不跳页、不弹新窗口**，0.3 秒同步为「已回关 ✓」（已回关列表也支持原地取消关注）。
- **安全节奏批量勾选回关（v2.1 新增）**：支持逐个勾选、「全选当前筛选」及「**选前 20**」快捷安全批次；队列按真人随机慢速间隔（稳健 2.5–4.5s / 超保守 4–7s）逐个回关，实时显示进度并随时可暂停/停止；一旦触发 X 限流（429 / 161）或风控提示，**立刻自动熔断停止队列**以保护账号。
- **展示对方粉丝数 & 按粉丝数排序**：直接读取原生粉丝数/关注数，支持按「最新关注 / 粉丝最多 / 粉丝最少」排序，第一时间捞出漏回的高权重蓝朋友。
- **快速巡检 + 全量扫描双模式**：
  - **快速巡检（默认最近 150 位）**：几秒搞定每日漏回巡检，且保留历史全量记录；
  - **全量扫描**：支持快速 / 稳健 / 保守三档防限流节奏，遇 429 自动暂停，随时可续扫。
- **增量 `NEW` 标记 + 忽略名单 + 多格式导出**：
  - 对比上次扫描自动标记新增未回关蓝友，支持按 **仅蓝V / 金V·灰V / 含互关词** 筛选；
  - 一键导出 **CSV（带 UTF-8 BOM，Excel / Numbers 无乱码）**、**Markdown** 或 **JSON**。
- **100% 纯本地运行**：零后端服务器、零数据上传，所有记录仅存浏览器本地 `chrome.storage.local`。

## 安装方法（30 秒搞定）

### 方式一：直接下载 Release 安装包（推荐）

1. 前往 [**Releases**](https://github.com/KevinZoro/x-blue-followback-checker/releases) 下载最新的 `x-blue-followback-checker-v2.1.0.zip` 并解压。
2. Chrome 地址栏输入 `chrome://extensions` 并回车，打开右上角 **「开发者模式」**。
3. 点击左上角 **「加载已解压的扩展程序」**，选择解压后的文件夹（若之前装过 v1.0，覆盖解压目录后点击扩展卡片的刷新按钮即可升级）。
4. 建议将 **「蓝友雷达」** 图标固定到工具栏，在任意 `x.com` 页面点击即可使用。

### 方式二：克隆仓库加载

```bash
git clone https://github.com/KevinZoro/x-blue-followback-checker.git
```

## 开发与打包

```bash
# 运行全部单元测试
node tests/extension.test.mjs

# 打包纯净发布版 zip（输出到 dist/）
bash scripts/package.sh
```

## 隐私与免责声明

- 本扩展为独立开源第三方工具，**与 X Corp（Twitter）无任何官方关联**。
- 所有请求仅在用户主动操作时通过浏览器同源会话发起，不上传任何账号数据，详见 [隐私政策 (PRIVACY.md)](./PRIVACY.md)。
