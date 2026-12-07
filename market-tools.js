/* TWOBERICH Market Desk
   Live public Deriv screener + optional connected research providers.
   API credentials are kept in sessionStorage in this browser tab only. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const KEYS = {
    finnhub:'twoberich-provider-finnhub-session',
    coingecko:'twoberich-provider-coingecko-session',
    fred:'twoberich-provider-fred-session',
    tradingeconomics:'twoberich-provider-te-session',
    tradier:'twoberich-provider-tradier-session'
  };
  const LIST_KEY='twoberich-watchlists-v2';
  const PORTFOLIO_KEY='twoberich-portfolios-v2';
  let catalogue=[],stockSymbols=[],cryptoAssets=[],screenerMode='deriv',externalBars=[],externalQuoteBusy=false;
  const quotes=new Map();
  let watchState=loadWatchlists();
  let portfolioState=loadPortfolios();
  let refreshQueued=false;
  let providerResults={};

  function status(id,message,kind='') {
    const node=$(id);if(!node)return;
    node.textContent=message;
    node.dataset.state=kind;
  }
  function safeStore(store,key,value) {
    try{store.setItem(key,value);return true;}catch(_){return false;}
  }
  function getKey(name) {
    try{return sessionStorage.getItem(KEYS[name])||'';}catch(_){return '';}
  }
  function setKey(name,value) {
    try{
      if(value)sessionStorage.setItem(KEYS[name],value);
      else sessionStorage.removeItem(KEYS[name]);
      return true;
    }catch(_){return false;}
  }
  function externalChart(){return window.TWBExternalChart?.active===true?window.TWBExternalChart:null;}
  function selectedSymbol(){return String(externalChart()?.symbol||$('chartSymbol')?.value||'').trim().toUpperCase();}
  function selectedName(){return externalChart()?.displayName||$('chartSymbol')?.selectedOptions?.[0]?.textContent?.split(' — ')[0]||selectedSymbol();}
  function activeQuote(symbol) {
    const code=String(symbol||'').toUpperCase();
    const cached=quotes.get(code)||window.TWBMarketFeed?.getQuote?.(code);
    if(cached)return cached;
    if(code===selectedSymbol()){
      const price=Number(String($('livePrice')?.textContent||'').replace(/,/g,''));
      if(Number.isFinite(price))return {symbol:code,price,epoch:Math.floor(Date.now()/1000),updatedAt:Date.now(),source:'Active chart feed'};
    }
    return null;
  }
  function freshQuote(quote,maxAge=45000) {
    return !!quote&&Number.isFinite(Number(quote.price))&&Date.now()-Number(quote.updatedAt||0)<=maxAge;
  }
  function fmtPrice(value) {
    const n=Number(value);
    if(!Number.isFinite(n))return '—';
    const abs=Math.abs(n);
    const digits=abs>=1000?2:abs>=1?4:8;
    return n.toLocaleString(undefined,{maximumFractionDigits:digits});
  }
  function fmtNumber(value,digits=2) {
    const n=Number(value);return Number.isFinite(n)?n.toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  }
  function fmtPct(value) {
    const n=Number(value);return Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'—';
  }
  function setText(node,value) { if(node)node.textContent=value==null?'':String(value); }
  function cleanText(value,max=260) { return String(value??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max); }
  function make(tag,className,text) {
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=String(text);
    return node;
  }
  function safeUrl(value) {
    try{const url=new URL(String(value));return ['https:','http:'].includes(url.protocol)?url.href:'';}catch(_){return '';}
  }
  async function fetchJson(url,{headers={},timeout=12000}={}) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const response=await fetch(url,{headers,cache:'no-store',signal:controller.signal});
      const text=await response.text();
      let body;
      try{body=JSON.parse(text);}catch(_){body={message:text.slice(0,240)};}
      if(!response.ok){
        const detail=body?.error||body?.message||body?.Note||body?.Information||('HTTP '+response.status);
        throw new Error(cleanText(detail,220));
      }
      if(body&&typeof body==='object'&&body.error)throw new Error(cleanText(body.error,220));
      return body;
    } finally { clearTimeout(timer); }
  }
  function finnhubHeaders() { return {'X-Finnhub-Token':getKey('finnhub')}; }
  function coinHeaders() {
    const key=getKey('coingecko');
    return key?{'x-cg-demo-api-key':key}:{};
  }
  function todayIso() { return new Date().toISOString().slice(0,10); }
  function dateOffset(days) { const d=new Date();d.setDate(d.getDate()+days);return d.toISOString().slice(0,10); }
  function isRightPanelOpen(name) {
    return $('tvRightSidebar')?.classList.contains('open')&&(!$('tvRight'+name[0].toUpperCase()+name.slice(1))?.hidden);
  }
  function scheduleRender() {
    if(refreshQueued)return;
    refreshQueued=true;
    requestAnimationFrame(()=>{
      refreshQueued=false;
      if(isRightPanelOpen('screener'))renderScreener();
      if(isRightPanelOpen('heatmap'))renderHeatmap();
      if(isRightPanelOpen('portfolio'))renderPortfolio();
    });
  }

  // Public Deriv multi-symbol quotes -------------------------------------------------
  function loadCatalogue(items) {
    catalogue=Array.isArray(items)?items.filter(item=>item&&item.underlying_symbol):[];
    renderScreenerCategories();renderHeatmapCategories();renderScreener();
    status('mtScreenerStatus',catalogue.length+' instruments in the active Deriv catalogue. Live quote rows are shown when the public tick stream is subscribed.','good');
  }
  function onQuote(item) {
    if(!item||!item.symbol||!Number.isFinite(Number(item.price)))return;
    quotes.set(String(item.symbol).toUpperCase(),{...item,updatedAt:Number(item.updatedAt)||Date.now()});
    scheduleRender();
  }
  function renderScreenerCategories() {
    const select=$('mtScreenerCategory');if(!select)return;
    const previous=select.value;
    const groups=[...new Set(catalogue.map(item=>String(item.market||'Other')+' / '+String(item.submarket||'General')))].sort();
    select.textContent='';
    select.appendChild(new Option('All Deriv markets',''));
    groups.forEach(group=>select.appendChild(new Option(group,group)));
    if(groups.includes(previous))select.value=previous;
  }
  function renderHeatmapCategories() {
    const select=$('mtHeatmapCategory');if(!select)return;
    const previous=select.value;
    const groups=[...new Set(catalogue.map(item=>String(item.market||'Other')+' / '+String(item.submarket||'General')))].sort();
    select.textContent='';
    select.appendChild(new Option('All streamed instruments',''));
    groups.forEach(group=>select.appendChild(new Option(group,group)));
    if(groups.includes(previous))select.value=previous;
  }
  function groupName(item) { return String(item.market||'Other')+' / '+String(item.submarket||'General'); }
  function renderScreener() {
    const root=$('mtScreenerRows');if(!root)return;
    const query=String($('mtScreenerSearch')?.value||'').trim().toLowerCase();
    const category=String($('mtScreenerCategory')?.value||'');
    const sort=String($('mtScreenerSort')?.value||'name');
    const rows=catalogue.filter(item=>{
      const symbol=String(item.underlying_symbol||'');
      const title=String(item.underlying_symbol_name||symbol);
      const text=(symbol+' '+title+' '+groupName(item)).toLowerCase();
      return (!query||text.includes(query))&&(!category||category===groupName(item))&&!item._twoberichManualEntry;
    });
    if(sort==='price')rows.sort((a,b)=>(activeQuote(b.underlying_symbol)?.price??-Infinity)-(activeQuote(a.underlying_symbol)?.price??-Infinity));
    else if(sort==='change')rows.sort((a,b)=>(activeQuote(b.underlying_symbol)?.changePercent??-Infinity)-(activeQuote(a.underlying_symbol)?.changePercent??-Infinity));
    else rows.sort((a,b)=>String(a.underlying_symbol).localeCompare(String(b.underlying_symbol)));
    root.textContent='';
    if(!rows.length){root.appendChild(make('div','mt-empty','No instruments match these filters.'));return;}
    const visible=rows.slice(0,180);
    visible.forEach(item=>{
      const symbol=String(item.underlying_symbol),quote=activeQuote(symbol),fresh=freshQuote(quote);
      const row=make('div','mt-market-row');
      const identity=make('div');identity.appendChild(make('strong','',symbol));identity.appendChild(make('small','',cleanText(item.underlying_symbol_name||symbol,72)+' · '+groupName(item)));
      const qwrap=make('div','mt-market-quote-wrap');
      qwrap.appendChild(make('div','mt-market-quote',fresh?fmtPrice(quote.price):'—'));
      const move=quote?.changePercent;
      const cls=Number.isFinite(move)?(move>=0?'positive':'negative'):'';
      qwrap.appendChild(make('div','mt-market-change '+cls,fresh&&Number.isFinite(move)?fmtPct(move)+' since stream start':fresh?'Live quote':'Not streamed'));
      const actions=make('button','mt-market-open','Open chart');
      actions.type='button';actions.addEventListener('click',()=>openDerivChart(symbol));
      const star=make('button','mt-market-open','＋ List');
      star.type='button';star.addEventListener('click',()=>addToSelectedList(symbol));
      row.append(identity,qwrap,actions,star);root.appendChild(row);
    });
    if(rows.length>visible.length)root.appendChild(make('div','mt-empty','Showing first '+visible.length+' of '+rows.length+' matching instruments.'));
    const subscribed=window.TWBMarketFeed?.getStreamedSymbols?.().length||0;
    status('mtScreenerStatus',rows.length+' matches · '+subscribed+' symbols subscribed · quotes refresh as Deriv ticks arrive.','good');
  }
  function renderHeatmap() {
    const root=$('mtHeatmapTiles');if(!root)return;
    const filter=String($('mtHeatmapCategory')?.value||'');
    const items=catalogue.filter(item=>!item._twoberichManualEntry&&(!filter||groupName(item)===filter))
      .map(item=>({item,quote:activeQuote(item.underlying_symbol)}))
      .filter(record=>freshQuote(record.quote))
      .sort((a,b)=>Math.abs(Number(b.quote.changePercent)||0)-Math.abs(Number(a.quote.changePercent)||0))
      .slice(0,90);
    root.textContent='';
    if(!items.length){root.appendChild(make('div','mt-empty','Waiting for the first live tick from subscribed symbols.'));status('mtHeatmapStatus','No live quote samples yet.','');return;}
    items.forEach(({item,quote})=>{
      const move=Number(quote.changePercent),tile=make('button','mt-heat-tile');
      tile.type='button';
      // Neutral monochrome heatmap tiles; direction is communicated with labels and values.
      tile.appendChild(make('strong','',item.underlying_symbol));
      tile.appendChild(make('span',move>0?'positive':move<0?'negative':'',Number.isFinite(move)?fmtPct(move):'Live'));
      tile.appendChild(make('small','',fmtPrice(quote.price)));
      tile.addEventListener('click',()=>openDerivChart(item.underlying_symbol));
      root.appendChild(tile);
    });
    status('mtHeatmapStatus',items.length+' live tiles · percentage change since this browser first received a quote.','good');
  }
  function openDerivChart(symbol) {
    const stock=stockSymbols.find(item=>String(item.symbol).toUpperCase()===String(symbol).toUpperCase());
    if(stock)return openFinnhubStockChart(symbol,stock.description||symbol);
    closeExternalChart();
    const select=$('chartSymbol');
    if(!select)return;
    if(![...select.options].some(option=>option.value===symbol)){
      status('mtScreenerStatus',symbol+' is not available in the current Deriv public catalogue. A supported broker feed is required.','warning');
      return;
    }
    select.value=symbol;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    $('chartScanBtn')?.click();
  }

  function renderStockScreener(){
    const root=$('mtScreenerRows');if(!root)return;
    const query=String($('mtScreenerSearch')?.value||'').trim().toLowerCase();
    const rows=stockSymbols.filter(item=>[item.symbol,item.displaySymbol,item.description,item.type,item.currency].join(' ').toLowerCase().includes(query)).sort((a,b)=>String(a.symbol).localeCompare(String(b.symbol)));
    root.textContent='';
    if(!rows.length){root.appendChild(make('div','mt-empty','No US listings match this search.'));return;}
    rows.slice(0,150).forEach(item=>{
      const symbol=String(item.symbol),cached=quotes.get(symbol),row=make('div','mt-market-row');
      const identity=make('div');
      identity.append(make('strong','',symbol),make('small','',cleanText(item.description||item.displaySymbol||symbol,72)+' · '+(item.type||'US listing')+' · '+(item.currency||'USD')));
      const quote=make('div','mt-market-quote-wrap');
      quote.append(make('div','mt-market-quote',cached&&freshQuote(cached)?fmtPrice(cached.price):'—'),make('div','mt-market-change',cached&&freshQuote(cached)?fmtPct(cached.changePercent):'Quote not loaded'));
      const actions=make('div','mt-market-open');actions.style.display='flex';actions.style.gap='4px';actions.style.justifyContent='flex-end';
      const quoteBtn=make('button','','Quote'),chartBtn=make('button','','Chart'),listBtn=make('button','','＋ List');
      quoteBtn.addEventListener('click',()=>loadStockQuote(symbol));chartBtn.addEventListener('click',()=>openFinnhubStockChart(symbol,item.description||symbol));listBtn.addEventListener('click',()=>addToSelectedList(symbol));
      actions.append(quoteBtn,chartBtn,listBtn);row.append(identity,quote,actions);root.appendChild(row);
    });
    status('mtStockStatus',rows.length+' matching US listings. Stock candles require Finnhub market-data entitlement.','good');
  }
  async function loadStockScreener(){
    status('mtStockStatus','Loading US listings from Finnhub…','');
    try{
      const rows=await finnhub('stock/symbol?exchange=US');
      if(!Array.isArray(rows))throw new Error('Unexpected stock symbol response.');
      stockSymbols=rows.filter(item=>item&&item.symbol&&item.description).slice(0,30000);
      screenerMode='stocks';renderStockScreener();
      status('mtStockStatus',stockSymbols.length+' US listing records received. Coverage depends on provider access.','good');
    }catch(error){status('mtStockStatus','Stock screener unavailable: '+error.message,'warning');}
  }
  async function loadStockQuote(symbol){
    status('mtStockStatus','Loading '+symbol+' quote…','');
    try{
      const q=await finnhub('quote?symbol='+encodeURIComponent(symbol));
      if(!Number.isFinite(Number(q.c))||Number(q.c)<=0)throw new Error('No quote returned for this ticker.');
      const item={symbol,price:Number(q.c),epoch:Number(q.t)||Math.floor(Date.now()/1000),updatedAt:Date.now(),previousPrice:Number(q.pc)||null,change:Number(q.d)||null,changePercent:Number(q.dp)||null,source:'Finnhub stock quote',high:Number(q.h)||null,low:Number(q.l)||null,open:Number(q.o)||null};
      quotes.set(symbol,item);window.dispatchEvent(new CustomEvent('twoberich:marketquote',{detail:{...item}}));renderStockScreener();
      status('mtStockStatus',symbol+' quote received · '+new Date(item.epoch*1000).toLocaleString()+'.','good');return item;
    }catch(error){status('mtStockStatus','Quote request failed: '+error.message,'warning');return null;}
  }
  function stockResolution(tf){return ({M1:'1',M5:'5',M15:'15',M30:'30',H1:'60',D1:'D'})[tf]||null;}
  async function openFinnhubStockChart(symbol,displayName){
    const tf=String($('timeframe')?.value||'M5'),resolution=stockResolution(tf);
    if(!resolution){status('mtStockStatus','Finnhub does not support '+tf+'. Choose 1m, 5m, 15m, 30m, 1h or 1D.','warning');return;}
    status('mtStockStatus','Loading '+tf+' stock candles for '+symbol+'…','');
    try{
      const now=Math.floor(Date.now()/1000),span=resolution==='D'?5*365*86400:30*86400;
      const data=await finnhub('stock/candle?symbol='+encodeURIComponent(symbol)+'&resolution='+resolution+'&from='+(now-span)+'&to='+now);
      if(data.s!=='ok'||!Array.isArray(data.t)||!data.t.length)throw new Error('No stock candles. Finnhub candle access may require Premium entitlement.');
      externalBars=data.t.map((time,i)=>({time:Number(time),open:Number(data.o?.[i]),high:Number(data.h?.[i]),low:Number(data.l?.[i]),close:Number(data.c?.[i])})).filter(bar=>Number.isFinite(bar.time)&&[bar.open,bar.high,bar.low,bar.close].every(Number.isFinite));
      if(!externalBars.length)throw new Error('Finnhub returned no valid OHLC records.');
      const ext={active:true,symbol:String(symbol).toUpperCase(),displayName:displayName||symbol,timeframe:tf,source:'Finnhub',resolution,loadedAt:Date.now()};
      window.TWBExternalChart=ext;
      window.TWBChart?.setBars?.(externalBars,{symbol:ext.symbol,timeframe:tf});
      window.TWBChart?.setStatus?.('Finnhub stock candles loaded · quote polling active',true);
      status('mtStockStatus',externalBars.length+' historical candles loaded. Stock candle access may require Finnhub Premium.','good');
      await refreshExternalStockQuote();window.dispatchEvent(new CustomEvent('twoberich:externalchart',{detail:{...ext}}));startExternalQuotePolling();
    }catch(error){status('mtStockStatus','Stock chart unavailable: '+error.message,'warning');}
  }
  async function refreshExternalStockQuote(){
    const ext=externalChart();if(!ext||externalQuoteBusy||!providerKey('finnhub'))return;
    externalQuoteBusy=true;
    try{
      const q=await finnhub('quote?symbol='+encodeURIComponent(ext.symbol)),price=Number(q.c),epoch=Number(q.t)||Math.floor(Date.now()/1000);
      if(!Number.isFinite(price)||price<=0)return;
      const item={symbol:ext.symbol,price,epoch,updatedAt:Date.now(),previousPrice:Number(q.pc)||null,change:Number(q.d)||null,changePercent:Number(q.dp)||null,source:'Finnhub stock quote',high:Number(q.h)||null,low:Number(q.l)||null,open:Number(q.o)||null};
      quotes.set(ext.symbol,item);
      if($('livePrice'))$('livePrice').textContent=fmtPrice(price);
      if($('chartLastPrice'))$('chartLastPrice').textContent=fmtPrice(price);
      if($('chartStatus')){$('chartStatus').textContent='Finnhub stock quote · '+ext.symbol;$('chartStatus').dataset.good='1';}
      const seconds=ext.resolution==='D'?86400:Number(ext.resolution)*60;
      if(seconds>0&&externalBars.length){
        const bucket=Math.floor(epoch/seconds)*seconds,last=externalBars[externalBars.length-1];
        if(bucket===last.time){last.high=Math.max(last.high,price);last.low=Math.min(last.low,price);last.close=price;}
        else if(bucket>last.time)externalBars.push({time:bucket,open:price,high:price,low:price,close:price});
        if(externalBars.length>2200)externalBars.shift();
        window.TWBChart?.updateBar?.(externalBars[externalBars.length-1]);
      }
      window.dispatchEvent(new CustomEvent('twoberich:marketquote',{detail:{...item}}));
    }catch(error){if($('mtStockStatus'))$('mtStockStatus').textContent='Stock quote refresh failed: '+error.message;}
    finally{externalQuoteBusy=false;}
  }
  function startExternalQuotePolling(){
    if(window._twbExternalQuoteTimer)clearInterval(window._twbExternalQuoteTimer);
    window._twbExternalQuoteTimer=setInterval(()=>{
      if(externalChart())refreshExternalStockQuote();
      else{clearInterval(window._twbExternalQuoteTimer);window._twbExternalQuoteTimer=null;}
    },20000);
  }
  function closeExternalChart(){
    if(window.TWBExternalChart)window.TWBExternalChart.active=false;
    if(window._twbExternalQuoteTimer){clearInterval(window._twbExternalQuoteTimer);window._twbExternalQuoteTimer=null;}
  }
  function showDerivScreener(){closeExternalChart();screenerMode='deriv';renderScreener();status('mtStockStatus','Deriv public tick feed is active.','good');}
  // Multiple browser-local watchlists ------------------------------------------------
  function loadWatchlists() {
    try{
      const raw=JSON.parse(localStorage.getItem(LIST_KEY)||'null');
      if(raw&&Array.isArray(raw.lists)&&raw.lists.length){
        return {selectedId:raw.selectedId||raw.lists[0].id,lists:raw.lists.map(list=>({
          id:String(list.id||makeId()),name:cleanText(list.name||'Watchlist',32)||'Watchlist',
          symbols:[...new Set((Array.isArray(list.symbols)?list.symbols:[]).map(x=>String(x).toUpperCase()).filter(Boolean))].slice(0,250)
        }))};
      }
    }catch(_){}
    const list={id:makeId(),name:'Main Watchlist',symbols:[]};
    return {selectedId:list.id,lists:[list]};
  }
  function saveWatchlists() {
    safeStore(localStorage,LIST_KEY,JSON.stringify(watchState));
    renderWatchlists();
  }
  function makeId() { return 'x'+Date.now().toString(36)+Math.random().toString(36).slice(2,7); }
  function currentList() { return watchState.lists.find(list=>list.id===watchState.selectedId)||watchState.lists[0]; }
  function renderWatchlists() {
    const select=$('mtWatchlistSelect'),root=$('mtWatchlistItems');
    if(!select||!root)return;
    const current=currentList();
    select.textContent='';
    watchState.lists.forEach(list=>select.appendChild(new Option(list.name,list.id)));
    if(current)select.value=current.id;
    $('mtWatchlistName').value=current?.name||'';
    root.textContent='';
    if(!current||!current.symbols.length){root.appendChild(make('div','mt-empty','This watchlist is empty. Add the chart symbol or add instruments from the screener.'));return;}
    current.symbols.forEach(symbol=>{
      const item=catalogue.find(entry=>entry.underlying_symbol===symbol);
      const quote=activeQuote(symbol),row=make('div','mt-watch-row');
      const info=make('div');info.appendChild(make('strong','',symbol));info.appendChild(make('small','',(item?.underlying_symbol_name||'Saved symbol')+' · '+(freshQuote(quote)?fmtPrice(quote.price):'No live quote')));
      const actions=make('div','mt-watch-actions');
      const open=make('button','','Chart');open.type='button';open.addEventListener('click',()=>openDerivChart(symbol));
      const remove=make('button','','Remove');remove.type='button';remove.addEventListener('click',()=>removeFromList(symbol));
      actions.append(open,remove);row.append(info,actions);root.appendChild(row);
    });
  }
  function createWatchlist() {
    const name=cleanText($('mtWatchlistName')?.value||'',32)||('Watchlist '+(watchState.lists.length+1));
    const list={id:makeId(),name,symbols:[]};
    watchState.lists.push(list);watchState.selectedId=list.id;saveWatchlists();
    status('mtWatchlistStatus','Created '+name+'.','good');
  }
  function renameWatchlist() {
    const list=currentList();if(!list)return;
    const name=cleanText($('mtWatchlistName')?.value||'',32);
    if(!name){status('mtWatchlistStatus','Enter a list name first.','warning');return;}
    list.name=name;saveWatchlists();status('mtWatchlistStatus','Watchlist renamed.','good');
  }
  function deleteWatchlist() {
    if(watchState.lists.length<=1){status('mtWatchlistStatus','Keep at least one watchlist.','warning');return;}
    watchState.lists=watchState.lists.filter(list=>list.id!==watchState.selectedId);
    watchState.selectedId=watchState.lists[0].id;saveWatchlists();status('mtWatchlistStatus','Watchlist deleted.','good');
  }
  function addToSelectedList(symbol) {
    const list=currentList();if(!list)return;
    const code=String(symbol||'').trim().toUpperCase();if(!code)return;
    if(!list.symbols.includes(code))list.symbols.unshift(code);
    list.symbols=list.symbols.slice(0,250);saveWatchlists();
    status('mtWatchlistStatus',code+' saved to '+list.name+'.','good');
  }
  function removeFromList(symbol) {
    const list=currentList();if(!list)return;
    list.symbols=list.symbols.filter(item=>item!==symbol);saveWatchlists();
  }
  function exportWatchlists() {
    downloadText('twoberich-watchlists.json',JSON.stringify(watchState,null,2),'application/json');
  }
  function importWatchlists(file) {
    if(!file)return;
    const reader=new FileReader();
    reader.onload=()=>{
      try{
        const data=JSON.parse(String(reader.result||''));
        const lists=Array.isArray(data.lists)?data.lists:[];
        if(!lists.length)throw new Error('The file contains no watchlists.');
        watchState={selectedId:'',lists:lists.map(list=>({
          id:makeId(),name:cleanText(list.name||'Imported list',32)||'Imported list',
          symbols:[...new Set((Array.isArray(list.symbols)?list.symbols:[]).map(x=>String(x).toUpperCase()).filter(Boolean))].slice(0,250)
        }))};
        watchState.selectedId=watchState.lists[0].id;saveWatchlists();
        status('mtWatchlistStatus','Imported '+watchState.lists.length+' watchlists.','good');
      }catch(error){status('mtWatchlistStatus','Import failed: '+error.message,'warning');}
    };
    reader.readAsText(file);
  }

  // Browser-local portfolio and transaction ledger ----------------------------------
  function loadPortfolios() {
    try{
      const data=JSON.parse(localStorage.getItem(PORTFOLIO_KEY)||'null');
      if(data&&Array.isArray(data.portfolios)&&data.portfolios.length){
        return {selectedId:data.selectedId||data.portfolios[0].id,portfolios:data.portfolios.map(portfolio=>({
          id:String(portfolio.id||makeId()),name:cleanText(portfolio.name||'Portfolio',32),
          cash:Number.isFinite(Number(portfolio.cash))?Number(portfolio.cash):10000,
          holdings:Array.isArray(portfolio.holdings)?portfolio.holdings.filter(item=>item&&item.symbol&&Number(item.quantity)>0):[],
          history:Array.isArray(portfolio.history)?portfolio.history.slice(0,200):[]
        }))};
      }
    }catch(_){}
    const portfolio={id:makeId(),name:'Main Portfolio',cash:10000,holdings:[],history:[]};
    return {selectedId:portfolio.id,portfolios:[portfolio]};
  }
  function savePortfolios() {
    safeStore(localStorage,PORTFOLIO_KEY,JSON.stringify(portfolioState));
    renderPortfolio();
  }
  function currentPortfolio() { return portfolioState.portfolios.find(p=>p.id===portfolioState.selectedId)||portfolioState.portfolios[0]; }
  function createPortfolio() {
    const name='Portfolio '+(portfolioState.portfolios.length+1);
    const portfolio={id:makeId(),name,cash:10000,holdings:[],history:[]};
    portfolioState.portfolios.push(portfolio);portfolioState.selectedId=portfolio.id;savePortfolios();
    status('mtPortfolioStatus','Created '+name+' with a 10,000 virtual cash balance.','good');
  }
  function addHolding() {
    const portfolio=currentPortfolio();if(!portfolio)return;
    const symbol=String($('mtHoldingSymbol')?.value||selectedSymbol()).trim().toUpperCase();
    const quantity=Number($('mtHoldingQty')?.value);
    const suppliedCost=String($('mtHoldingCost')?.value||'').trim();
    const quote=activeQuote(symbol);
    const cost=suppliedCost?Number(suppliedCost):(freshQuote(quote)?Number(quote.price):NaN);
    if(!symbol||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(cost)||cost<=0){
      status('mtPortfolioStatus','Enter a symbol, positive quantity and a valid average entry price (or use a live quote).','warning');return;
    }
    const total=quantity*cost;
    if(total>portfolio.cash){
      status('mtPortfolioStatus','Insufficient portfolio cash for this purchase.','warning');return;
    }
    const existing=portfolio.holdings.find(item=>item.symbol===symbol);
    if(existing){
      const oldCost=existing.quantity*existing.averageCost;
      existing.quantity+=quantity;existing.averageCost=(oldCost+total)/existing.quantity;
    }else{
      portfolio.holdings.push({id:makeId(),symbol,name:catalogue.find(item=>item.underlying_symbol===symbol)?.underlying_symbol_name||symbol,quantity,averageCost:cost,addedAt:Date.now()});
    }
    portfolio.cash-=total;
    portfolio.history.unshift({symbol,side:'BUY',quantity,price:cost,value:total,time:Date.now()});
    portfolio.history=portfolio.history.slice(0,200);
    $('mtHoldingQty').value='';$('mtHoldingCost').value='';
    savePortfolios();status('mtPortfolioStatus','Added '+quantity+' '+symbol+' at '+fmtPrice(cost)+' to '+portfolio.name+'.','good');
  }
  function sellHolding(id) {
    const portfolio=currentPortfolio();if(!portfolio)return;
    const holding=portfolio.holdings.find(item=>item.id===id);if(!holding)return;
    const quote=activeQuote(holding.symbol);
    if(!freshQuote(quote)){status('mtPortfolioStatus','No fresh live quote for '+holding.symbol+'. The holding has not been sold.','warning');return;}
    const price=Number(quote.price),value=price*holding.quantity;
    const realized=(price-holding.averageCost)*holding.quantity;
    portfolio.cash+=value;
    portfolio.history.unshift({symbol:holding.symbol,side:'SELL',quantity:holding.quantity,price,value,pnl:realized,time:Date.now()});
    portfolio.history=portfolio.history.slice(0,200);
    portfolio.holdings=portfolio.holdings.filter(item=>item.id!==id);
    savePortfolios();status('mtPortfolioStatus','Sold '+holding.symbol+' holding at the latest received quote. Realized P/L '+fmtNumber(realized)+'.','good');
  }
  function renderPortfolio() {
    const select=$('mtPortfolioSelect'),root=$('mtPortfolioHoldings');
    if(!select||!root)return;
    select.textContent='';
    portfolioState.portfolios.forEach(item=>select.appendChild(new Option(item.name,item.id)));
    const portfolio=currentPortfolio();if(!portfolio)return;
    select.value=portfolio.id;
    let marketValue=0,knownCost=0,unrealized=0,unknown=0;
    root.textContent='';
    if(!portfolio.holdings.length)root.appendChild(make('div','mt-empty','No holdings. Add a symbol, quantity and entry price to start tracking a portfolio.'));
    portfolio.holdings.forEach(holding=>{
      const quote=activeQuote(holding.symbol),fresh=freshQuote(quote);
      const row=make('div','mt-portfolio-row');
      const info=make('div');
      info.appendChild(make('strong','',holding.symbol));
      info.appendChild(make('small','',fmtNumber(holding.quantity,4)+' units · Avg '+fmtPrice(holding.averageCost)));
      const right=make('div');
      if(fresh){
        const value=holding.quantity*Number(quote.price),pnl=(Number(quote.price)-holding.averageCost)*holding.quantity;
        marketValue+=value;knownCost+=holding.quantity*holding.averageCost;unrealized+=pnl;
        right.appendChild(make('strong','',fmtPrice(quote.price)));
        right.appendChild(make('small',pnl>=0?'positive':'negative','P/L '+(pnl>=0?'+':'')+fmtNumber(pnl)));
      }else{
        unknown++;right.appendChild(make('strong','','No live quote'));right.appendChild(make('small','','Waiting for this symbol to stream'));
      }
      const sell=make('button','','Sell');sell.type='button';sell.disabled=!fresh;sell.addEventListener('click',()=>sellHolding(holding.id));
      right.appendChild(sell);row.append(info,right);root.appendChild(row);
    });
    setText($('mtPortfolioCash'),fmtNumber(portfolio.cash));
    setText($('mtPortfolioValue'),fmtNumber(marketValue)+(unknown?' · '+unknown+' unpriced':''));
    setText($('mtPortfolioPnl'),fmtNumber(unrealized));
    $('mtPortfolioPnl').className=unrealized>=0?'positive':'negative';
  }
  function exportPortfolio() {
    const portfolio=currentPortfolio();if(!portfolio)return;
    const rows=[['Symbol','Quantity','Average cost','Current price','Market value','Unrealized P/L']];
    portfolio.holdings.forEach(holding=>{
      const quote=activeQuote(holding.symbol),price=freshQuote(quote)?Number(quote.price):'';
      rows.push([holding.symbol,holding.quantity,holding.averageCost,price,price===''?'':price*holding.quantity,price===''?'':(price-holding.averageCost)*holding.quantity]);
    });
    const csv=rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\r\n');
    downloadText('twoberich-portfolio.csv',csv,'text/csv;charset=utf-8');
  }

  // Data providers ------------------------------------------------------------------
  function providerKey(name) {
    if(name==='finnhub')return getKey('finnhub');
    if(name==='coingecko')return getKey('coingecko');
    if(name==='fred')return getKey('fred');
    if(name==='tradingeconomics')return getKey('tradingeconomics');
    return '';
  }
  async function finnhub(path) {
    const key=providerKey('finnhub');if(!key)throw new Error('Add and save a Finnhub API key in Data Providers first.');
    return fetchJson('https://finnhub.io/api/v1/'+path,{headers:{'X-Finnhub-Token':key}});
  }
  async function coinGecko(path) {
    const key=providerKey('coingecko');
    const headers=key?{'x-cg-demo-api-key':key}:{};
    return fetchJson('https://api.coingecko.com/api/v3/'+path,{headers});
  }
  async function fred(path) {
    const key=providerKey('fred');if(!key)throw new Error('Add and save a FRED API key in Data Providers first.');
    const separator=path.includes('?')?'&':'?';
    return fetchJson('https://api.stlouisfed.org/fred/'+path+separator+'api_key='+encodeURIComponent(key)+'&file_type=json');
  }
  async function tradingEconomics(path) {
    const key=providerKey('tradingeconomics');if(!key)throw new Error('Add and save a Trading Economics API credential first.');
    const separator=path.includes('?')?'&':'?';
    return fetchJson('https://api.tradingeconomics.com/'+path+separator+'c='+encodeURIComponent(key)+'&f=json');
  }
  function fieldValue(id) { return String($(id)?.value||'').trim(); }
  function saveKey(provider,inputId,statusId) {
    const value=fieldValue(inputId)||providerKey(provider);
    if(!value){status(statusId,'Enter the API key first.','warning');return false;}
    if(!setKey(provider,value)){status(statusId,'Browser session storage is unavailable.','warning');return false;}
    status(statusId,'Key saved for this browser tab. Test the connection.','good');return true;
  }
  async function testProvider(provider) {
    const map={
      finnhub:{input:'mtFinnhubKey',status:'mtFinnhubStatus',test:async()=>{const rows=await finnhub('news?category=general');if(!Array.isArray(rows))throw new Error('Unexpected news response.');return rows.length+' headlines returned';}},
      coingecko:{input:'mtCoinGeckoKey',status:'mtCoinGeckoStatus',test:async()=>{const data=await coinGecko('ping');if(!data||!data.gecko_says)throw new Error('Unexpected CoinGecko ping response.');return 'API responded: '+data.gecko_says;}},
      fred:{input:'mtFredKey',status:'mtFredStatus',test:async()=>{const data=await fred('series/observations?series_id=DGS10&sort_order=desc&limit=2');if(!Array.isArray(data.observations))throw new Error('Unexpected FRED response.');return data.observations.length+' observations returned';}},
      tradingeconomics:{input:'mtTeKey',status:'mtTeStatus',test:async()=>{const data=await tradingEconomics('calendar?d1='+todayIso()+'&d2='+dateOffset(2));if(!Array.isArray(data))throw new Error('Unexpected calendar response.');return data.length+' calendar events returned';}},
      tradier:{input:'mtTradierKey',status:'mtTradierStatus',test:async()=>{const data=await tradier('/markets/options/expirations?symbol=SPY');if(!data?.expirations)throw new Error('Unexpected response');return 'options expirations endpoint responded';}}
    };
    const config=map[provider];if(!config)return;
    const value=fieldValue(config.input);
    if(value)setKey(provider,value);
    if(!providerKey(provider)){status(config.status,'Enter an API key first.','warning');return;}
    status(config.status,'Testing provider connection…','');
    try{
      const message=await config.test();status(config.status,'Connected · '+message,'good');
      providerResults[provider]={ok:true,checkedAt:Date.now()};
    }catch(error){
      status(config.status,'Connection failed: '+cleanText(error.message,160),'warning');
      providerResults[provider]={ok:false,error:String(error.message||error),checkedAt:Date.now()};
    }
  }
  function loadSavedProviderState() {
    [['finnhub','mtFinnhubStatus'],['coingecko','mtCoinGeckoStatus'],['fred','mtFredStatus'],['tradingeconomics','mtTeStatus'],['tradier','mtTradierStatus']].forEach(([provider,statusId])=>{
      status(statusId,providerKey(provider)?'Key saved in this tab · not tested':'Not connected',providerKey(provider)?'':'');
    });
  }

  function tradierBase() {
    return $('mtTradierEnvironment')?.value==='live'?'https://api.tradier.com/v1':'https://sandbox.tradier.com/v1';
  }
  async function tradier(path) {
    const token=getKey('tradier');
    if(!token)throw new Error('Add a Tradier token in Data Providers first.');
    return fetchJson(tradierBase()+path,{headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
  }
  function tradierSymbol() {
    return String(fieldValue('mtOptionsSymbol')||'SPY').trim().toUpperCase();
  }
  function normaliseOptionList(data) {
    const value=data?.options?.option??data?.options?.options??data?.options??[];
    return Array.isArray(value)?value:(value&&typeof value==='object'?[value]:[]);
  }
  async function loadOptionExpirations() {
    const symbol=tradierSymbol();
    if(!/^[A-Z0-9.\-]{1,16}$/.test(symbol)){status('mtOptionsStatus','Enter a valid US equity or ETF ticker.','warning');return;}
    status('mtOptionsStatus','Loading listed expirations for '+symbol+'…','');
    try{
      const data=await tradier('/markets/options/expirations?symbol='+encodeURIComponent(symbol)+'&includeAllRoots=true&strikes=false&contractSize=true&expirationType=true');
      const raw=data?.expirations?.date??data?.expirations?.expiration??[];
      const dates=(Array.isArray(raw)?raw:[raw]).map(item=>typeof item==='string'?item:item?.date).filter(Boolean);
      const unique=[...new Set(dates)].sort();
      const select=$('mtOptionsExpiration');select.textContent='';select.appendChild(new Option('Choose expiration',''));
      unique.forEach(date=>select.appendChild(new Option(date,date)));
      if(unique.length){select.value=unique[0];status('mtOptionsStatus',unique.length+' expirations returned for '+symbol+'.','good');}
      else status('mtOptionsStatus','No listed option expirations returned. Check the ticker and Tradier access.','warning');
    }catch(error){status('mtOptionsStatus','Expiration request failed: '+error.message,'warning');}
  }
  function renderOptionChain(options) {
    window._twbOptionRows=Array.isArray(options)?options:[];
    const root=$('mtOptionRows');if(!root)return;
    const side=fieldValue('mtOptionsSide')||'all',query=fieldValue('mtOptionsSearch').toLowerCase();
    const rows=window._twbOptionRows.filter(option=>{
      const type=String(option.option_type||option.type||'').toLowerCase();
      const matchSide=side==='all'||type===side;
      const text=[option.symbol,option.description,option.strike,option.option_type].join(' ').toLowerCase();
      return matchSide&&(!query||text.includes(query));
    }).sort((a,b)=>Number(a.strike||0)-Number(b.strike||0));
    root.textContent='';
    if(!rows.length){root.appendChild(make('div','mt-empty','No option contracts match this expiration and filter.'));return;}
    rows.forEach(option=>{
      const row=make('div','mt-data-row'),type=String(option.option_type||option.type||'option').toUpperCase();
      const main=make('div');
      main.appendChild(make('strong','',(type==='CALL'?'CALL':type==='PUT'?'PUT':type)+' · '+String(option.strike??'—')));
      main.appendChild(make('small','',String(option.symbol||option.description||'')+' · Exp '+String(option.expiration_date||fieldValue('mtOptionsExpiration'))));
      const right=make('div');right.style.textAlign='right';
      right.appendChild(make('strong','',fmtPrice(option.last??option.mark??option.close)));
      right.appendChild(make('small','','Bid '+fmtPrice(option.bid)+' · Ask '+fmtPrice(option.ask)));
      const g=option.greeks||{},metrics=[['Δ',g.delta],['Γ',g.gamma],['Θ',g.theta],['V',g.vega],['IV',g.mid_iv??g.implied_volatility]].filter(([,v])=>v!==undefined&&v!==null);
      right.appendChild(make('small','','Vol '+(option.volume??'—')+' · OI '+(option.open_interest??'—')+(metrics.length?' · '+metrics.map(([k,v])=>k+' '+(Number.isFinite(Number(v))?Number(v).toFixed(3):v)).join(' · '):'')));
      row.append(main,right);root.appendChild(row);
    });
    status('mtOptionsStatus',rows.length+' contracts · '+(fieldValue('mtTradierEnvironment')==='live'?'Tradier production':'Tradier sandbox')+'. Quote access depends on account entitlement.','good');
  }
  async function loadOptionChain() {
    const symbol=tradierSymbol(),expiration=fieldValue('mtOptionsExpiration');
    if(!expiration){status('mtOptionsStatus','Load and select a listed expiration first.','warning');return;}
    status('mtOptionsStatus','Loading '+symbol+' option chain for '+expiration+'…','');
    try{
      const greeks=$('mtOptionsGreeks')?.checked!==false;
      const data=await tradier('/markets/options/chains?symbol='+encodeURIComponent(symbol)+'&expiration='+encodeURIComponent(expiration)+'&greeks='+String(greeks));
      const options=normaliseOptionList(data);
      if(!options.length){status('mtOptionsStatus','Tradier returned an empty chain. Confirm the expiration is listed.','warning');return;}
      renderOptionChain(options);
    }catch(error){status('mtOptionsStatus','Options request failed: '+error.message,'warning');}
  }
  async function testTradier() {
    const input=fieldValue('mtTradierKey');if(input)setKey('tradier',input);
    if(!getKey('tradier')){status('mtTradierStatus','Enter a Tradier token first.','warning');return;}
    status('mtTradierStatus','Testing Tradier authentication…','');
    try{
      const data=await tradier('/markets/options/expirations?symbol=SPY');
      if(!data?.expirations)throw new Error('Unexpected response from Tradier.');
      status('mtTradierStatus','Connected · options expiration endpoint responded.','good');
    }catch(error){status('mtTradierStatus','Connection failed: '+error.message,'warning');}
  }
  // News and calendars ---------------------------------------------------------------
  function renderNews(items) {
    const root=$('mtNewsRows');if(!root)return;
    root.textContent='';
    if(!items.length){root.appendChild(make('div','mt-empty','No headlines were returned for this request.'));return;}
    items.slice(0,60).forEach(item=>{
      const card=make('article','mt-news-item');
      const title=cleanText(item.headline||item.title||item.event||'Untitled headline',180);
      const link=safeUrl(item.url||item.link);
      if(link){
        const a=make('a','',title);a.href=link;a.target='_blank';a.rel='noopener noreferrer';card.appendChild(a);
      }else card.appendChild(make('strong','',title));
      const seconds=Number(item.datetime||item.Date||item.date||0);
      const date=Number.isFinite(seconds)&&seconds>1000000000?new Date(seconds*1000).toLocaleString():String(item.Date||item.date||'');
      card.appendChild(make('small','',[
        item.source||item.Source||item.category||item.Category||'Market news',
        date
      ].filter(Boolean).join(' · ')));
      const summary=cleanText(item.summary||item.description||'',300);
      if(summary)card.appendChild(make('small','',summary));
      root.appendChild(card);
    });
  }
  async function loadNews() {
    const category=fieldValue('mtNewsCategory')||'general';
    status('mtNewsStatus','Requesting '+category+' headlines…','');
    try{
      const items=await finnhub('news?category='+encodeURIComponent(category));
      if(!Array.isArray(items))throw new Error('News provider did not return an article list.');
      renderNews(items);status('mtNewsStatus',items.length+' headlines · Finnhub · fetched '+new Date().toLocaleTimeString(),'good');
    }catch(error){status('mtNewsStatus',error.message,'warning');}
  }
  async function loadCompanyNews() {
    const symbol=(fieldValue('mtNewsSymbol')||selectedSymbol()).toUpperCase();
    if(!symbol){status('mtNewsStatus','Enter a company ticker.','warning');return;}
    const to=todayIso(),from=dateOffset(-14);
    status('mtNewsStatus','Loading company headlines for '+symbol+'…','');
    try{
      const items=await finnhub('company-news?symbol='+encodeURIComponent(symbol)+'&from='+from+'&to='+to);
      renderNews(items);status('mtNewsStatus',(items.length||0)+' company headlines for '+symbol+'.','good');
    }catch(error){status('mtNewsStatus',error.message,'warning');}
  }
  function renderCalendar(items,kind) {
    const root=$('mtCalendarRows');if(!root)return;
    root.textContent='';
    if(!items.length){root.appendChild(make('div','mt-empty','No events in this date range.'));return;}
    items.slice(0,150).forEach(item=>{
      const card=make('article','mt-calendar-item');
      const event=cleanText(item.Event||item.event||item.category||item.symbol||'Event',150);
      card.appendChild(make('strong','',event));
      const date=item.Date||item.date||item.time||'';
      const country=item.Country||item.country||item.region||'';
      const details=[date,country,item.Impact||item.impact||item.importance||''].filter(Boolean).join(' · ');
      card.appendChild(make('small','',details||kind));
      const values=[];
      const actual=item.Actual??item.actual??item.epsActual;
      const forecast=item.Forecast??item.forecast??item.epsEstimate;
      const previous=item.Previous??item.previous??item.revenueEstimate;
      if(actual!==undefined&&actual!==null&&actual!=='')values.push('Actual '+actual);
      if(forecast!==undefined&&forecast!==null&&forecast!=='')values.push('Forecast '+forecast);
      if(previous!==undefined&&previous!==null&&previous!=='')values.push('Previous '+previous);
      if(values.length)card.appendChild(make('div','mt-calendar-values',values.join(' · ')));
      root.appendChild(card);
    });
  }
  async function loadCalendar() {
    const source=fieldValue('mtCalendarSource')||'economic';
    const from=fieldValue('mtCalendarFrom')||todayIso();
    const to=fieldValue('mtCalendarTo')||dateOffset(7);
    status('mtCalendarStatus','Loading '+(source==='economic'?'economic releases':'earnings')+'…','');
    try{
      let items;
      if(source==='economic'){
        items=await tradingEconomics('calendar?d1='+encodeURIComponent(from)+'&d2='+encodeURIComponent(to));
      }else{
        const data=await finnhub('calendar/earnings?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to));
        items=Array.isArray(data.earningsCalendar)?data.earningsCalendar:[];
      }
      renderCalendar(items,source);
      status('mtCalendarStatus',items.length+' '+(source==='economic'?'economic events':'earnings events')+' returned by provider.','good');
    }catch(error){status('mtCalendarStatus',error.message,'warning');}
  }

  // Company profile and US macro series ------------------------------------------------
  function flattenFinancialRows(value,prefix='',rows=[],depth=0){
    if(rows.length>=180||depth>7||value===null||value===undefined)return rows;
    if(Array.isArray(value)){value.forEach((item,index)=>flattenFinancialRows(item,prefix+' '+(index+1),rows,depth+1));return rows;}
    if(typeof value==='object'){
      const label=value.label||value.metric||value.concept||value.name,amount=value.value??value.reportedValue??value.amount;
      if(label&&amount!==undefined&&amount!==null&&typeof amount!=='object'){rows.push({label:cleanText(label,180),value:amount,unit:value.unit||value.currency||''});return rows;}
      Object.entries(value).forEach(([key,item])=>{if(!['symbol','year','quarter','form','filedDate','endDate','startDate','period','currency','reportedCurrency','cik','accessNumber'].includes(key))flattenFinancialRows(item,prefix?prefix+' · '+key:key,rows,depth+1);});
      return rows;
    }
    if(typeof value==='number'&&prefix)rows.push({label:cleanText(prefix,180),value,unit:''});
    return rows;
  }
  async function loadFinancialStatement(){
    const symbol=(fieldValue('mtFundamentalSymbol')||selectedSymbol()).toUpperCase(),statement=fieldValue('mtFinancialStatement')||'ic',frequency=fieldValue('mtFinancialFrequency')||'annual';
    if(!symbol){status('mtFinancialStatementStatus','Enter a company ticker.','warning');return;}
    status('mtFinancialStatementStatus','Loading '+frequency+' statement for '+symbol+'…','');
    try{
      const response=await finnhub('stock/financials?symbol='+encodeURIComponent(symbol)+'&statement='+encodeURIComponent(statement)+'&freq='+encodeURIComponent(frequency));
      const filings=Array.isArray(response.data)?response.data:[],root=$('mtFinancialStatementRows');root.textContent='';
      if(!filings.length){status('mtFinancialStatementStatus','No statement periods returned. Finnhub Financial Statements may require Premium access.','warning');return;}
      let count=0;
      filings.slice(0,8).forEach(filing=>{
        const period=make('section','mt-financial-period');
        period.appendChild(make('strong','',(filing.year||'')+(filing.quarter?' · Q'+filing.quarter:'')+(filing.period?' · '+filing.period:'')+(filing.currency||filing.reportedCurrency?' · '+(filing.currency||filing.reportedCurrency):'')));
        const report=filing.report||filing,payload=report[statement]??filing[statement]??report.data??report,rows=flattenFinancialRows(payload,'',[]);
        if(!rows.length)period.appendChild(make('div','mt-empty','No line items were present in this report.'));
        rows.slice(0,80).forEach(item=>{const row=make('div','mt-financial-row');row.append(make('span','',item.label),make('strong','',fmtNumber(item.value,2)+(item.unit?' '+item.unit:'')));period.appendChild(row);count++;});
        root.appendChild(period);
      });
      status('mtFinancialStatementStatus',count+' statement line items returned across '+filings.length+' periods. Premium access may be required.','good');
    }catch(error){status('mtFinancialStatementStatus','Statement request failed: '+error.message,'warning');}
  }
  async function loadFundamentals() {
    const symbol=(fieldValue('mtFundamentalSymbol')||selectedSymbol()).toUpperCase();
    if(!symbol){status('mtFundamentalStatus','Enter a company ticker.','warning');return;}
    status('mtFundamentalStatus','Loading company profile and quote for '+symbol+'…','');
    try{
      const [profile,quote]=await Promise.all([
        finnhub('stock/profile2?symbol='+encodeURIComponent(symbol)),
        finnhub('quote?symbol='+encodeURIComponent(symbol))
      ]);
      const root=$('mtFundamentalCard');root.textContent='';
      const stats=[
        ['Company',profile.name||symbol],['Exchange',profile.exchange||'—'],
        ['Industry',profile.finnhubIndustry||'—'],['Country',profile.country||'—'],
        ['Market cap (provider units)',profile.marketCapitalization??'—'],
        ['Shares outstanding (millions)',profile.shareOutstanding??'—'],
        ['Last quote',quote.c?fmtPrice(quote.c):'—'],['Change',quote.dp!==undefined?fmtPct(quote.dp):'—'],
        ['Day high',quote.h??'—'],['Day low',quote.l??'—'],['Previous close',quote.pc??'—'],['IPO date',profile.ipo||'—']
      ];
      stats.forEach(([label,value])=>{
        const card=make('div','mt-stat-card');card.appendChild(make('small','',label));card.appendChild(make('strong','',value));root.appendChild(card);
      });
      status('mtFundamentalStatus','Profile and quote returned by Finnhub. Financial statements and advanced ratios may require a plan with fundamentals access.','good');
    }catch(error){status('mtFundamentalStatus',error.message,'warning');}
  }
  const FRED_NAMES={
    DGS10:'10-year Treasury yield',DGS2:'2-year Treasury yield',FEDFUNDS:'Federal funds rate',
    CPIAUCSL:'Consumer Price Index',UNRATE:'Unemployment rate',GDP:'Gross Domestic Product',T10Y2Y:'10Y minus 2Y Treasury spread'
  };
  async function loadMacro() {
    const series=fieldValue('mtFredSeries')||'DGS10';
    status('mtMacroStatus','Loading '+series+' from FRED…','');
    try{
      const data=await fred('series/observations?series_id='+encodeURIComponent(series)+'&sort_order=desc&limit=24');
      const observations=(data.observations||[]).filter(item=>item.value!=='.'&&Number.isFinite(Number(item.value)));
      const root=$('mtMacroRows');root.textContent='';
      observations.slice(0,18).forEach(item=>{
        const row=make('div','mt-data-row');
        const left=make('div');left.appendChild(make('strong','',item.date));left.appendChild(make('small','',FRED_NAMES[series]||series));
        row.append(left,make('strong','',item.value));root.appendChild(row);
      });
      const latest=observations[0];
      const previous=observations[1];
      $('mtMacroSummary').textContent='';
      if(latest){
        const summary=make('div','mt-stat-card');summary.appendChild(make('small','Latest observation · '+latest.date,FRED_NAMES[series]||series));summary.appendChild(make('strong','',latest.value));
        $('mtMacroSummary').appendChild(summary);
        if(previous){
          const diff=Number(latest.value)-Number(previous.value);
          const card=make('div','mt-stat-card');card.appendChild(make('small','','Change from prior observation'));card.appendChild(make('strong','',(diff>0?'+':'')+diff.toFixed(4)));
          $('mtMacroSummary').appendChild(card);
        }
      }
      status('mtMacroStatus',observations.length+' FRED observations returned. Frequency follows the source series.','good');
    }catch(error){status('mtMacroStatus',error.message,'warning');}
  }

  const YIELD_TENORS=[
    ['DGS1MO','1M'],['DGS3MO','3M'],['DGS6MO','6M'],['DGS1','1Y'],
    ['DGS2','2Y'],['DGS3','3Y'],['DGS5','5Y'],['DGS7','7Y'],
    ['DGS10','10Y'],['DGS20','20Y'],['DGS30','30Y']
  ];
  function renderYieldCurve(rows) {
    const root=$('mtYieldCurveChart');if(!root)return;
    root.textContent='';
    if(!rows.length){root.appendChild(make('div','mt-empty','No yield observations were returned.'));return;}
    const width=330,height=165,left=28,right=8,top=12,bottom=30;
    const values=rows.map(row=>row.value),min=Math.min(0,...values),max=Math.max(...values),span=Math.max(.1,max-min);
    const x=i=>left+(width-left-right)*(rows.length===1?0:i/(rows.length-1));
    const y=value=>top+(height-top-bottom)*(1-(value-min)/span);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('role','img');svg.setAttribute('aria-label','US Treasury yield curve, percent per annum');
    for(let i=0;i<=3;i++){
      const v=min+span*i/3,yy=y(v);
      const line=document.createElementNS(svg.namespaceURI,'line');line.setAttribute('x1',left);line.setAttribute('x2',width-right);line.setAttribute('y1',yy);line.setAttribute('y2',yy);line.setAttribute('class','yield-grid');svg.appendChild(line);
      const label=document.createElementNS(svg.namespaceURI,'text');label.setAttribute('x',left-5);label.setAttribute('y',yy+3);label.setAttribute('text-anchor','end');label.textContent=v.toFixed(1);svg.appendChild(label);
    }
    const axis=document.createElementNS(svg.namespaceURI,'line');axis.setAttribute('x1',left);axis.setAttribute('x2',width-right);axis.setAttribute('y1',height-bottom);axis.setAttribute('y2',height-bottom);axis.setAttribute('class','yield-axis');svg.appendChild(axis);
    const points=rows.map((row,i)=>x(i)+','+y(row.value)).join(' ');
    const path=document.createElementNS(svg.namespaceURI,'polyline');path.setAttribute('points',points);path.setAttribute('class','yield-line');svg.appendChild(path);
    rows.forEach((row,i)=>{
      const cx=x(i),cy=y(row.value);
      const circle=document.createElementNS(svg.namespaceURI,'circle');circle.setAttribute('cx',cx);circle.setAttribute('cy',cy);circle.setAttribute('r',3);circle.setAttribute('class','yield-dot');svg.appendChild(circle);
      const tenor=document.createElementNS(svg.namespaceURI,'text');tenor.setAttribute('x',cx);tenor.setAttribute('y',height-15);tenor.setAttribute('text-anchor','middle');tenor.textContent=row.label;svg.appendChild(tenor);
      const value=document.createElementNS(svg.namespaceURI,'text');value.setAttribute('x',cx);value.setAttribute('y',cy-7);value.setAttribute('text-anchor','middle');value.textContent=row.value.toFixed(2);svg.appendChild(value);
    });
    root.appendChild(svg);
  }
  async function loadYieldCurve() {
    status('mtYieldCurveStatus','Loading 11 US Treasury maturities from FRED…','');
    const results=await Promise.allSettled(YIELD_TENORS.map(async([series,label])=>{
      const data=await fred('series/observations?series_id='+series+'&sort_order=desc&limit=5');
      const latest=(data.observations||[]).find(item=>item.value!=='.'&&Number.isFinite(Number(item.value)));
      if(!latest)throw new Error('No recent observation for '+series);
      return {series,label,value:Number(latest.value),date:latest.date};
    }));
    const rows=results.filter(result=>result.status==='fulfilled').map(result=>result.value);
    const failed=results.filter(result=>result.status==='rejected').length;
    if(!rows.length){status('mtYieldCurveStatus','Yield curve unavailable. Check FRED key and series access.','warning');return;}
    renderYieldCurve(rows);
    const dates=[...new Set(rows.map(row=>row.date))];
    status('mtYieldCurveStatus',rows.length+' of 11 maturities · observation date(s): '+dates.join(', ')+(failed?' · '+failed+' series unavailable':''),'good');
  }
  // Crypto market list ----------------------------------------------------------------
  async function loadCryptoMarkets() {
    status('mtScreenerStatus','Loading aggregated crypto market data…','');
    try{
      const data=await coinGecko('coins/markets?vs_currency=usd&order=market_cap_desc&per_page=60&page=1&sparkline=false&price_change_percentage=24h');
      if(!Array.isArray(data))throw new Error('CoinGecko did not return a market list.');
      cryptoAssets=data;screenerMode='crypto';renderCryptoInScreener(cryptoAssets);
      status('mtScreenerStatus',data.length+' crypto assets · CoinGecko · Demo API key recommended for consistent quota.','good');
    }catch(error){status('mtScreenerStatus','Deriv screener remains available. Crypto feed: '+error.message,'warning');}
  }
  function renderCryptoInScreener(items) {
    const root=$('mtScreenerRows');if(!root)return;
    const query=String($('mtScreenerSearch')?.value||'').trim().toLowerCase();
    const rows=(items||[]).filter(item=>(String(item.symbol||'')+' '+String(item.name||'')).toLowerCase().includes(query));
    root.textContent='';
    if(!rows.length){root.appendChild(make('div','mt-empty','No crypto assets match this search.'));return;}
    rows.forEach(item=>{
      const row=make('div','mt-market-row'),symbol=String(item.symbol||'').toUpperCase();
      const identity=make('div');identity.appendChild(make('strong','',symbol));identity.appendChild(make('small','',cleanText(item.name,70)+' · Crypto · CoinGecko'));
      const qwrap=make('div','mt-market-quote-wrap');qwrap.appendChild(make('div','mt-market-quote',fmtPrice(item.current_price)));
      const change=Number(item.price_change_percentage_24h),cls=change>=0?'positive':'negative';
      qwrap.appendChild(make('div','mt-market-change '+cls,fmtPct(change)+' · 24h'));
      const action=make('button','mt-market-open','＋ List');action.type='button';action.addEventListener('click',()=>addToSelectedList(symbol));
      row.append(identity,qwrap,action);root.appendChild(row);
    });
  }

  function downloadText(filename,content,mime) {
    const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download=filename;
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
  function bind() {
    $('mtLoadCrypto')?.addEventListener('click',()=>{closeExternalChart();loadCryptoMarkets();});
    $('mtLoadDeriv')?.addEventListener('click',showDerivScreener);
    $('mtLoadStocks')?.addEventListener('click',loadStockScreener);
    $('mtScreenerSearch')?.addEventListener('input',()=>{if(screenerMode==='stocks')renderStockScreener();else if(screenerMode==='crypto')renderCryptoInScreener(cryptoAssets);else renderScreener();});
    $('mtScreenerCategory')?.addEventListener('change',renderScreener);
    $('mtScreenerSort')?.addEventListener('change',renderScreener);
    $('mtHeatmapCategory')?.addEventListener('change',renderHeatmap);
    $('mtWatchlistSelect')?.addEventListener('change',()=>{watchState.selectedId=$('mtWatchlistSelect').value;renderWatchlists();});
    $('mtCreateWatchlist')?.addEventListener('click',createWatchlist);
    $('mtRenameWatchlist')?.addEventListener('click',renameWatchlist);
    $('mtDeleteWatchlist')?.addEventListener('click',deleteWatchlist);
    $('mtAddCurrentWatch')?.addEventListener('click',()=>addToSelectedList(selectedSymbol()));
    $('mtExportWatchlists')?.addEventListener('click',exportWatchlists);
    $('mtImportWatchlists')?.addEventListener('change',event=>importWatchlists(event.target.files?.[0]));
    $('mtCreatePortfolio')?.addEventListener('click',createPortfolio);
    $('mtPortfolioSelect')?.addEventListener('change',()=>{portfolioState.selectedId=$('mtPortfolioSelect').value;renderPortfolio();});
    $('mtAddHolding')?.addEventListener('click',addHolding);
    $('mtExportPortfolio')?.addEventListener('click',exportPortfolio);
    $('mtLoadCalendar')?.addEventListener('click',loadCalendar);
    $('mtLoadExpirations')?.addEventListener('click',loadOptionExpirations);
    $('mtLoadOptionChain')?.addEventListener('click',loadOptionChain);
    $('mtOptionsSide')?.addEventListener('change',()=>renderOptionChain(window._twbOptionRows||[]));
    $('mtOptionsSearch')?.addEventListener('input',()=>renderOptionChain(window._twbOptionRows||[]));
    $('mtLoadNews')?.addEventListener('click',loadNews);
    $('mtLoadCompanyNews')?.addEventListener('click',loadCompanyNews);
    $('mtLoadFundamentals')?.addEventListener('click',loadFundamentals);
    $('mtLoadFinancialStatement')?.addEventListener('click',loadFinancialStatement);
    $('mtLoadMacro')?.addEventListener('click',loadMacro);
    $('mtLoadYieldCurve')?.addEventListener('click',loadYieldCurve);
    $('mtSaveFinnhub')?.addEventListener('click',()=>saveKey('finnhub','mtFinnhubKey','mtFinnhubStatus'));
    $('mtSaveCoinGecko')?.addEventListener('click',()=>saveKey('coingecko','mtCoinGeckoKey','mtCoinGeckoStatus'));
    $('mtSaveFred')?.addEventListener('click',()=>saveKey('fred','mtFredKey','mtFredStatus'));
    $('mtSaveTe')?.addEventListener('click',()=>saveKey('tradingeconomics','mtTeKey','mtTeStatus'));
    $('mtSaveTradier')?.addEventListener('click',()=>saveKey('tradier','mtTradierKey','mtTradierStatus'));
    $('mtTestTradier')?.addEventListener('click',testTradier);
    $('mtTestFinnhub')?.addEventListener('click',()=>testProvider('finnhub'));
    $('mtTestCoinGecko')?.addEventListener('click',()=>testProvider('coingecko'));
    $('mtTestFred')?.addEventListener('click',()=>testProvider('fred'));
    $('mtTestTe')?.addEventListener('click',()=>testProvider('tradingeconomics'));
    $('mtClearProviderKeys')?.addEventListener('click',()=>{
      Object.values(KEYS).forEach(key=>{try{sessionStorage.removeItem(key);}catch(_){}});
      loadSavedProviderState();
      ['mtFinnhubKey','mtCoinGeckoKey','mtFredKey','mtTeKey','mtTradierKey'].forEach(id=>{if($(id))$(id).value='';});
    });
    $('chartSymbol')?.addEventListener('change',()=>{
      closeExternalChart();
      if($('mtFundamentalSymbol')&&!$('mtFundamentalSymbol').value)$('mtFundamentalSymbol').value=selectedSymbol();
      if($('mtNewsSymbol')&&!$('mtNewsSymbol').value)$('mtNewsSymbol').value=selectedSymbol();
      renderWatchlists();renderPortfolio();
    });
    window.addEventListener('twoberich:catalogue',event=>loadCatalogue(event.detail?.symbols||[]));
    window.addEventListener('twoberich:external-timeframe',()=>{const ext=externalChart();if(ext)openFinnhubStockChart(ext.symbol,ext.displayName);});
    window.addEventListener('twoberich:marketquote',event=>onQuote(event.detail));
    window.addEventListener('twoberich:streamstatus',event=>status('mtScreenerStatus',event.detail?.message||event.detail?.status||'Streaming status changed.',event.detail?.status==='error'?'warning':''));
    const from=$('mtCalendarFrom'),to=$('mtCalendarTo');
    if(from)from.value=todayIso();
    if(to)to.value=dateOffset(7);
    if($('mtFundamentalSymbol'))$('mtFundamentalSymbol').value=selectedSymbol();
    if($('mtNewsSymbol'))$('mtNewsSymbol').value=selectedSymbol();
    loadSavedProviderState();renderWatchlists();renderPortfolio();
    if(window.TWBMarketFeed?.getCatalogue)loadCatalogue(window.TWBMarketFeed.getCatalogue());
    if(window.TWBMarketFeed?.getQuotes)window.TWBMarketFeed.getQuotes().forEach(onQuote);
    renderScreener();renderHeatmap();
  }
  document.addEventListener('DOMContentLoaded',bind);
  window.TWBMarketDesk={
    refresh:()=>{renderScreener();renderHeatmap();renderWatchlists();renderPortfolio();},
    loadNews,loadCalendar,loadMacro,loadFundamentals,loadCryptoMarkets,
    openScreener:()=>document.querySelector('[data-right-tab="screener"]')?.click()
  };
})();