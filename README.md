# TradingAgents Pro（桌面版）

基于 [TradingAgents](https://github.com/TauricResearch/TradingAgents) 1.0.4 TypeScript 引擎的桌面应用：Electron + electron-vite + Vue 3 + Tailwind 4。

- `core/`：TradingAgents 引擎核心（Apache-2.0，Tauric Research，见 `LICENSE-TradingAgents` 与 `licenses/`），主进程直接调用。对上游的本地改动列在 `core/PATCHES.md`，同步新版本时需要重新应用。
- `src/main`：引擎会话、四大市场行情（股票：Yahoo；A 股列表和中文/拼音搜索：新浪公开接口 `src/main/sina.ts`，失败时回退 Yahoo；数字货币：币安公开行情，USDT 交易对）、模型配置、报告导出、应用内更新。
  - 币安数据源在 `src/main/crypto-provider.ts`，从引擎外部接入（`createEngine` 的 `providers` 参数），`core/` 不改动；`crypto:BTC-USDT` 这类代码走币安，其余照旧走 Yahoo，配置了 Tauric Key 时仍优先 Tauric。
- `src/renderer`：Vue 界面（分析 / 市场 / 设置）。

配置与历史会话与命令行版共用 `~/.tauric/tradingagents/`；会话同步保持关闭。

```bash
pnpm install
pnpm dev          # 开发
pnpm dist:mac     # 本地打包 dmg + zip
```

发布：改 `package.json` 版本号 → 打 `v<版本>` 标签推送 → GitHub Actions 构建 Windows/macOS 安装包并生成草稿 Release → 手动发布后，应用内更新即可检测到。
