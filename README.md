# Assets Gallery for Orca

A fast, cross-platform (**Windows-native, macOS, Linux**) visual assets sidebar plugin for [Orca](https://onorca.dev).

Automatically discovers images, presentations, documents, videos, and HTML files across your active Orca workspace and AI scratch/brain folders — with **zero `sqlite3` or external CLI dependencies**.

![Assets Gallery Cover](assets/cover.png)

## Why this plugin

- **Truly Windows-native (and cross-platform)**: Uses Orca's official `workspace.readContext` / `workspace.list` / `editor.open` host APIs instead of shelling out to `sqlite3` or Unix-only commands.
- **Workspace + AI Scratch unified view**: Switch between **All**, **Workspace**, and **AI Scratch** (automatically scans Antigravity CLI brain/scratch folders and Orca `chat-scratch` outputs).
- **Fast cached thumbnails & built-in lightbox**:
  - Small images & SVGs load directly with zero subprocess overhead.
  - Large images (multi-MB slides, posters) and videos automatically generate cached thumbnails via `ffmpeg` (if installed), with built-in OS fallbacks (**Windows `.NET System.Drawing`** / **macOS `sips`** / Python Pillow).
  - Click any card for an in-panel high-res preview with 100% zoom and keyboard navigation (`←` / `→` / `Esc`).
- **One-click actions**: Open directly in Orca's editor (pairs great with `Image Markup`, `PPTX Viewer`, `Spreadsheet`, `Docx`, `Media Viewer`), open with system app, reveal in Explorer/Finder, or copy full path.
- **Auto-refresh & Bilingual UI**: Automatically follows workspace switches and agent completions, and switches between English and 简体中文 based on Orca's locale.

## Install

### Via Orca Community Marketplace
Open **Settings → Plugins → Community** in Orca and search for **Assets Gallery** (`tupo-xiaoman.assets-gallery`).

### Via Orca CLI
```bash
orca plugin install Tupo-Xiaoman/orca-assets-gallery
```

## Permissions

| Capability | Purpose |
| :--- | :--- |
| `workspace:read` | Read local workspace paths and follow focused workspace changes |
| `workspace:write` | Open workspace files in Orca editor tabs (`editor.open`) |
| `agent:read` | Auto-refresh the gallery when an agent finishes a turn |
| `storage:own` | Reserved for plugin-local preferences |

No telemetry, no external network calls. All scanning and thumbnail caching stay 100% local on your machine.

---

## 中文简介

面向 [Orca](https://onorca.dev) 的跨平台（**Windows 原生优先，兼容 macOS / Linux**）右侧栏素材预览插件：

- **零 `sqlite3` 依赖**：直接调用 Orca 原生工作区接口与 Node 扫盘，解决部分社区插件在 Windows 下报 `sqlite3 ENOENT` 或工作区为空的问题。
- **同时覆盖项目文件与 AI 临时产出**：支持一键切换 `全部 / 当前项目 / AI 临时产出`（自动发现 Antigravity `brain/scratch` 与 Orca `chat-scratch` 目录里的最新出图）。
- **大图与视频自动缩略图 + 内嵌看图弹层**：小图零开销直出；大图与视频优先走 `ffmpeg`，未安装时 Windows 自动回退到系统自带 `.NET System.Drawing`（macOS 回退 `sips`），开箱即用。
- **快捷操作**：面板内高清看图与缩放、一键在 Orca 标签页打开、系统默认程序打开、资源管理器定位文件、复制完整路径。
- **中英文自动适配**：跟随 Orca 界面语言自动切换中/英文。

## License

[MIT](LICENSE)
