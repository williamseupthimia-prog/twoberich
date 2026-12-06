/* Public read-only browser client for MT4 candles and indicator buffers. */
(() => {
  'use strict';
  const BASE_URL = 'https://twoberich-mt5-bridge.onrender.com';

  async function getMarket(symbol, timeframe) {
    const url = BASE_URL + '/api/mt4/market/' +
      encodeURIComponent(String(symbol || '').toUpperCase()) + '/' +
      encodeURIComponent(String(timeframe || '').toUpperCase());
    const response = await fetch(url, { cache: 'no-store', mode: 'cors' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body.detail || ('MT4 bridge returned HTTP ' + response.status));
      error.status = response.status;
      throw error;
    }
    return body;
  }

  window.TWBMT4Bridge = { baseUrl: BASE_URL, getMarket };
})();
