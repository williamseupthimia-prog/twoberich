/* TWOBERICH standalone chart-workspace shell.
   Keeps market/data modules independent while presenting a Supercharts-style workspace. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const bottomNames = ['trading','script','strategy','markets','indicators','analysis'];
  const rightNames = ['trade','screener','watchlist','lists','portfolio','heatmap','calendar','options','news','fundamentals','macro','providers','objects','alerts','details','ratings'];
  const rightGroups = {
    markets:['watchlist','screener','heatmap','lists'],
    analysis:['details','ratings','alerts','news','calendar','fundamentals','macro'],
    trading:['trade','portfolio','options','providers'],
    drawings:['objects']
  };
  const rightGroupDefaults = {markets:'watchlist',analysis:'details',trading:'trade',drawings:'objects'};
  const ALERT_KEY = 'twoberich-chart-alerts-v2';
  const ALERT_HISTORY_KEY='twoberich-alert-history-v1';
  const ALERT_CONDITIONS=['above','below','greater','less','pct_up','pct_down','sma_up','sma_down','rsi_high','rsi_low','macd_up','macd_down','trend_up','trend_down'];
  let alerts = readAlerts();
  let alertHistory=readAlertHistory();
  let lastAlertIndicators=null;
  let lastAlertPrice = null;
  let lastAlertSymbol = '';
  const PAPER_KEY='twoberich-paper-trading-v1';
  let paperState=readPaperState();
  let rightDrawerOpen = false;
  function readAlerts() {
    try {
      let raw=localStorage.getItem(ALERT_KEY),legacy=false;
      if(raw===null){
        raw=localStorage.getItem('twoberich-chart-alerts-v1');
        legacy=raw!==null;
      }
      const value=JSON.parse(raw||'[]');
      const restored=Array.isArray(value)?value.filter(item=>{
        if(!item||typeof item.symbol!=='string'||!ALERT_CONDITIONS.includes(item.condition))return false;
        const needsThreshold=['above','below','greater','less','pct_up','pct_down'].includes(item.condition);
        return !needsThreshold||(Number.isFinite(Number(item.price))&&Number(item.price)>0);
      }).map(item=>({
        ...item,
        id:String(item.id||('a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6))),
        symbol:String(item.symbol).toUpperCase(),
        displaySymbol:String(item.displaySymbol||item.symbol),
        price:item.price===null?null:Number(item.price),
        repeat:item.repeat===true,
        triggered:item.triggered===true,
        expiresAt:Number(item.expiresAt)||null,
        basePrice:Number.isFinite(Number(item.basePrice))?Number(item.basePrice):null
      })).slice(0,200):[];
      if(legacy){try{localStorage.setItem(ALERT_KEY,JSON.stringify(restored));}catch(_){}}
      return restored;
    } catch (_) { return []; }
  }
  function readAlertHistory() {
    try {
      const value=JSON.parse(localStorage.getItem(ALERT_HISTORY_KEY)||'[]');
      return Array.isArray(value)?value.filter(item=>item&&typeof item.symbol==='string').slice(0,60):[];
    } catch (_) { return []; }
  }
  function writeAlerts() {
    try { localStorage.setItem(ALERT_KEY, JSON.stringify(alerts)); } catch (_) {}
    renderAlerts();renderAlertHistory();
  }
  function writeAlertHistory() {
    try { localStorage.setItem(ALERT_HISTORY_KEY,JSON.stringify(alertHistory.slice(0,60))); } catch (_) {}
    renderAlertHistory();
  }
  const ALERT_LABELS={
    above:'Price crosses up',below:'Price crosses down',greater:'Price greater than',less:'Price less than',
    pct_up:'Price rises by %',pct_down:'Price falls by %',sma_up:'SMA 20 crosses above SMA 50',
    sma_down:'SMA 20 crosses below SMA 50',rsi_high:'RSI crosses above 70',rsi_low:'RSI crosses below 30',
    macd_up:'MACD crosses above signal',macd_down:'MACD crosses below signal',
    trend_up:'Supertrend turns bullish',trend_down:'Supertrend turns bearish'
  };
  function renderAlertHistory() {
    const root=$('tvAlertHistory');if(!root)return;
    root.textContent='';
    if(!alertHistory.length){const empty=document.createElement('div');empty.className='tv-empty-state';empty.textContent='Triggered alerts will appear here.';root.appendChild(empty);return;}
    alertHistory.slice(0,20).forEach(item=>{
      const row=document.createElement('div');row.className='tv-alert-row';
      const main=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('small');
      title.textContent=(item.displaySymbol||item.symbol)+' · '+(ALERT_LABELS[item.condition]||item.condition);
      detail.textContent=new Date(item.triggeredAt||Date.now()).toLocaleString()+(Number.isFinite(Number(item.price))?' · '+numberText(item.price):'');
      main.append(title,detail);row.appendChild(main);root.appendChild(row);
    });
  }
  function alertThresholdLabel() {
    const condition=$('tvAlertCondition')?.value||'above';
    const needsInput=['above','below','greater','less','pct_up','pct_down'].includes(condition);
    const label=$('tvAlertThresholdLabel');if(label)label.textContent=condition==='pct_up'||condition==='pct_down'?'Change threshold (%)':'Price threshold';
    const input=$('tvAlertPrice');if(input){input.disabled=!needsInput;input.required=needsInput;input.placeholder=condition==='pct_up'||condition==='pct_down'?'e.g. 1.5':'Enter price';}
  }
  function evaluateIndicatorAlert(condition,previous,current) {
    if(!previous||!current)return false;
    if(condition==='sma_up')return Number.isFinite(previous.sma20)&&Number.isFinite(previous.sma50)&&Number.isFinite(current.sma20)&&Number.isFinite(current.sma50)&&previous.sma20<=previous.sma50&&current.sma20>current.sma50;
    if(condition==='sma_down')return Number.isFinite(previous.sma20)&&Number.isFinite(previous.sma50)&&Number.isFinite(current.sma20)&&Number.isFinite(current.sma50)&&previous.sma20>=previous.sma50&&current.sma20<current.sma50;
    if(condition==='rsi_high')return Number.isFinite(previous.rsi)&&Number.isFinite(current.rsi)&&previous.rsi<70&&current.rsi>=70;
    if(condition==='rsi_low')return Number.isFinite(previous.rsi)&&Number.isFinite(current.rsi)&&previous.rsi>30&&current.rsi<=30;
    if(condition==='macd_up')return Number.isFinite(previous.macd)&&Number.isFinite(previous.macdSignal)&&Number.isFinite(current.macd)&&Number.isFinite(current.macdSignal)&&previous.macd<=previous.macdSignal&&current.macd>current.macdSignal;
    if(condition==='macd_down')return Number.isFinite(previous.macd)&&Number.isFinite(previous.macdSignal)&&Number.isFinite(current.macd)&&Number.isFinite(current.macdSignal)&&previous.macd>=previous.macdSignal&&current.macd<current.macdSignal;
    if(condition==='trend_up')return previous.supertrendTrend==='bear'&&current.supertrendTrend==='bull';
    if(condition==='trend_down')return previous.supertrendTrend==='bull'&&current.supertrendTrend==='bear';
    return false;
  }
  function alertIsIndicator(condition) { return ['sma_up','sma_down','rsi_high','rsi_low','macd_up','macd_down','trend_up','trend_down'].includes(condition); }
  function alertIsPercent(condition) { return condition==='pct_up'||condition==='pct_down'; }
  function alertIsPrice(condition) { return ['above','below','greater','less'].includes(condition); }
  function triggerAlert(alert,price) {
    alert.triggered=true;alert.triggeredAt=Date.now();
    const event={symbol:alert.symbol,displaySymbol:alert.displaySymbol,condition:alert.condition,price:Number(price),triggeredAt:alert.triggeredAt};
    alertHistory.unshift(event);alertHistory=alertHistory.slice(0,60);writeAlertHistory();
    const title='TWOBERICH alert';
    const message=(alert.displaySymbol||alert.symbol)+' · '+(ALERT_LABELS[alert.condition]||alert.condition);
    if('Notification' in window&&Notification.permission==='granted')new Notification(title,{body:message});
    const status=$('headerConnection');if(status)status.textContent=message;
    const panelStatus=$('tvAlertStatus');if(panelStatus)panelStatus.textContent=message;
  }
  function alertHasRearmed(alert,price,indicatorSnapshot) {
    if(!alert.repeat||!alert.triggered)return false;
    if(alert.condition==='above'||alert.condition==='greater')return price<alert.price;
    if(alert.condition==='below'||alert.condition==='less')return price>alert.price;
    if(alert.condition==='pct_up')return price<alert.basePrice*(1+alert.price/100);
    if(alert.condition==='pct_down')return price>alert.basePrice*(1-alert.price/100);
    if(alertIsIndicator(alert.condition)){
      const reverse={sma_up:'sma_down',sma_down:'sma_up',rsi_high:'rsi_low',rsi_low:'rsi_high',macd_up:'macd_down',macd_down:'macd_up',trend_up:'trend_down',trend_down:'trend_up'}[alert.condition];
      return evaluateIndicatorAlert(reverse,alert.lastIndicatorSnapshot,indicatorSnapshot);
    }
    return false;
  }
  function move(selector, targetId) {
    const node = document.querySelector(selector), target = $(targetId);
    if (node && target && node.parentElement !== target) target.appendChild(node);
  }
  function preparePanels() {
    // Place each working tool in a named workspace instead of leaving legacy panels scattered below the chart.
    move('.rightcol .watch-panel','tvRightWatchlist');
    move('#backtestPanel','tvBottomStrategy');
    move('#mt4IndicatorPanel','tvBottomIndicators');
    move('.lower-grid','tvBottomAnalysis');
    move('.position-panel','tvBottomAnalysis');
    move('#autoScannerCard','tvBottomAnalysis');
    const legacyRight=document.querySelector('.rightcol');
    if(legacyRight)legacyRight.hidden=true;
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
  function groupForRightTab(name) {
    return Object.keys(rightGroups).find(group=>rightGroups[group].includes(name))||'markets';
  }
  function syncRightGroupNav(group) {
    Object.keys(rightGroups).forEach(key=>{
      const button=document.querySelector('[data-right-group="'+key+'"]');
      if(button){
        button.classList.toggle('active',key===group);
        button.setAttribute('aria-pressed',key===group?'true':'false');
      }
      const nav=document.querySelector('[data-right-group-nav="'+key+'"]');
      if(nav)nav.hidden=key!==group;
    });
  }
  function setRightGroup(group) {
    if(!Object.prototype.hasOwnProperty.call(rightGroups,group))return;
    setRightTab(rightGroupDefaults[group]);
  }
  function setRightTab(name) {
    if(!rightNames.includes(name))return;
    const group=groupForRightTab(name);
    syncRightGroupNav(group);
    rightNames.forEach(tab=>{
      const button=document.querySelector('[data-right-tab="'+tab+'"]');
      const pane=$('tvRight'+tab[0].toUpperCase()+tab.slice(1));
      if(button){
        button.classList.toggle('active',tab===name);
        button.setAttribute('aria-selected',tab===name?'true':'false');
      }
      if(pane)pane.hidden=tab!==name;
    });
    const sidebar=$('tvRightSidebar');
    if(sidebar)sidebar.classList.add('open');
    rightDrawerOpen=true;
    const title=$('tvRightDrawerTitle');
    if(title)title.textContent=({
      trade:'Paper trading',screener:'Market screener',watchlist:'Watchlist',lists:'Saved watchlists',
      portfolio:'Portfolio tracker',heatmap:'Market heatmap',calendar:'Economic & earnings calendar',
      options:'Options chain',news:'Market news',fundamentals:'Company fundamentals',
      macro:'Macro & yield data',providers:'Data providers',objects:'Object tree',
      alerts:'Price alerts',details:'Symbol details',ratings:'Technical analysis summary'
    })[name]||name;
    if(name==='details')updateDetails();
    if(name==='ratings')renderTechnicalRatings();
  }
  function closeRightDrawer() {
    rightNames.forEach(tab=>{
      const button=document.querySelector('[data-right-tab="'+tab+'"]');
      const pane=$('tvRight'+tab[0].toUpperCase()+tab.slice(1));
      if(button){button.classList.remove('active');button.setAttribute('aria-selected','false');}
      if(pane)pane.hidden=true;
    });
    Object.keys(rightGroups).forEach(group=>{
      const button=document.querySelector('[data-right-group="'+group+'"]');
      if(button){button.classList.remove('active');button.setAttribute('aria-pressed','false');}
    });
    $('tvRightSidebar')?.classList.remove('open');
    rightDrawerOpen=false;
  }
  function activeTimeframe() {
    const button=document.querySelector('[data-chart-tf].active');
    return button?.dataset.chartTf || $('timeframe')?.value || 'M1';
  }
  function activeSymbolCode() { return window.TWBExternalChart?.active===true?window.TWBExternalChart.symbol:String($('chartSymbol')?.value||''); }
  function activeSymbol() { return window.TWBExternalChart?.active===true?window.TWBExternalChart.displayName||window.TWBExternalChart.symbol:$('chartSymbol')?.selectedOptions?.[0]?.textContent?.split(' — ')[0]||$('chartSymbol')?.value||$('chartAsset')?.textContent||'—';
  }
  function numericPrice() {
    const text=String($('livePrice')?.textContent || $('chartLastPrice')?.textContent || '').replace(/,/g,'').trim();
    const value=Number(text.replace(/[^0-9eE.+-]/g,''));
    return Number.isFinite(value) ? value : null;
  }
  function ratingLabel(score,total) {
    if(!total)return {label:'No rating',kind:'neutral'};
    const ratio=score/total;
    return ratio>=.6?{label:'Buy',kind:'buy'}:ratio<=.4?{label:'Sell',kind:'sell'}:{label:'Neutral',kind:'neutral'};
  }
  function voteChip(label,result) {
    const node=document.createElement('div');node.className='mt-rating-chip '+result.kind;
    const small=document.createElement('small');small.textContent=label;
    const strong=document.createElement('strong');strong.textContent=result.label;
    node.append(small,strong);return node;
  }
  function renderTechnicalRatings() {
    const snapshot=window.TWBChart?.getIndicatorSnapshot?.();
    const total=$('tvRatingTotal'),ma=$('tvMaRating'),osc=$('tvOscRating'),trend=$('tvTrendRating');
    if(!total||!ma||!osc||!trend)return;
    [ma,osc,trend].forEach(node=>node.textContent='');
    if(!snapshot){
      total.textContent='Waiting for chart history';
      [ma,osc,trend].forEach(node=>node.appendChild(voteChip('Status',{label:'Waiting',kind:'neutral'})));
      return;
    }
    const score=(tests)=>{let valid=tests.filter(t=>t!==null),buy=valid.filter(Boolean).length;return {buy,total:valid.length,...ratingLabel(buy,valid.length)};};
    const maVote=score([
      Number.isFinite(snapshot.close)&&Number.isFinite(snapshot.sma20)?snapshot.close>snapshot.sma20:null,
      Number.isFinite(snapshot.close)&&Number.isFinite(snapshot.sma50)?snapshot.close>snapshot.sma50:null,
      Number.isFinite(snapshot.sma20)&&Number.isFinite(snapshot.sma50)?snapshot.sma20>snapshot.sma50:null,
      Number.isFinite(snapshot.ema20)&&Number.isFinite(snapshot.ema50)?snapshot.ema20>snapshot.ema50:null
    ]);
    const oscVote=score([
      Number.isFinite(snapshot.rsi)?snapshot.rsi>=50:null,
      Number.isFinite(snapshot.macd)&&Number.isFinite(snapshot.macdSignal)?snapshot.macd>snapshot.macdSignal:null,
      Number.isFinite(snapshot.stochastic)?snapshot.stochastic>=50:null,
      Number.isFinite(snapshot.stochastic)&&Number.isFinite(snapshot.stochasticSignal)?snapshot.stochastic>snapshot.stochasticSignal:null
    ]);
    const trendVote=score([
      snapshot.supertrendTrend? snapshot.supertrendTrend==='bull':null,
      Number.isFinite(snapshot.close)&&Number.isFinite(snapshot.sma20)?snapshot.close>snapshot.sma20:null
    ]);
    const overall=score([
      ...Array(maVote.total).fill(null).map((_,i)=>i<maVote.buy),
      ...Array(oscVote.total).fill(null).map((_,i)=>i<oscVote.buy),
      ...Array(trendVote.total).fill(null).map((_,i)=>i<trendVote.buy)
    ]);
    total.textContent=overall.label.toUpperCase()+' · '+overall.buy+'/'+overall.total+' bullish votes';
    const maDescriptor={label:maVote.label,kind:maVote.kind},oscDescriptor={label:oscVote.label,kind:oscVote.kind},trendDescriptor={label:trendVote.label,kind:trendVote.kind};
    ma.append(voteChip('Moving averages',maDescriptor),voteChip('SMA 20',ratingLabel(Number(snapshot.close)>Number(snapshot.sma20)?1:0,Number.isFinite(snapshot.sma20)?1:0)),voteChip('EMA 20/50',ratingLabel(Number(snapshot.ema20)>Number(snapshot.ema50)?1:0,Number.isFinite(snapshot.ema20)&&Number.isFinite(snapshot.ema50)?1:0)));
    osc.append(voteChip('Oscillators',oscDescriptor),voteChip('RSI 14',ratingLabel(Number(snapshot.rsi)>=50?1:0,Number.isFinite(snapshot.rsi)?1:0)),voteChip('MACD',ratingLabel(Number(snapshot.macd)>Number(snapshot.macdSignal)?1:0,Number.isFinite(snapshot.macd)&&Number.isFinite(snapshot.macdSignal)?1:0)));
    trend.append(voteChip('Trend',trendDescriptor),voteChip('Supertrend',ratingLabel(snapshot.supertrendTrend==='bull'?1:0,snapshot.supertrendTrend?1:0)),voteChip('Close vs SMA',ratingLabel(Number(snapshot.close)>Number(snapshot.sma20)?1:0,Number.isFinite(snapshot.close)&&Number.isFinite(snapshot.sma20)?1:0)));
  }
  function updateDetails() {
    const symbol = $('tvDetailSymbol'); if(symbol) symbol.textContent = activeSymbol();
    const price = $('tvDetailPrice'); if(price) price.textContent = $('livePrice')?.textContent || $('chartLastPrice')?.textContent || '—';
    renderTechnicalRatings();
    const connection = $('tvDetailConnection'); if(connection) connection.textContent = $('headerConnection')?.textContent || 'Waiting';
    const timeframe = $('tvDetailTimeframe'); if(timeframe) timeframe.textContent = activeTimeframe();
  }
  function readPaperState() {
    try {
      const raw=JSON.parse(localStorage.getItem(PAPER_KEY)||'null');
      if(raw&&typeof raw==='object')return {
        balance:Number.isFinite(Number(raw.balance))?Number(raw.balance):10000,
        positions:Array.isArray(raw.positions)?raw.positions:[],
        pending:Array.isArray(raw.pending)?raw.pending:[],
        history:Array.isArray(raw.history)?raw.history.slice(0,100):[]
      };
    } catch (_) {}
    return {balance:10000,positions:[],pending:[],history:[]};
  }
  function savePaperState() {
    try { localStorage.setItem(PAPER_KEY,JSON.stringify(paperState)); } catch (_) {}
  }
  function paperPnl(position,price) {
    const direction=position.side==='BUY'?1:-1;
    return (Number(price)-Number(position.entry))*Number(position.quantity)*direction;
  }
  function numberText(value) {
    const n=Number(value);
    return Number.isFinite(n)?n.toFixed(2):'—';
  }
  function paperEmpty(root,message) {
    const node=document.createElement('div');node.className='tv-paper-empty';node.textContent=message;root.appendChild(node);
  }
  function paperRow(root,title,detail,value,actionText,action) {
    const row=document.createElement('div');row.className='tv-paper-row';
    const main=document.createElement('div');
    const strong=document.createElement('strong');strong.textContent=title;
    const small=document.createElement('small');small.textContent=detail;
    main.append(strong,small);
    const amount=document.createElement('strong');amount.textContent=value.text;amount.className=value.className||'';
    row.append(main,amount);
    if(actionText){
      const button=document.createElement('button');button.type='button';button.textContent=actionText;button.addEventListener('click',action);
      row.appendChild(button);
    }
    root.appendChild(row);
  }
  function renderPaperTrading(price=numericPrice(),symbol=activeSymbolCode()) {
    const balance=$('tvPaperBalance'),equity=$('tvPaperEquity'),open=$('tvPaperOpenPnl');
    const positionsRoot=$('tvPaperPositions'),pendingRoot=$('tvPaperPending'),historyRoot=$('tvPaperHistory');
    if(!balance||!positionsRoot||!pendingRoot||!historyRoot)return;
    let floating=0;
    paperState.positions.forEach(position=>{
      const mark=position.symbol===symbol&&Number.isFinite(price)?price:Number(position.lastPrice??position.entry);
      if(Number.isFinite(mark))floating+=paperPnl(position,mark);
    });
    balance.textContent=numberText(paperState.balance);
    equity.textContent=numberText(paperState.balance+floating);
    open.textContent=(floating>=0?'+':'')+numberText(floating);
    open.style.color=floating>=0?'#38c8a5':'#ef6d7a';
    $('tvPaperSymbol').textContent=activeSymbol();
    $('tvPaperPrice').textContent=Number.isFinite(price)?numberText(price):'Waiting for live price';
    positionsRoot.textContent='';
    if(!paperState.positions.length)paperEmpty(positionsRoot,'No open paper positions.');
    paperState.positions.forEach(position=>{
      const mark=position.symbol===symbol&&Number.isFinite(price)?price:Number(position.lastPrice??position.entry);
      const pnl=paperPnl(position,mark);
      paperRow(positionsRoot,position.symbol+' · '+position.side,
        'Qty '+position.quantity+' · Entry '+numberText(position.entry)+' · Mark '+numberText(mark),
        {text:(pnl>=0?'+':'')+numberText(pnl),className:pnl>=0?'profit':'loss'},
        'Close',()=>closePaperPosition(position.id,mark,'Manual close'));
    });
    pendingRoot.textContent='';
    if(!paperState.pending.length)paperEmpty(pendingRoot,'No pending paper orders.');
    paperState.pending.forEach(order=>{
      paperRow(pendingRoot,order.symbol+' · '+order.side+' '+order.type,
        'Qty '+order.quantity+' · Trigger '+numberText(order.entry),
        {text:'Pending'},'Cancel',()=>{paperState.pending=paperState.pending.filter(item=>item.id!==order.id);savePaperState();renderPaperTrading();});
    });
    historyRoot.textContent='';
    if(!paperState.history.length)paperEmpty(historyRoot,'Closed paper trades appear here.');
    paperState.history.slice(0,12).forEach(item=>{
      paperRow(historyRoot,item.symbol+' · '+item.side,
        (item.reason||'Closed')+' · '+new Date(item.closedAt).toLocaleString(),
        {text:(item.pnl>=0?'+':'')+numberText(item.pnl),className:item.pnl>=0?'profit':'loss'});
    });
  }
  function closePaperPosition(id,price,reason) {
    const index=paperState.positions.findIndex(position=>position.id===id);
    if(index<0)return;
    const position=paperState.positions[index],pnl=paperPnl(position,price);
    paperState.balance+=pnl;
    paperState.history.unshift({...position,exit:Number(price),pnl,reason,closedAt:Date.now()});
    paperState.history=paperState.history.slice(0,100);
    paperState.positions.splice(index,1);
    savePaperState();renderPaperTrading();
    const status=$('tvPaperStatus');if(status)status.textContent=position.symbol+' paper position closed · '+reason+' · P/L '+numberText(pnl)+' price units.';
  }
  function processPaperTrading(price,symbol) {
    if(!Number.isFinite(price)||!symbol)return;
    const pendingKeep=[];
    paperState.pending.forEach(order=>{
      if(order.symbol!==symbol){pendingKeep.push(order);return;}
      const triggered=order.type==='LIMIT'
        ? (order.side==='BUY'?price<=order.entry:price>=order.entry)
        : (order.side==='BUY'?price>=order.entry:price<=order.entry);
      if(triggered){
        paperState.positions.push({...order,id:'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),openedAt:Date.now()});
        const status=$('tvPaperStatus');if(status)status.textContent='Pending '+order.type+' paper order filled from the live quote.';
      }else pendingKeep.push(order);
    });
    paperState.pending=pendingKeep;
    const toClose=[];
    paperState.positions.forEach(position=>{
      if(position.symbol!==symbol)return;
      position.lastPrice=price;
      const stop=Number(position.stop),target=Number(position.target);
      if(Number.isFinite(stop)&&stop>0){
        if(position.side==='BUY'&&price<=stop)toClose.push([position.id,stop,'Stop loss']);
        if(position.side==='SELL'&&price>=stop)toClose.push([position.id,stop,'Stop loss']);
      }
      if(Number.isFinite(target)&&target>0){
        if(position.side==='BUY'&&price>=target)toClose.push([position.id,target,'Take profit']);
        if(position.side==='SELL'&&price<=target)toClose.push([position.id,target,'Take profit']);
      }
    });
    toClose.forEach(([id,exit,reason])=>closePaperPosition(id,exit,reason));
    savePaperState();renderPaperTrading(price,symbol);
  }
  function placePaperOrder() {
    const symbol=activeSymbolCode(),price=numericPrice();
    const side=$('tvPaperSide')?.value||'BUY',type=$('tvPaperOrderType')?.value||'MARKET';
    const quantity=Number($('tvPaperQuantity')?.value);
    const inputPrice=Number($('tvPaperEntry')?.value);
    const stopText=$('tvPaperStop')?.value, targetText=$('tvPaperTarget')?.value;
    const stop=stopText===''?null:Number(stopText),target=targetText===''?null:Number(targetText);
    const entry=type==='MARKET'?price:inputPrice;
    const status=$('tvPaperStatus');
    const fail=message=>{if(status)status.textContent=message;};
    if(!symbol)return fail('Choose a market first.');
    if(!Number.isFinite(price))return fail('Waiting for a live market price. No paper order placed.');
    if(!Number.isFinite(quantity)||quantity<=0)return fail('Enter a quantity greater than zero.');
    if(!Number.isFinite(entry)||entry<=0)return fail(type==='MARKET'?'Live price is not available.':'Enter a valid order trigger price.');
    if(stop!==null&&!Number.isFinite(stop)||target!==null&&!Number.isFinite(target))return fail('Stop-loss and take-profit must be valid prices.');
    if(stop!==null&&(side==='BUY'?stop>=entry:stop<=entry))return fail('Stop-loss is on the wrong side of the entry price.');
    if(target!==null&&(side==='BUY'?target<=entry:target>=entry))return fail('Take-profit is on the wrong side of the entry price.');
    const order={id:'o'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),symbol,side,type,quantity,entry,stop,target,createdAt:Date.now()};
    if(type==='MARKET'){
      paperState.positions.unshift({...order,id:'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),openedAt:Date.now()});
      fail('Paper '+side+' opened at '+numberText(price)+'. This is a simulation; no real order was sent.');
    }else{
      paperState.pending.unshift(order);
      fail('Paper '+type+' order is waiting for its live price trigger.');
    }
    savePaperState();renderPaperTrading(price,symbol);
  }
  function bindPaperTrading() {
    $('tvPaperPlace')?.addEventListener('click',placePaperOrder);
    $('tvPaperOrderType')?.addEventListener('change',()=>{
      const market=$('tvPaperOrderType').value==='MARKET';
      const entry=$('tvPaperEntry');
      if(entry){entry.disabled=market;entry.placeholder=market?'Filled at current live price':'Enter trigger price';}
    });
    renderPaperTrading();
  }
  function renderAlerts() {
    const root=$('tvAlertList');if(!root)return;
    root.textContent='';
    if(!alerts.length){const empty=document.createElement('div');empty.className='tv-empty-state';empty.textContent='No active alerts. Add a price or indicator condition above.';root.appendChild(empty);return;}
    alerts.forEach(alert=>{
      const row=document.createElement('div');row.className='tv-alert-row';
      const main=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('small'),state=document.createElement('span');
      title.textContent=(alert.displaySymbol||alert.symbol)+' · '+(ALERT_LABELS[alert.condition]||alert.condition)+(alertIsPrice(alert.condition)||alertIsPercent(alert.condition)?' · '+alert.price+(alertIsPercent(alert.condition)?'%':''):'');
      detail.textContent=(alert.repeat?'Repeating':'One-shot')+(alert.expiresAt?' · Expires '+new Date(alert.expiresAt).toLocaleString():' · No expiry');
      state.textContent=alert.triggered?'Triggered':'Active';
      main.append(title,detail);
      const remove=document.createElement('button');remove.type='button';remove.className='draw-icon-action danger';remove.textContent='×';remove.setAttribute('aria-label','Remove alert');
      remove.addEventListener('click',()=>{alerts=alerts.filter(item=>item.id!==alert.id);writeAlerts();});
      row.append(main,state,remove);root.appendChild(row);
    });
  }
  function createAlert() {
    const condition=$('tvAlertCondition')?.value||'above';
    const needsPrice=alertIsPrice(condition)||alertIsPercent(condition);
    const price=needsPrice?Number($('tvAlertPrice')?.value):null;
    if(needsPrice&&(!Number.isFinite(price)||price<=0)){
      const input=$('tvAlertPrice');if(input){input.setCustomValidity('Enter a valid positive threshold.');input.reportValidity();input.setCustomValidity('');}return;
    }
    const symbol=activeSymbolCode();
    const current=numericPrice();
    if(!symbol)return;
    if(!alertIsIndicator(condition)&&!Number.isFinite(current)){showToast('Wait for a valid price before creating this alert.');return;}
    if(alertIsPercent(condition)&&!Number.isFinite(current)){showToast('A baseline live quote is required for a percentage alert.');return;}
    const expiry=Number($('tvAlertExpiry')?.value||0);
    alerts.unshift({
      id:'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),
      symbol,displaySymbol:activeSymbol(),price,condition,
      basePrice:current,repeat:$('tvAlertRepeat')?.checked===true,
      triggered:false,createdAt:Date.now(),expiresAt:expiry?Date.now()+expiry:null,
      lastIndicatorSnapshot:window.TWBChart?.getIndicatorSnapshot?.()||null
    });
    writeAlerts();
    if($('tvAlertPrice'))$('tvAlertPrice').value='';
    const panelStatus=$('tvAlertStatus');if(panelStatus)panelStatus.textContent='Alert saved locally for '+activeSymbol()+'.';
  }
  function pollPriceAlerts() {
    const price=numericPrice(),symbol=String($('chartSymbol')?.value||'');
    if(price===null){updateDetails();renderPaperTrading(null,symbol);return;}
    processPaperTrading(price,symbol);
    const snapshot=window.TWBChart?.getIndicatorSnapshot?.()||null;
    if(symbol!==lastAlertSymbol){
      lastAlertSymbol=symbol;lastAlertPrice=price;lastAlertIndicators=snapshot;updateDetails();return;
    }
    const now=Date.now();let changed=false;
    alerts=alerts.filter(alert=>{
      if(alert.expiresAt&&now>=alert.expiresAt){
        alertHistory.unshift({symbol:alert.symbol,displaySymbol:alert.displaySymbol,condition:alert.condition,price,triggeredAt:now,expired:true});
        changed=true;return false;
      }
      if(alert.symbol!==symbol)return true;
      if(alert.repeat&&alert.triggered&&alertHasRearmed(alert,price,snapshot)){
        alert.triggered=false;alert.lastIndicatorSnapshot=snapshot;changed=true;
      }
      if(alert.triggered)return true;
      let hit=false;
      switch(alert.condition){
        case 'above': hit=lastAlertPrice<alert.price&&price>=alert.price;break;
        case 'below': hit=lastAlertPrice>alert.price&&price<=alert.price;break;
        case 'greater': hit=price>alert.price;break;
        case 'less': hit=price<alert.price;break;
        case 'pct_up': hit=price>=alert.basePrice*(1+alert.price/100)&&lastAlertPrice<alert.basePrice*(1+alert.price/100);break;
        case 'pct_down': hit=price<=alert.basePrice*(1-alert.price/100)&&lastAlertPrice>alert.basePrice*(1-alert.price/100);break;
        default: hit=evaluateIndicatorAlert(alert.condition,lastAlertIndicators,snapshot);break;
      }
      if(hit){triggerAlert(alert,price);alert.lastIndicatorSnapshot=snapshot;changed=true;}
      else if(alertIsIndicator(alert.condition))alert.lastIndicatorSnapshot=snapshot;
      return true;
    });
    if(changed){alertHistory=alertHistory.slice(0,60);writeAlertHistory();writeAlerts();}
    lastAlertPrice=price;lastAlertIndicators=snapshot;updateDetails();
  }
  function renderScreener() {
    const body=$('tvScreenerRows');
    const search=String($('tvScreenerSearch')?.value||'').trim().toLowerCase();
    const category=String($('tvScreenerCategory')?.value||'');
    const source=$('chartSymbol');
    if(!body||!source)return;
    const options=[...source.options].filter(option=>option.value);
    const categories=[...new Set(options.map(option=>option.parentElement?.tagName==='OPTGROUP'?option.parentElement.label:'Other'))].sort();
    const filter=$('tvScreenerCategory');
    if(filter && filter.dataset.loaded!=='1'){
      categories.forEach(name=>{
        const opt=document.createElement('option');opt.value=name;opt.textContent=name;filter.appendChild(opt);
      });
      filter.dataset.loaded='1';
    }
    const rows=options.filter(option=>{
      const group=option.parentElement?.tagName==='OPTGROUP'?option.parentElement.label:'Other';
      const text=(option.value+' '+option.textContent+' '+group).toLowerCase();
      return (!search||text.includes(search))&&(!category||group===category);
    });
    body.textContent='';
    if(!rows.length){
      const row=document.createElement('tr'),cell=document.createElement('td');
      cell.colSpan=4;cell.textContent='No symbols match this filter.';row.appendChild(cell);body.appendChild(row);return;
    }
    rows.forEach(option=>{
      const group=option.parentElement?.tagName==='OPTGROUP'?option.parentElement.label:'Other';
      const row=document.createElement('tr');
      const symbol=document.createElement('td');symbol.textContent=option.value;
      const instrument=document.createElement('td');instrument.textContent=option.textContent;
      const market=document.createElement('td');market.textContent=group;
      const action=document.createElement('td');
      const button=document.createElement('button');button.type='button';button.className='tv-screener-open';button.textContent='Open chart';
      button.addEventListener('click',()=>{
        source.value=option.value;
        source.dispatchEvent(new Event('change',{bubbles:true}));
        $('chartSymbol')?.dispatchEvent(new Event('change',{bubbles:true}));
        $('chartScanBtn')?.click();
      });
      action.appendChild(button);row.append(symbol,instrument,market,action);body.appendChild(row);
    });
  }
  function syncTopSymbol() {
    const source=$('chartSymbol'),top=$('tvTopSymbolSelect');
    if(!source||!top)return;
    const current=source.value;
    top.textContent='';
    [...source.children].forEach(child=>top.appendChild(child.cloneNode(true)));
    top.value=current;
    if(!top.value && top.options.length)top.selectedIndex=0;
    updateChartHeader();
  }
  function updateChartHeader() {
    const source=$('chartSymbol');
    const option=source?.selectedOptions?.[0];
    const external=window.TWBExternalChart?.active===true?window.TWBExternalChart:null;
    const symbol=external?.symbol||source?.value||'';
    const title=$('tvChartTitle');
    if(title)title.textContent=symbol||'Select a market';
    const subtitle=$('tvChartSubtitle');
    if(subtitle)subtitle.textContent=external?.source||option?.textContent?.trim()||'Deriv · chart feed';
    const statusText=String($('chartStatus')?.textContent||'Waiting for market data');
    const state=$('tvChartFeedState');
    if(state)state.textContent=/connected|live|streaming/i.test(statusText)?'● Live':'Waiting';
    const last=$('tvLastQuote');
    if(last)last.textContent=$('livePrice')?.textContent||'—';
  }
  function showToast(message) {
    const node=$('tvToast');if(!node)return;
    node.textContent=message;node.classList.add('show');
    clearTimeout(node._hideTimer);
    node._hideTimer=setTimeout(()=>node.classList.remove('show'),2600);
  }
  function saveLayout() {
    const state={
      symbol:$('chartSymbol')?.value||'',
      timeframe:$('timeframe')?.value||'M5',
      chartType:document.querySelector('[data-chart-type].active')?.dataset.chartType||'Candles',
      sma20:$('toggleSma20')?.checked===true,
      sma50:$('toggleSma50')?.checked===true
    };
    try {
      localStorage.setItem('twoberich-layout-v2',JSON.stringify(state));
      const button=$('tvSaveLayout');if(button)button.innerHTML='Saved <small>Locally</small>';
      showToast('Chart layout saved in this browser.');
    } catch (_) { showToast('Could not save this layout in browser storage.'); }
  }
  function updateReplayControls(info) {
    const slider=$('tvReplaySlider'),progress=$('tvReplayProgress');
    if(!info)return;
    if(slider){slider.max=Math.max(0,info.total-1);slider.value=Math.max(0,info.index);}
    if(progress)progress.textContent=(info.index+1)+' / '+info.total;
    const play=$('tvReplayPlay');if(play)play.textContent=info.playing?'Ⅱ Pause':'▶ Play';
  }
  function syncIndicatorMenu() {
    [['tvSma20','toggleSma20'],['tvSma50','toggleSma50']].forEach(([id,source])=>{if($(id))$(id).checked=$(source)?.checked===true;});
    const map={ema20:'tvEma20',ema50:'tvEma50',bollinger:'tvBollinger',wma20:'tvWma20',hma20:'tvHma20',donchian:'tvDonchian',supertrend:'tvSupertrend',keltner:'tvKeltner',vwap:'tvVwap',ichimoku:'tvIchimoku',parabolicSar:'tvParabolicSar'};
    Object.entries(map).forEach(([key,id])=>{if($(id))$(id).checked=window.TWBChart?.getIndicatorState?.(key)===true;});
    const active=window.TWBChart?.getOscillator?.()||'none';
    document.querySelectorAll('input[name="tvOscillator"]').forEach(input=>input.checked=input.value===active);
  }
  function bindReplayControls() {
    $('tvReplayBtn')?.addEventListener('click',()=>{
      const controls=$('tvReplayControls');
      if(!controls)return;
      if(controls.hidden){
        controls.hidden=false;
        const info=window.TWBChart?.startReplay?.();
        if(!info){showToast('Load historical candles before starting Bar Replay.');controls.hidden=true;return;}
        updateReplayControls(info);
      } else {
        controls.hidden=true;
        window.TWBChart?.stopReplay?.();
      }
    });
    $('tvReplayPlay')?.addEventListener('click',()=>{
      const info=window.TWBChart?.toggleReplay?.(Number($('tvReplaySpeed')?.value||1));
      updateReplayControls(info);
    });
    $('tvReplayStep')?.addEventListener('click',()=>{
      updateReplayControls(window.TWBChart?.stepReplay?.());
    });
    $('tvReplaySlider')?.addEventListener('input',event=>{
      updateReplayControls(window.TWBChart?.seekReplay?.(Number(event.target.value)));
    });
    $('tvReplayStop')?.addEventListener('click',()=>{
      const info=window.TWBChart?.stopReplay?.();
      $('tvReplayControls').hidden=true;
      updateReplayControls(info);
    });
    window.addEventListener('twoberich:replaystate',event=>updateReplayControls(event.detail));
  }
  function bindReferenceToolbar() {
    const topSymbol=$('tvTopSymbolSelect'),source=$('chartSymbol');
    topSymbol?.addEventListener('change',()=>{
      if(!source)return;
      source.value=topSymbol.value;
      source.dispatchEvent(new Event('change',{bubbles:true}));
      $('chartScanBtn')?.click();
    });
    source?.addEventListener('change',()=>{syncTopSymbol();updateChartHeader();});
    if(source && typeof MutationObserver==='function')new MutationObserver(syncTopSymbol).observe(source,{childList:true,subtree:true});
    syncTopSymbol();
    $('tvTopAddWatch')?.addEventListener('click',()=>$('addToWatchlist')?.click());
    $('tvUndo')?.addEventListener('click',()=>$('drawUndo')?.click());
    $('tvRedo')?.addEventListener('click',()=>$('drawRedo')?.click());
    $('tvAlertBtn')?.addEventListener('click',()=>setRightTab('alerts'));
    $('tvIndicatorsBtn')?.addEventListener('click',()=>{
      const menu=$('tvIndicatorMenu'),button=$('tvIndicatorsBtn');
      if(!menu)return;
      menu.hidden=!menu.hidden;
      button?.setAttribute('aria-expanded',menu.hidden?'false':'true');
      if(!menu.hidden)syncIndicatorMenu();
    });
    $('tvScaleBtn')?.addEventListener('click',()=>{
      const menu=$('tvScaleMenu'),button=$('tvScaleBtn');if(!menu)return;
      menu.hidden=!menu.hidden;button?.setAttribute('aria-expanded',menu.hidden?'false':'true');
      if(!menu.hidden){
        const state=window.TWBChart?.getPriceScaleState?.()||{};
        if($('tvInvertScale'))$('tvInvertScale').checked=!!state.inverted;
        if($('tvAutoScale'))$('tvAutoScale').checked=state.autoScale!==false;
      }
    });
    document.querySelectorAll('[data-scale-mode]').forEach(button=>button.addEventListener('click',()=>{
      window.TWBChart?.setPriceScaleMode?.(button.dataset.scaleMode);
      document.querySelectorAll('[data-scale-mode]').forEach(item=>item.classList.toggle('active',item===button));
      $('tvScaleMenu').hidden=true;
    }));
    $('tvInvertScale')?.addEventListener('change',event=>window.TWBChart?.setPriceScaleInverted?.(event.target.checked));
    $('tvAutoScale')?.addEventListener('change',event=>window.TWBChart?.setPriceScaleAuto?.(event.target.checked));
    $('tvChartStyleBtn')?.addEventListener('click',()=>{
      const menu=$('tvChartStyleMenu'),button=$('tvChartStyleBtn');
      if(!menu)return;
      menu.hidden=!menu.hidden;
      button?.setAttribute('aria-expanded',menu.hidden?'false':'true');
    });
    document.querySelectorAll('[data-tv-chart-type]').forEach(button=>button.addEventListener('click',()=>{
      window.TWBChart?.setType?.(button.dataset.tvChartType);
      document.querySelectorAll('[data-tv-chart-type]').forEach(item=>item.classList.toggle('active',item===button));
      $('tvChartStyleMenu').hidden=true;
    }));
    const indicatorPairs=[['tvSma20','toggleSma20'],['tvSma50','toggleSma50']];
    indicatorPairs.forEach(([visibleId,engineId])=>{
      $(visibleId)?.addEventListener('change',event=>{
        const hidden=$(engineId);if(!hidden)return;
        hidden.checked=event.target.checked;
        hidden.dispatchEvent(new Event('change',{bubbles:true}));
      });
    });
    [
      ['tvEma20','ema20'],['tvEma50','ema50'],['tvBollinger','bollinger'],
      ['tvWma20','wma20'],['tvHma20','hma20'],['tvDonchian','donchian'],
      ['tvSupertrend','supertrend'],['tvKeltner','keltner'],['tvVwap','vwap'],
      ['tvIchimoku','ichimoku'],['tvParabolicSar','parabolicSar']
    ].forEach(([id,key])=>$(id)?.addEventListener('change',event=>window.TWBChart?.setIndicator?.(key,event.target.checked)));
    document.querySelectorAll('input[name="tvOscillator"]').forEach(input=>input.addEventListener('change',event=>{
      if(event.target.checked)window.TWBChart?.setOscillator?.(event.target.value==='none'?null:event.target.value);
    }));
    $('tvTradeBtn')?.addEventListener('click',()=>setRightTab('trade'));
    $('tvSnapshotBtn')?.addEventListener('click',()=>{
      if(window.TWBChart?.saveSnapshot?.())showToast('Chart image export started.');
      else showToast('No chart image is available yet.');
    });
    $('tvExportBtn')?.addEventListener('click',()=>{
      if(window.TWBChart?.exportCSV?.())showToast('Chart data CSV export started.');
      else showToast('Load chart history before exporting data.');
    });
    $('tvFullscreen')?.addEventListener('click',()=>$('fullscreenChart')?.click());
    $('tvSaveLayout')?.addEventListener('click',saveLayout);
    $('tvRightClose')?.addEventListener('click',closeRightDrawer);
    document.querySelectorAll('[data-range-preset]').forEach(button=>{
      button.addEventListener('click',()=>{
        const preset=button.dataset.rangePreset;
        document.querySelectorAll('[data-range-preset]').forEach(item=>item.classList.toggle('active',item===button));
        if(window.TWBChart?.setRange)window.TWBChart.setRange(preset);
        else if(preset==='ALL')window.TWBChart?.fit();
      });
    });
    $('tvCalendarRange')?.addEventListener('click',()=>showToast('Use the quick range controls to change the visible chart history.'));
    document.querySelectorAll('[data-chart-tf]').forEach(button=>button.addEventListener('click',()=>setTimeout(updateDetails,0)));
    const observers=['chartAsset','chartStatus','chartLegend','livePrice'];
    observers.forEach(id=>{
      const node=$(id);
      if(node&&typeof MutationObserver==='function')new MutationObserver(updateChartHeader).observe(node,{childList:true,characterData:true,subtree:true,attributes:true});
    });
    const clock=()=>{const node=$('tvUtcTime');if(node)node.textContent=new Date().toISOString().slice(11,19)+' UTC';};
    clock();setInterval(clock,1000);
    document.addEventListener('pointerdown',event=>{
      [['tvIndicatorMenu','tvIndicatorsBtn'],['tvChartStyleMenu','tvChartStyleBtn'],['tvScaleMenu','tvScaleBtn']].forEach(([menuId,buttonId])=>{
        const menu=$(menuId);
        if(menu&&!menu.hidden&&!menu.contains(event.target)&&!$(buttonId)?.contains(event.target)){
          menu.hidden=true;$(buttonId)?.setAttribute('aria-expanded','false');
        }
      });
    });
    updateChartHeader();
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
    document.querySelectorAll('[data-right-group]').forEach(button=>{
      button.addEventListener('click',()=>setRightGroup(button.dataset.rightGroup));
    });
    document.querySelectorAll('[data-right-tab]').forEach(button=>{
      button.addEventListener('click',()=>{
        const name=button.dataset.rightTab;
        if(rightDrawerOpen && button.classList.contains('active'))closeRightDrawer();
        else setRightTab(name);
      });
    });
    $('tvRightClose')?.addEventListener('click',closeRightDrawer);
    $('tvCreateAlert')?.addEventListener('click',createAlert);
    $('tvAlertCondition')?.addEventListener('change',alertThresholdLabel);
    $('tvScreenerSearch')?.addEventListener('input',renderScreener);
    $('tvScreenerCategory')?.addEventListener('change',renderScreener);
    const symbolSelect=$('chartSymbol');
    if(symbolSelect && typeof MutationObserver==='function')new MutationObserver(renderScreener).observe(symbolSelect,{childList:true,subtree:true});
    symbolSelect?.addEventListener('change',renderScreener);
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
    renderAlerts();renderAlertHistory();alertThresholdLabel();
    renderScreener();
    updateDetails();
    setBottomTab('analysis');
    $('tvBottomDock')?.classList.add('collapsed');
    if($('tvBottomCollapse'))$('tvBottomCollapse').textContent='Expand';
    bindPaperTrading();
    closeRightDrawer();
    bindReferenceToolbar();
    bindReplayControls();
    setInterval(pollPriceAlerts,1000);
  }
  function init() {
    preparePanels();
    bind();
  }
  document.addEventListener('DOMContentLoaded',init);
})();
