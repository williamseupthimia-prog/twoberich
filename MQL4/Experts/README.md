# TWOBERICH MT4 Indicator Bridge — Installation

This Expert Advisor publishes real MT4 candles and selected indicator buffer values to the TWOBERICH web chart. It is **data-only** and does not open, close or modify trades.

## What it supports

- Current MT4 chart symbol, or a symbol specified in the EA's `PublishSymbol` input.
- M1, M5, M15, H1 and H4 OHLC candle history.
- Up to five named indicator plots (buffer indexes 0–7).
- Built-in shortcuts: `SMA`, `EMA`, `SMMA`, `LWMA`, `RSI`, `ATR`, `CCI`, `ADX`, `MACD`, `BOLLINGER`, and `STOCHASTIC`.
- Custom MT4 indicators through `iCustom`, using their default input values.

## Important: custom indicator files

A custom `.mq4` source file must be compiled in MetaEditor to an `.ex4` file. The compiled file must be placed in the MT4 terminal's `MQL4/Indicators` folder (or a subfolder beneath it) before the bridge can calculate it.

The bridge calls custom indicators using `iCustom` without passing optional input parameters, so MT4 uses the defaults defined by that indicator. For indicators that need non-default input parameters, an indicator-specific adapter/version is required; simply typing the file name does not import its code or override its inputs.

The buffer number is the indicator's MT4 line index (0 to 7), corresponding to its `SetIndexBuffer()` mapping.

## Install the bridge EA

1. Download `TWOBERICH_MT4_Bridge.mq4` from this folder.
2. In MT4, select **File → Open Data Folder**.
3. Open `MQL4/Experts` and copy the MQ4 file there.
4. Open MetaEditor, refresh the Navigator, open the EA and press **Compile**.
5. Return to MT4 and attach **TWOBERICH MT4 Bridge** to a chart for the symbol you want to publish.
6. In MT4, select **Tools → Options → Expert Advisors**.
7. Enable **Allow WebRequest for listed URL** and add exactly:
   `https://twoberich-mt5-bridge.onrender.com`
8. In EA Inputs, set `IngestToken` to the private MT4 bridge token supplied in the setup message.
9. Configure the same indicator names and buffer indexes in the EA inputs `Indicator1Name/Buffer` through `Indicator5Name/Buffer` that you add in the TWOBERICH indicator panel.
10. Confirm the EA is running. The Experts tab should report that candles and indicator buffers were published.

## Add an indicator on TWOBERICH

1. Open https://twoberich-terminal.onrender.com/
2. Load the same symbol and timeframe that the MT4 EA is publishing.
3. In **MT4 Indicator Bridge**, enter the indicator's exact name and its buffer index, select a color and press **Add to chart**.
4. Match the website's slot number to the same numbered indicator name/buffer inputs in the MT4 EA.
5. The indicator line appears when its first MT4 data packet arrives.

The browser's file picker can read the name of an `.mq4` or `.ex4` file to prefill the indicator name. It does not install the file into MT4. You must copy/compile the indicator in MT4 first.

## Built-in buffer shortcuts

- `SMA`, `EMA`, `SMMA`, `LWMA`: buffer 0.
- `RSI`, `ATR`, `CCI`: buffer 0.
- `ADX`: buffer 0 main, 1 +DI, 2 -DI.
- `MACD`: buffer 0 main, 1 signal.
- `BOLLINGER`: buffer 0 upper, 1 middle, 2 lower.
- `STOCHASTIC`: buffer 0 main, 1 signal.

The default built-in periods are controlled by `BuiltinPeriod`, with MACD settings controlled by `MacdFast`, `MacdSlow` and `MacdSignal`.

## Troubleshooting

- **HTTP 401:** Check that the EA's token matches the private token configured on the bridge service.
- **WebRequest error 4060 / URL blocked:** Add the bridge URL to MT4's WebRequest allowlist.
- **Indicator line missing:** Check the indicator file is compiled and in `MQL4/Indicators`, the name is exact (including any subfolder), and the buffer index is correct.
- **Indicator needs parameters:** The generic bridge uses the indicator's default inputs. Use an adapter for non-default inputs.
- **No candles:** Confirm the symbol is selected in Market Watch and its history is downloaded.
- **Feed stale:** Keep MT4 running and connected, and check the Experts tab for bridge errors.

## Security

Keep the ingest token private. It authorizes candle/indicator uploads only; it is not your MT4 account password and cannot place trades.
