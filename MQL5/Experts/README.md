# TWOBERICH MT5 Bridge — Installation

This Expert Advisor sends candle data from the MT5 terminal to the TWOBERICH chart. It is a **data publisher only**: it does not open, close, modify or manage trades.

## What it publishes

- The symbol selected in `PublishSymbol`, or the chart symbol when the input is blank.
- M1, M5, M15, H1 and H4 candle history and updates.
- Bid, ask, last price, digits and point metadata.
- Candle timestamps and OHLC data from the connected MT5 terminal.

## Install the EA

1. Download `TWOBERICH_MT5_Bridge.mq5` from this folder.
2. In Deriv MT5, choose **File → Open Data Folder**.
3. Open `MQL5/Experts` and copy the MQ5 file there.
4. Open MetaEditor, refresh Navigator, open the EA and press **Compile**.
5. Back in MT5, open the actual **ZECUSD** chart. Drag **TWOBERICH MT5 Bridge** onto it.
6. In MT5, open **Tools → Options → Expert Advisors**.
7. Enable **Allow WebRequest for listed URL** and add exactly:
   `https://twoberich-mt5-bridge.onrender.com`
8. In the EA Inputs, set `IngestToken` to the private token supplied with the setup instructions. Leave `PublishSymbol` blank when attached to the ZECUSD chart, or enter the exact symbol shown in Market Watch.
9. Click OK and confirm the EA is running. The Experts tab should report successful candle publishing.

## View the MT5 chart in TWOBERICH

1. Open https://twoberich-terminal.onrender.com/
2. Search for `ZECUSD` and select it.
3. Choose M1, M5, M15, H1 or H4.
4. The chart should populate after the EA's first history upload.

The first cloud request may take longer while the free bridge service wakes up. Keep MT5 open and connected to the internet.

## Troubleshooting

- **HTTP 401:** Check the `IngestToken` input. It must match the cloud service token exactly.
- **WebRequest error 4014 / URL blocked:** Add the bridge URL to MT5's WebRequest allowlist.
- **No bars / CopyRates returns zero:** Confirm the exact ZECUSD symbol is selected and that MT5 has loaded history for the chosen timeframes.
- **Bridge unavailable:** Check the internet connection and the Render bridge health page.
- **Stale chart:** Ensure AutoTrading/EA execution is allowed in MT5 and that the EA is still attached and running. This bridge does not need trade permission, and it never sends orders.

## Security

Do not publish the ingest token, paste it into public source code, or share an MT5 chart template containing the token. The token authorizes market-data uploads only; it is not an MT5 account password and cannot place trades.
