(() => {
  const btn = document.getElementById('scanBtn');
  const box = document.getElementById('scanResult');
  const status = document.querySelector('.status');
  const symbolSelect = document.getElementById('symbol');
  const tfSelect = document.getElementById('timeframe');
  if (!btn || !box || !symbolSelect || !tfSelect) return;

  let socket, reqId = 1, active = false, candleReq;
  const pending = new Map();
  const tfSeconds = {M1:60,M5:300,M15:900,H1:3600,H4:14400};
  const symbolMap = {
    'Volatility 75 (1s) Index':'1HZ75V',
    'Volatility 100 (1s) Index':'1HZ100V',
    'Volatility 50 (1s) Index':'1HZ50V',
    'Volatility 25 (1s) Index':'1HZ25V',
    'Volatility 10 (1s) Index':'1HZ10V',
    'Volatility 75 Index':'R_75',
    'Volatility 100 Index':'R_100',
    'Volatility 50 Index':'R_50',
    'Volatility 25 Index':'R_25',
    'Volatility 10 Index':'R_10',
    'Step Index':'stpRNG',
    'Gold (XAUUSD)':'frxXAUUSD',
    'EURUSD':'frxEURUSD',
    'BTCUSD':'cryBTCUSD'
  };
  function setStatus(message, connected=false) {
    if (status) status.innerHTML = '<i style="background:'+(connected?'#49d6a3':'#f4c96b')+'"></i>'+message;
  }
  function send(payload) {
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error('Feed is not connected');
    const id = reqId++;
    payload.req_id = id;
    socket.send(JSON.stringify(payload));
    return id;
  }
  function connect() {
    if (active) { try { socket.close(); } catch(_){} active=false; }
    setStatus('Connecting to Deriv market data…');
    box.innerHTML = '<strong>Connecting to live market data</strong>Requesting public market prices. No orders will be placed.';
    socket = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
    socket.onopen = () => {
      active = true;
      send({active_symbols:'brief', product_type:'basic'});
    };
    socket.onmessage = event => {
      let data;
      try { data = JSON.parse(event.data); } catch(_) { return; }
      if (data.error) {
        setStatus('Market data unavailable');
        box.innerHTML = '<strong>Feed error</strong>'+String(data.error.message || 'Deriv did not return market data. Please try again later.');
        return;
      }
      if (data.active_symbols) {
        const selectedName = symbolSelect.value;
        const wanted = symbolMap[selectedName];
        const found = data.active_symbols.find(s => s.symbol === wanted) ||
          data.active_symbols.find(s => s.display_name === selectedName);
        if (!found) {
          setStatus('Selected market unavailable');
          box.innerHTML = '<strong>Market not available from this feed</strong>Choose another market and try again.';
          return;
        }
        const granularity = tfSeconds[tfSelect.value] || 60;
        candleReq = send({ticks_history:found.symbol, adjust_start_time:1, count:120, end:'latest', style:'candles', granularity, subscribe:1});
        setStatus('Receiving live data…');
      }
      if (data.candles) {
        const candles = data.candles;
        const last = candles[candles.length-1];
        const price = last ? Number(last.close) : NaN;
        box.innerHTML = '<strong>Live feed connected · '+symbolSelect.value+'</strong>'+
          'Latest candle close: '+(Number.isFinite(price)?price.toLocaleString(undefined,{maximumFractionDigits:8}):'waiting')+
          ' · '+tfSelect.value+' · '+candles.length+' candles received. Signal qualification is not enabled yet; no trade recommendation is being generated.';
        setStatus('Live market data connected', true);
      }
      if (data.tick) {
        const price = Number(data.tick.quote);
        const priceText = Number.isFinite(price)?price.toLocaleString(undefined,{maximumFractionDigits:8}):'—';
        box.innerHTML = '<strong>Live feed connected · '+symbolSelect.value+'</strong>Latest price: '+priceText+
          ' · '+tfSelect.value+'. Live quotes are available; strategy qualification and dynamic TP/SL are still pending.';
        setStatus('Live market data connected', true);
      }
    };
    socket.onerror = () => { setStatus('Connection failed'); };
    socket.onclose = () => { active=false; if (!status || !status.textContent.includes('failed')) setStatus('Market feed disconnected'); };
  }
  btn.addEventListener('click', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    connect();
  }, true);
  symbolSelect.addEventListener('change', () => { if (active) connect(); });
  tfSelect.addEventListener('change', () => { if (active) connect(); });
})();