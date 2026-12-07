# TWOBERICH — Standalone Charting Platform Scope

## Product goal

Build a standalone, free-to-use charting platform whose primary interface and interaction model follows TradingView Supercharts: a professional chart workspace with top command controls, a left drawing toolbar, a central chart, right-side widgets and a bottom panel dock. The app must use TWOBERICH branding, original implementation and its own source code. No unrelated legacy AI-trading requirements are part of this specification. The interface must work in desktop and mobile browsers and as an installable PWA.

This project is not TradingView and is not affiliated with TradingView. It may use open-source chart-rendering libraries under their own licenses; chart-rendering libraries do not automatically provide market data, broker access, or every feature of TradingView.

## Requested market coverage

1. Forex
2. Gold
3. Crypto
4. Deriv synthetic indices
5. Stocks and indices
6. Commodities

## TradingView-style workspace target

- Top command bar for symbol search, timeframe, chart type, indicator access, alerts, replay, layout and save actions.
- Left drawing toolbar with grouped tools, favourites and cursor modes.
- Central interactive chart with time and price scales, crosshair, zoom, pan, autoscale and full-screen mode.
- Right widget dock with Watchlist, Object Tree, Alerts, Symbol Details and News tabs.
- Selected drawing toolbar and right-click context menu.
- Object Tree with selection, visibility, lock, reorder and delete operations.
- Bottom panel dock with Trading Panel, Script Editor, Strategy Tester, Market Screener and Indicators.
- Saved chart layouts, drawing state, watchlists, alerts and user settings.
- Responsive layout for desktop and mobile browsers.

## Platform capability target

### Charting
- Candlestick, bar, line and area views.
- Intraday, daily, weekly and monthly timeframes where data sources support them.
- Multiple charts, synchronized crosshairs, symbol linking and saved layouts.
- Drawing tools: trendlines, horizontal/vertical lines, channels, Fibonacci tools, rectangles and text labels.
- Indicator overlays and oscillators with adjustable parameters.
- Historical chart navigation and replay where historical data is available.

### Analysis and research
- Built-in technical indicators and custom indicator framework.
- Market structure, BOS/CHoCH/MSS, liquidity sweeps, order blocks, fair-value gaps, supply/demand and trend analysis.
- Multi-timeframe confirmation and configurable signal rules.
- Multi-symbol scanner, watchlists, alerts and browser notifications.
- Strategy scripting, walk-forward and out-of-sample backtesting, trade journal and performance analytics.
- A clear NO TRADE / WAIT state when conditions are not met; no fabricated entries.

### Trading
- Paper trading/simulation.
- Broker connectors for supported providers.
- Secure authorization flow; never ask users to paste account passwords or store raw broker secrets in source code.
- Live order placement only after the user explicitly connects an account and enables live trading.
- Pre-trade checks for symbol availability, volume/lot constraints, minimum stop distance, margin, spread, market hours and account risk limits.
- Position management, order history, trade journal, stop-loss and take-profit controls.
- Demo-first testing and visible confirmation before live execution.

**Delivery status:** the currently deployed release is analysis-only. It does not connect to brokerage accounts or place orders. Live trading is a future integration milestone, not an available feature today.

## Current release status

The hosted baseline currently includes:
- Deriv public-market catalogue and live candle/quote feed.
- ZECUSD quick-add for Zcash/USD, with a separate manual-entry marker when the public market-data catalogue does not return the CFD.
- Lightweight Charts-based chart view.
- M1, M5, M15, H1 and H4 timeframes.
- SMA 20 and SMA 50 overlays.
- Manual long/short risk-position drawings.
- Rule-based market structure, liquidity sweep, fair-value-gap and 25-module confluence analysis.
- Multi-market Deriv scanner and historical backtesting.
- Browser-local watchlist and optional browser notifications.
- PWA shell with service-worker caching.

