# TWOBERICH Trading Terminal

A lightweight, mobile-responsive, TradingView-inspired market analysis terminal hosted directly from this GitHub repository.

## Current build

- Interactive candlestick, bar and line charts powered by TradingView Lightweight Charts.
- Public Deriv market catalogue and live candle/quote feed.
- Searchable Deriv instrument selector and a browser-local watchlist.
- M1, M5, M15, H1 and H4 chart intervals.
- SMA 20 and SMA 50 overlays.
- Manual long/short position drawing with entry, stop and target zones.
- Rule-based market-structure, liquidity-sweep, fair-value-gap and 25-module confluence analysis.
- Multi-market scanner and historical walk-forward backtesting.
- Optional browser notifications for qualified analysis events.
- Progressive Web App shell and offline caching for the application shell.

## Important limits

This is an independent charting application, not TradingView and not affiliated with TradingView. The chart uses TradingView Lightweight Charts as a rendering library. TWOBERICH does not place trades, connect to a brokerage account, or request trading credentials. The strategy engine is deterministic rule-based analysis; it is not a trained machine-learning model. Live data availability depends on Deriv's public endpoints and the visitor's network connection. Browser notifications require permission.

The watchlist and qualified signal history are stored in the local browser only. They do not sync across devices.

## Local development

1. Clone this repository.
2. Open the folder in a local static web server (for example, VS Code Live Server).
3. Open the local site in a browser.
4. Select an instrument from the Deriv catalogue and choose **Load chart**.
5. Start the multi-market scanner or run a backtest after candle history has loaded.

The site loads Lightweight Charts from a CDN, so an internet connection is required for the charting library and public market data.

## GitHub Pages deployment

The repository includes `.github/workflows/pages.yml`. Merging changes into `main` triggers the GitHub Actions workflow to publish the repository root to GitHub Pages. Review the Actions run for the deployment result.

## Main files

- `index.html` — Trading terminal interface.
- `terminal-ui.js` — Watchlist, notification permission and UI synchronization.
- `market.js` — Deriv market catalogue, public WebSocket data feed and scanner orchestration.
- `chart.js` — Interactive chart, indicators and position drawings.
- `strategy-engine.js` — Deterministic rule-based strategy modules and backtesting.
- `src/detectors/` — Market structure, liquidity sweep and fair-value-gap detectors.
- `src/engine/confirmation-engine.js` — Setup confirmation logic.
- `legacy.html` — Backup of the previous dashboard interface.
- `sw.js` and `manifest.json` — PWA configuration.

## Risk notice

Market analysis is educational software, not investment advice. A qualified setup can fail. Validate the engine with realistic costs, out-of-sample history and a demo account before considering any live decision.
