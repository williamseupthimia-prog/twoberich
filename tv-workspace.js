/* TWOBERICH standalone chart-workspace shell.
   Keeps market/data modules independent while presenting a Supercharts-style workspace. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const bottomNames = ['trading','script','strategy','markets','indicators','analysis'];
  const rightNames = ['watchlist','objects','alerts','details','news'];
  const ALERT_KEY = 'twoberich-chart-alerts-v1';
  let alerts = readAlerts();
  let lastAlertPrice = null;
  let lastAlertSymbol = '';

  function readAlerts() {
    try {
      const value = JSON.parse(localStorage.getItem(ALERT_KEY) || '[]');
      return Array.isArray(value) ? value.filter(item =>
        item && typeof item.symbol === 'string' &&
        Number.isFinite(Number(item.price)) &&
        ['above','below'].includes(item.condition)
      ) : [];
    } catch (_) { return []; }
  }
  function writeAlerts() {
    try { localStorage.setItem(ALERT_KEY, JSON.stringify(alerts)); } catch (_) {}
    renderAlerts();
  }
  function move(selector, targetId) {
    const node = document.querySelector(selector), target = $(targetId);
    if (node && target && node.parentElement !== target) target.appendChild(node);
  }
  function preparePanels() {
    // Move existing working panels into chart-workspace dock tabs.
    move('.rightcol .watch-panel','tvRightWatchlist');
    move('#positionPlannerPanel','tvBottomTrading');
    move('.position-panel','tvBottomTrading');
    move('#backtestPanel','tvBottomStrategy');
    move('#autoScannerCard','tvBottomMarkets');
    move('#mt4IndicatorPanel','tvBottomIndicators');
    move('.lower-grid','tvBottomAnalysis');
    const legacyRight = document.querySelector('.rightcol');
    if (legacyRight) legacyRight.hidden = true;
  }
  function setBottomTab(name) {
    if (!bottomNames.includes(name)) return;
    bottomNames.forEach(tab => {
      const button = document.querySelector('[data-bottom-tab="'+tab+'"]');
      const pane = $('tvBottom'+tab[0].toUpperCase()+tab.slice(1));
      if (button) {
        button.classList.toggle('active',tab===name);
        button.setAttribute('aria-selected',tab===name?'true':'false');
      }
      if (pane) pane.hidden = tab!==name;
    });
    $('tvBottomDock')?.classList.remove('collapsed');
    const script = $('tvScriptEditor');
    if (name==='script' && script && !script.value) {
      try { script.value = localStorage.getItem('twoberich-user-script-v1') || ''; } catch (_) {}
    }
    if (name==='indicators' && window.TWBMT4Indicators) window.TWBMT4Indicators.refresh();
    if (name==='strategy' && $('backtestStatus') && !$('backtestStatus').textContent) {
      $('backtestStatus').textContent='Select a market and run the strategy tester.';
    }
  }
  function setRightTab(name) {
    if (!rightNames.includes(name)) return;
    rightNames.forEach(tab => {
      const button = document.querySelector('[data-right-tab="'+tab+'"]');
      const pane = $('tvRight'+tab[0].toUpperCase()+tab.slice(1));
      if (button) {
        button.classList.toggle('active',tab===name);
        button.setAttribute('aria-selected',tab===name?'true':'false');
      }
      if (pane) pane.hidden = tab!==name;
    });
    if (name==='details') updateDetails();
  }
  function activeTimeframe() {
    const button=document.querySelector('[data-chart-tf].active');
    return button?.dataset.chartTf || $('timeframe')?.value || 'M1';
  }
  function activeSymbol() {
    return $('chartSymbol')?.selectedOptions?.[0]?.textContent?.split(' — ')[0] ||
      $('chartSymbol')?.value || $('chartAsset')?.textContent || '—';
  }
  function numericPrice() {
    const text=String($('livePrice')?.textContent || $('chartLastPrice')?.textContent || '').replace(/,/g,'').trim();
    const value=Number(text.replace(/[^0-9eE.+-]/g,''));
    return Number.isFinite(value) ? value : null;
  }
  function updateDetails() {
    const symbol = $('tvDetailSymbol'); if(symbol) symbol.textContent = activeSymbol();
    const price = $('tvDetailPrice'); if(price) price.textContent = $('livePrice')?.textContent || $('chartLastPrice')?.textContent || '—';
    const connection = $('tvDetailConnection'); if(connection) connection.textContent = $('headerConnection')?.textContent || 'Waiting';
    const timeframe = $('tvDetailTimeframe'); if(timeframe) timeframe.textContent = activeTimeframe();
  }
  function renderAlerts() {
    const root=$('tvAlertList');
    if(!root)return;
    root.textContent='';
    if(!alerts.length){
      const empty=document.createElement('div');
      empty.className='tv-empty-state';
      empty.textContent='No alerts created. Set a price and condition above.';
      root.appendChild(empty);
      return;
    }
    alerts.forEach(alert=>{
      const row=document.createElement('div');
      row.className='tv-alert-row';
      const title=document.createElement('strong');
      title.textContent=alert.symbol+' '+(alert.condition==='above'?'≥':'≤')+' '+alert.price;
      const state=document.createElement('span');
      state.textContent=alert.triggered?'Triggered':'Active';
      const remove=document.createElement('button');
      remove.type='button';remove.className='draw-icon-action danger';remove.textContent='×';
      remove.setAttribute('aria-label','Remove price alert');
      remove.addEventListener('click',()=>{
        alerts=alerts.filter(item=>item.id!==alert.id);
        writeAlerts();
      });
      row.append(title,state,remove);root.appendChild(row);
    });
  }
  function createAlert() {
    const price=Number($('tvAlertPrice')?.value);
    const condition=$('tvAlertCondition')?.value || 'above';
    if(!Number.isFinite(price) || price<=0){
      const input=$('tvAlertPrice');
      if(input){input.setCustomValidity('Enter a valid positive price.');input.reportValidity();input.setCustomValidity('');}
      return;
    }
    alerts.unshift({
      id:'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),
      symbol:String($('chartSymbol')?.value || ''),
      displaySymbol:activeSymbol(),
      price,condition,triggered:false,createdAt:Date.now()
    });
    writeAlerts();
    if($('tvAlertPrice'))$('tvAlertPrice').value='';
  }
  function pollPriceAlerts() {
    const price=numericPrice(),symbol=String($('chartSymbol')?.value || '');
    if(price===null){updateDetails();return;}
    if(symbol!==lastAlertSymbol){lastAlertSymbol=symbol;lastAlertPrice=price;updateDetails();return;}
    if(lastAlertPrice!==null){
      alerts.forEach(alert=>{
        if(alert.triggered || alert.symbol!==symbol)return;
        const crossed=alert.condition==='above'
          ? lastAlertPrice<alert.price && price>=alert.price
          : lastAlertPrice>alert.price && price<=alert.price;
        if(crossed){
          alert.triggered=true;alert.triggeredAt=Date.now();
          const title='TWOBERICH price alert';
          const message=alert.displaySymbol+' crossed '+alert.price;
          if('Notification' in window && Notification.permission==='granted')new Notification(title,{body:message});
          const status=$('headerConnection');
          if(status)status.textContent=message;
        }
      });
      writeAlerts();
    }
    lastAlertPrice=price;
    updateDetails();
  }
  function bind() {
    document.querySelectorAll('[data-bottom-tab]').forEach(button=>{
      button.addEventListener('click',()=>setBottomTab(button.dataset.bottomTab));
    });
    document.querySelectorAll('[data-bottom-tab-link]').forEach(link=>{
      link.addEventListener('click',()=>{
        const target=link.dataset.bottomTabLink;
        if(target)setBottomTab(target);
      });
    });
    document.querySelectorAll('[data-right-tab]').forEach(button=>{
      button.addEventListener('click',()=>setRightTab(button.dataset.rightTab));
    });
    $('tvCreateAlert')?.addEventListener('click',createAlert);
    $('tvBottomCollapse')?.addEventListener('click',()=>{
      const dock=$('tvBottomDock');
      if(!dock)return;
      dock.classList.toggle('collapsed');
      $('tvBottomCollapse').textContent=dock.classList.contains('collapsed')?'Expand':'Collapse';
    });
    $('tvSaveScript')?.addEventListener('click',()=>{
      try {
        localStorage.setItem('twoberich-user-script-v1',$('tvScriptEditor')?.value || '');
        const status=$('tvScriptStatus');
        if(status)status.textContent='Script saved in this browser. Execution/compiler is not enabled in this release.';
      } catch (_) {
        const status=$('tvScriptStatus');
        if(status)status.textContent='Could not save this script in browser storage.';
      }
    });
    $('chartSymbol')?.addEventListener('change',()=>{
      lastAlertSymbol='';lastAlertPrice=null;updateDetails();
    });
    $('timeframe')?.addEventListener('change',updateDetails);
    document.querySelectorAll('[data-chart-tf]').forEach(button=>button.addEventListener('click',updateDetails));
    renderAlerts();
    updateDetails();
    setBottomTab('trading');
    setRightTab('watchlist');
    setInterval(pollPriceAlerts,1000);
  }
  function init() {
    preparePanels();
    bind();
  }
  document.addEventListener('DOMContentLoaded',init);
})();