The current baseline does not yet include universal multi-provider coverage, synchronized user accounts, cloud-saved layouts, broker order execution, or the complete TradingView-equivalent drawing/indicator/scripting catalogue.

## Chart drawing tools

The web chart now has a drawing engine with selectable tools for trendlines/rays/extended lines/arrows/info lines/trend angles/horizontal/vertical/cross lines; parallel, regression and disjoint channels; Fibonacci retracement, extensions, channels and time zones; Gann fan/box/square; pitchfork variants; anchored VWAP; brush/highlighter; rectangle, ellipse/circle, triangle, rotated rectangle, path, polyline, curve and arc; text/note/anchored note/callout/price label/price note/arrow/flag; ABCD/XABCD/triangle/three-drives/head-and-shoulders/Elliott/cycle markings; and date/price/long/short-position measurement boxes. Drawings are stored locally by symbol/timeframe and can be selected on the chart or from the Object Tree, moved, anchor-edited, styled (solid/dashed/dotted, colour, opacity, width and fill), renamed, duplicated, reordered, locked, hidden, undone or deleted. A selected-object toolbar and right-click context menu expose these actions. Magnet snapping is available at off/weak/strong levels. This is a broad original implementation and not every specialized TradingView tool is included; icon/sticker libraries, volume-profile drawings, some specialized cycles and advanced Gann/Fibonacci/pitchfork variants remain future work.

## MT4 indicator loading and chart attachment

TWOBERICH includes an MT4 publisher EA and a web indicator panel. The MT4 EA publishes M1/M5/M15/H1/H4 candle bars plus up to five indicator buffer streams to the cloud MT4 endpoints. The website can register those streams by indicator name and buffer index and draw their real MT4 values over the currently selected chart. Custom .ex4 binaries are not executed by the browser: they must be installed in MT4's MQL4/Indicators folder, and the MT4 EA invokes them with iCustom using their default input values. Indicator-specific non-default inputs require an adapter. The web panel's file picker only reads a filename to prefill a name; it does not install or upload binaries to the terminal. The bridge EA only reads data and never sends trade requests.

## ZECUSD pair handling

Deriv's cryptocurrency market pages list ZEC/USD as a CFD instrument on Deriv MT5, Deriv X and cTrader. TWOBERICH exposes the exact symbol `ZECUSD` in a featured crypto selector and routes it to a dedicated MT5 bridge. The user attaches `MQL5/Experts/TWOBERICH_MT5_Bridge.mq5` to the ZECUSD chart in their Deriv MT5 terminal. The EA publishes candle history and incremental updates for M1, M5, M15, H1 and H4 to the authenticated cloud endpoint. The hosted browser client reads those candles and feeds the existing chart and analysis engine. No Deriv account password is requested by the website, and the EA does not place or modify trades. The public-options market-data endpoint is not used as a substitute for the MT5 CFD feed.

## Market-data connector plan

| Market group | Intended connection | Free-data boundary |
|---|---|---|
| Deriv synthetic indices | Deriv public market-data API/WebSocket; account-authorized trading API in a later phase | Public feed availability and terms are controlled by Deriv. Live order access needs an authorized account. |
| Forex and Gold | Broker or market-data provider API | Free/demo or delayed data may be available; provider-specific real-time entitlements and execution charges can apply. |
| Crypto | Exchange market-data WebSocket/REST APIs | Public market data is often available without a subscription, subject to exchange limits and terms. Trading fees still apply. |
| Stocks and indices | Licensed exchange feed or broker market-data API | Real-time exchange data is commonly subject to exchange entitlements or fees; delayed data may be a free alternative. |
| Commodities | Broker or licensed market-data API | Availability, delay and redistribution rights vary by provider and instrument. |

No connector should be represented as integrated until it is implemented and tested against the provider's current API, terms and symbol specifications. Data-feed licensing must permit the intended display and redistribution model.

## Costs that cannot honestly be promised away

