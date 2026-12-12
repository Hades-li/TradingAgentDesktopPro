# Local changes to the TradingAgents engine

`core/` is upstream `src/` (TradingAgents 1.0.2) without `cli/` and `headless/`. When syncing a new upstream
version, re-apply every change below unless upstream already has it. Each is marked `[desktop patch]` in the code.

| file | change | why |
|---|---|---|
| `data/yahoo/provider.ts` | `XSHG` (`.SS`, venue `SHH`) and `XSHE` (`.SZ`, venue `SHZ`) in `VENUES` | A shares: the markets page lists Shanghai and Shenzhen stocks, and without these venues the engine finds no prices for them |
