# TradingAgents Pro（桌面版）

基于 [TradingAgents](https://github.com/TauricResearch/TradingAgents) 1.0.2 TypeScript 引擎的桌面应用：Electron + electron-vite + Vue 3 + Tailwind 4。

- `core/`：TradingAgents 引擎核心（Apache-2.0，Tauric Research，见 `LICENSE-TradingAgents` 与 `licenses/`），主进程直接调用。对上游的本地改动列在 `core/PATCHES.md`，同步新版本时需要重新应用。
- `src/main`：引擎会话、四大市场行情（Yahoo）、模型配置、报告导出、应用内更新。
- `src/renderer`：Vue 界面（分析 / 市场 / 设置）。

配置与历史会话与命令行版共用 `~/.tauric/tradingagents/`；会话同步保持关闭。

```bash
pnpm install
pnpm dev          # 开发
pnpm dist:mac     # 本地打包 dmg + zip
```

发布：改 `package.json` 版本号 → 打 `v<版本>` 标签推送 → GitHub Actions 构建 Windows/macOS 安装包并生成草稿 Release → 手动发布后，应用内更新即可检测到。