The application can keep its own source code and features free. Third-party costs may still apply:
- Exchange real-time market-data subscriptions, entitlements and redistribution licenses.
- Broker spreads, commissions, swaps/financing, conversion and withdrawal charges.
- Exchange or broker trading fees and account-specific minimums.
- Paid API plans or higher rate limits if free public endpoints are insufficient.
- Optional paid hosting, storage, monitoring or database capacity as usage grows.
- Domain registration if a custom domain is added.

The current Render static-site deployment is a public static website. Hosting-plan limits and provider terms can change; a production launch should recheck them. A static host does not provide a secure trading backend by itself.

## Security and reliability requirements for live trading

- Use OAuth or the broker's official authorization flow where available.
- Keep private API secrets out of GitHub, browser source, logs and public configuration.
- Use a backend secret store for server-side broker credentials if the selected integration requires them.
- Default to analysis/paper mode after account connection; require a separate explicit user action to enable live execution.
- Apply per-trade risk limits, daily loss limits, max-position limits and an emergency disable switch.
- Record order requests, broker responses and user-authorized settings without exposing secrets.
- Test symbol mapping, precision, min/max volume, stop-distance and margin rules on demo accounts first.

## Deployment architecture

- Source of truth: GitHub repository `williamseupthimia-prog/twoberich`.
- Primary public static host: Render static site `twoberich-terminal`.
- Public URL: https://twoberich-terminal.onrender.com/
- Branch: `main`.
- Auto-deploy: enabled for new commits to `main`.
- Client assets: HTML, CSS/inline styles, JavaScript, PWA manifest, service worker and MT5 bridge browser client.
- MT5 bridge service: FastAPI ingestion endpoint with bearer-token protection for data publishers and read-only candle endpoint for the website.
- MT5 source: user's connected Deriv MT5 terminal via a dedicated non-trading MQL5 Expert Advisor.
- External network dependencies: Lightweight Charts CDN and Deriv public market-data WebSocket.
- Offline behavior: cached application shell only; live quotes and external APIs require internet.

## Release acceptance checklist

- [x] Source archived in a public GitHub repository.
- [x] Static site created and Render reports its first deployment as succeeded.
- [x] Automatic redeploy on pushes to `main` enabled.
- [x] Existing analysis baseline documented.
- [ ] Implement and test the full indicator catalogue and indicator search.
- [ ] Replace the placeholder script editor with a tested scripting language/compiler/runtime.
- [ ] Connect licensed news and broker integrations; current News and Trading tabs clearly show their unconnected state.
- [ ] Implement and test functional Bar Replay, multi-chart layouts and a compatible scripting runtime.
- [ ] Implement and test complete broker trading panel and account/order management.
- [ ] Smoke-test the public page in a normal browser and on a mobile browser.
- [ ] Install and compile the TWOBERICH MT5 bridge EA in the user's Deriv MT5 terminal.
- [ ] Allow the bridge URL in MT5 WebRequest settings and enter the ingestion token in EA inputs.
- [ ] Verify incoming live ZECUSD candles from the connected MT5 terminal (requires user-side EA installation).
- [ ] Verify live Deriv WebSocket connection from the deployed origin.
- [ ] Add and test Forex/Gold provider connector.
- [ ] Add and test Crypto provider connector.
- [ ] Add and test Stocks/Indices provider connector.
- [ ] Add and test Commodities provider connector.
- [ ] Add cloud accounts and cross-device synchronization.
- [ ] Add paper-trading ledger and broker-independent execution simulator.
- [ ] Integrate first broker through official authorization and demo environment.
- [ ] Complete pre-trade risk, execution and audit tests before enabling live orders.

## Risk statement

This software is a technical tool, not financial advice or a guarantee of trading performance. Signals can fail and backtests can overstate real results. Users must validate strategies with realistic spreads, fees, slippage and out-of-sample data before making trading decisions.
