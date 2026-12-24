# Local changes to the TradingAgents engine

`core/` is upstream `src/` (TradingAgents 1.0.4) without `cli/` and `headless/`. When syncing a new upstream
version, re-apply every change below unless upstream already has it. Each is marked `[desktop patch]` in the code.

| file | change | why |
|---|---|---|
| `data/yahoo/provider.ts` | `XSHG` (`.SS`, venue `SHH`) and `XSHE` (`.SZ`, venue `SHZ`) in `VENUES` | A shares: the markets page lists Shanghai and Shenzhen stocks, and without these venues the engine finds no prices for them |
| `contracts/citations.ts` | `idsOf` returns one id for a range from an id to itself (`[e3-e3]`) | upstream loops until memory runs out, which freezes the app when a model writes such a citation |
