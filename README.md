# TWOBERICH Charting Workspace

**Live application:** https://twoberich-terminal.onrender.com/  
**Source archive:** https://github.com/williamseupthimia-prog/twoberich

A mobile-responsive, independent charting workspace modelled on common Supercharts-style workflows. The current interface uses a left drawing rail, central chart, right widget dock and bottom work panels. The current hosted release is a working Deriv-focused analysis MVP; the broader multi-market and live-broker execution scope is documented in [PROJECT_SCOPE.md](./PROJECT_SCOPE.md).

## Product direction

TWOBERICH is being developed as a standalone charting platform. Its user interface follows publicly documented charting workflows: symbol/timeframe selection, chart display, drawing tools and object editing, watchlists, alerts, details, news widgets, and bottom work panels. It does not import requirements from any separate AI trading product or legacy strategy project. It uses its own brand, code and implementation; it is not affiliated with TradingView.

## Current hosted release

- Interactive candlestick, bar and line charts powered by TradingView Lightweight Charts.
- Public Deriv market catalogue and live candle/quote feed.
- ZECUSD (Zcash/USD) is routed through the dedicated Deriv MT5 bridge, not the public options WebSocket. It receives real terminal candles after the MT5 Expert Advisor is installed and connected.
- Searchable Deriv instrument selector and a browser-local watchlist.
- M1, M5, M15, H1 and H4 chart intervals.
- SMA 20 and SMA 50 overlays.
- Manual long/short position drawing with entry, stop and target zones.
- Interactive chart drawing suite: trendlines, rays, extended lines, arrows, horizontal/vertical/cross lines, info/measurement lines, parallel/regression/disjoint channels, Fibonacci retracement/extensions/channels/time zones, Gann fan/box/square, pitchforks, anchored VWAP, brushes/highlighters, shapes, text/notes/callouts, labels, pattern annotations, cycle tools, and date/price measurement boxes.
- Drawing selection, anchor editing, move/drag, colour/width/solid-dashed-dotted styling, opacity, fill, text, editable anchor coordinates, magnet snapping, lock/hide, duplicate, undo/redo, remove, context-menu actions, Object Tree management and symbol/timeframe-local browser saving.
- Supercharts-style workspace shell with top navigation, right-side Watchlist/Object Tree/Alerts/Details/News tabs, and bottom Trading Panel/Script Editor/Strategy Tester/Market Screener/Indicators tabs.
- Market Screener currently browses the actual symbols returned by the connected feed; it is not yet a multi-exchange fundamentals or technical screener.
- Local browser price alerts and locally saved script-editor text.
- Rule-based market-structure, liquidity-sweep, fair-value-gap and 25-module confluence analysis.
- Multi-market scanner and historical walk-forward backtesting.
- Optional browser notifications for qualified analysis events.
- Progressive Web App shell and offline caching for the application shell.

## Drawing-tool scope

The drawing tools are an independent TWOBERICH implementation inspired by the categories described in TradingView's public drawing-tool guide. The web implementation covers common trend, channel, Fibonacci/Gann, geometric, annotation, pattern-marking and measurement workflows. It is not a pixel-for-pixel copy of TradingView and does not yet reproduce every specialized proprietary tool, icon/sticker library, volume-profile drawing, or every advanced pitchfork/Gann/Fibonacci variant.

## Current release limitations

The deployed release is an **analysis terminal**, not a live brokerage terminal. It does not place live orders, connect to brokerage accounts, or request broker credentials. It currently retrieves market data from Deriv's public market-data service; coverage for all requested Forex, Gold, Crypto, Stocks/Indices and Commodities providers is not yet integrated. The strategy engine is deterministic rule-based analysis, not a trained AI model. Watchlists and qualified-signal history are stored in the browser only and do not synchronize across devices.

The platform software is intended to remain free with no feature paywalls. This does not make third-party market data, exchange licensing, broker execution, spreads, commissions, swaps, or scaled infrastructure free. See [PROJECT_SCOPE.md](./PROJECT_SCOPE.md) for the planned connector matrix and cost boundaries.

## Deployment and internet access

The public site is hosted as a static site on Render and is connected to this repository's `main` branch. New commits pushed to `main` trigger automatic deployment. The app requires an internet connection for the external charting library and live Deriv market-data feed; the PWA service worker caches the application shell for repeat visits, but live prices and broker functions are not available offline.

A GitHub Pages workflow is also present as a secondary publishing route. The Render-hosted URL above is the current primary link.

## Load MT4 indicators onto the web chart

Install the [MT4 bridge EA](./MQL4/Experts/TWOBERICH_MT4_Bridge.mq4) and follow the [MT4 indicator installation guide](./MQL4/Experts/README.md). Install/compile custom indicators in MT4 first, set the matching indicator names and buffer indexes in the EA inputs, then add the same plots in the MT4 Indicator Bridge panel on the web chart. Custom indicators use their default MT4 input values unless an indicator-specific adapter is created.

## Connect the actual Deriv MT5 ZECUSD feed

Follow the [MT5 bridge installation guide](./MQL5/Experts/README.md). The bridge EA must be installed and running in your Deriv MT5 terminal before the ZECUSD chart in TWOBERICH can receive live candles.

## Local development

1. Clone this repository.
2. Open the folder in a local static web server (for example, VS Code Live Server).
3. Open the local site in a browser.
4. Select an instrument from the Deriv catalogue and choose **Load chart**.
5. Start the multi-market scanner or run a backtest after candle history has loaded.

## Main files

- `index.html` — Trading terminal interface.
- `terminal-ui.js` — Watchlist, notification permission and UI synchronization.
- `market.js` — Deriv market catalogue, public WebSocket data feed, MT5-specific ZECUSD route and scanner orchestration.
- `mt5-bridge-client.js` — Browser client for the cloud MT5 market-data bridge.
- `MQL5/Experts/TWOBERICH_MT5_Bridge.mq5` — MT5 Expert Advisor that publishes actual terminal candles; it does not trade.
- `MQL4/Experts/TWOBERICH_MT4_Bridge.mq4` — MT4 Expert Advisor that publishes candles and up to five indicator buffers; it does not trade.
- `mt4-indicators.js` / `mt4-bridge-client.js` — MT4 indicator controls and cloud feed reader.
- `MQL5/Experts/README.md` — MT5 bridge installation and troubleshooting guide.
- `api/mt5_bridge/main.py` — Authenticated cloud ingestion API and read-only candle endpoint.
- `chart.js` — Interactive chart, indicators and position drawings.
- `strategy-engine.js` — Deterministic rule-based strategy modules and backtesting.
- `src/detectors/` — Market structure, liquidity sweep and fair-value-gap detectors.
- `src/engine/confirmation-engine.js` — Setup confirmation logic.
- `legacy.html` — Backup of the previous dashboard interface.
- `sw.js` and `manifest.json` — PWA configuration.

## Risk notice

Market analysis is educational software, not investment advice. A qualified setup can fail. Validate the engine with realistic costs, out-of-sample history and a demo account before considering any live decision. Live trading, when added, must require explicit account authorization, risk limits and a demo-first validation path.
