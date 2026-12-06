/* TWOBERICH browser client for the authenticated MT5 bridge.
   Market-data reads are public; only the MT5 publisher requires a token. */
(() => {
  'use strict';
  const BASE_URL = 'https://twoberich-mt5-bridge.onrender.com';

  async function getMarket(symbol, timeframe) {
    const url = BASE_URL + '/api/mt5/market/' +
      encodeURIComponent(String(symbol || '').toUpperCase()) + '/' +
      encodeURIComponent(String(timeframe || '').toUpperCase());
    const response = await fetch(url, { cache: 'no-store', mode: 'cors' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body.detail || ('MT5 bridge returned HTTP ' + response.status));
      error.status = response.status;
      throw error;
    }
    return body;
  }

  window.TWBMT5Bridge = {
    baseUrl: BASE_URL,
    getMarket
  };
})();
