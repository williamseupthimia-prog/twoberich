/* TWOBERICH Deriv market catalogue + public live data feed.
   Loads every active underlying returned by Deriv's current public API.
   No authentication, account access, or trade execution. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
const TIMEFRAMES={M1:60,M5:300,M15:900,M30:1800,H1:3600,H2:7200,H4:14400,D1:86400};
let ws=null,heartbeat=null,generation=0,bars=[],period=60,selectedName='',selectedCode='';
let catalogue=[],scanRequested=false,backtestRequested=false,backtestBusy=false,historyLoaded=false,lastBarSeen=null,activeSubscription=null,screenerSubscription=null;
const marketQuotes=new Map(),screenerStreamSymbols=new Set(),screenerRequestSymbols=new Map(),screenerSubscriptions=new Map();
let autoScanWanted=false,autoScanRunning=false,autoScanQueue=[],autoScanCurrent=null;
let autoScanRequestId=10000,autoScanRequestIds=new Set(),autoScanDiscardIds=new Set(),autoScanTimer=null,autoScanTimeout=null;
let autoScanStats={total:0,completed:0,failed:0,cycle:0},autoScanSetups=new Map(),autoScanLastBars=new Map();


function setStatus(text,good=false){
 const el=document.querySelector('.status');
 if(el)el.innerHTML='<i style="background:'+(good?'#49d6a3':'#f4c96b')+'"></i>'+text;
}
function setMessage(title,body){
 const el=$('scanResult');
 if(el){el.textContent='';const strong=document.createElement('strong');strong.textContent=title;el.appendChild(strong);el.appendChild(document.createTextNode(body));}
}
function human(s){return String(s||'Other').replace(/[_-]+/g,' ').replace(/\b\w/g,x=>x.toUpperCase())}
function symbolCode(x){return x.underlying_symbol||x.symbol||''}
function symbolName(x){return x.underlying_symbol_name||x.display_name||symbolCode(x)}
function getMarket(x){return human(x.market||'Other')}
function getSubmarket(x){return human(x.submarket||x.subgroup||'General')}
function getSelected(){
 const select=$('symbol');
 if(!select)return null;
 return catalogue.find(x=>symbolCode(x)===select.value)||null;
}
function setCount(filtered=catalogue.length){
 const el=$('assetCount');
 const activeCount=catalogue.filter(item=>!item._twoberichManualEntry).length;
 const hasZec=catalogue.some(item=>String(symbolCode(item)).toUpperCase()==='ZECUSD');
 if(el)el.textContent=filtered===catalogue.length
  ? activeCount+' active Deriv instruments'+(hasZec?' · ZECUSD quick-add available':'')
  : filtered+' matching markets · '+activeCount+' active Deriv instruments';
}
function syncChartAssetPicker(){
 const source=$('symbol'),target=$('chartSymbol');if(!source||!target)return;
 const previous=target.value;target.textContent='';
 for(const option of source.children)target.appendChild(option.cloneNode(true));
 if([...target.options].some(o=>o.value===previous))target.value=previous;else target.value=source.value;
}
function renderAssetOptions(){
 const select=$('symbol');if(!select)return;
 const previous=select.value;
 const query=String($('assetSearch')?.value||'').trim().toLowerCase();
 const filtered=catalogue.filter(x=>{
  const hay=[symbolName(x),symbolCode(x),x.market,x.submarket,x.subgroup,x.underlying_symbol_type].join(' ').toLowerCase();
  return !query||hay.includes(query);
 });
 const groups=new Map();
 for(const item of filtered){
  const group=String(symbolCode(item)).toUpperCase()==='ZECUSD'
   ? '00 / Featured Crypto'
   : getMarket(item)+' / '+getSubmarket(item);
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(item);
 }
 select.textContent='';
 if(!filtered.length){
  const o=document.createElement('option');o.value='';o.textContent='No markets match your search';select.appendChild(o);
  setCount(0);syncChartAssetPicker();return;
 }
 for(const groupName of [...groups.keys()].sort((a,b)=>a.localeCompare(b))){
  const group=document.createElement('optgroup');group.label=groupName;
  for(const item of groups.get(groupName).sort((a,b)=>symbolName(a).localeCompare(symbolName(b)))){
   const code=symbolCode(item);if(!code)continue;
   const option=document.createElement('option');option.value=code;
   const name=symbolName(item);
   const isClosed=Number(item.exchange_is_open)===0;
   const isSuspended=Number(item.is_trading_suspended)===1;
   option.textContent=name+(item._twoberichManualEntry?' — Deriv MT5 CFD · public-feed check':isSuspended?' — Suspended':isClosed?' — Market closed':'');
   option.title=code+' · '+groupName;
   group.appendChild(option);
  }
  if(group.children.length)select.appendChild(group);
 }
 if([...select.options].some(o=>o.value===previous))select.value=previous;
 else {
  const stepIndex=filtered.find(x=>/step[\s_-]*index/i.test(symbolName(x)+' '+symbolCode(x)));
  const preferredVolatility=catalogue.find(x=>symbolCode(x)==='1HZ75V'&&!query);
  const firstSynthetic=filtered.find(x=>/synthetic/i.test(String(x.market||''))||/volatility|jump index|crash|boom/i.test(symbolName(x)));
  const fallback=stepIndex||preferredVolatility||firstSynthetic||filtered[0];
  select.value=symbolCode(fallback);
 }
 setCount(filtered.length);syncChartAssetPicker();
}
function normaliseSymbols(raw){
 const seen=new Set(),out=[];
 for(const x of raw||[]){
  const code=symbolCode(x),name=symbolName(x);
  if(!code||!name||seen.has(code))continue;
  seen.add(code);out.push({...x,underlying_symbol:code,underlying_symbol_name:name});
 }
 // Deriv lists ZEC/USD for CFD trading on MT5, Deriv X and cTrader.
 // The public options WebSocket may not expose every MT5 CFD symbol. Keep a
 // clearly marked manual fallback so users can try the exact symbol without
 // fabricating price data or treating it as confirmed active market metadata.
 if(!out.some(x=>String(symbolCode(x)).toUpperCase()==='ZECUSD')){
  out.push({
   underlying_symbol:'ZECUSD',
   underlying_symbol_name:'Zcash vs US Dollar',
   market:'cryptocurrency',
   submarket:'crypto',
   subgroup:'ZECUSD',
   underlying_symbol_type:'cryptocurrency',
   _twoberichManualEntry:true
  });
 }
 return out;
}
function stopSocket(){
 if(heartbeat){clearInterval(heartbeat);heartbeat=null}
 if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close()}catch(_){}}
 ws=null;activeSubscription=null;screenerSubscription=null;screenerStreamSymbols.clear();screenerRequestSymbols.clear();screenerSubscriptions.clear();marketQuotes.clear();
}
function connect(){
 const run=++generation;
 stopSocket();bars=[];historyLoaded=false;lastBarSeen=null;
 period=TIMEFRAMES[$('timeframe')?.value||'M1']||60;
 setStatus('Connecting to Deriv catalogue…');
 setMessage('Loading Deriv markets','Retrieving the active underlying markets available from Deriv’s public market-data service.');
 const socket=new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');ws=socket;
 const send=payload=>{
  if(socket.readyState!==WebSocket.OPEN)throw new Error('Deriv connection is not ready');
  socket.send(JSON.stringify(payload));
 };
 socket.onopen=()=>{
  if(run!==generation)return;
  setStatus('Connected · loading all markets');
  send({active_symbols:'full',req_id:1});
  heartbeat=setInterval(()=>{if(run===generation&&socket.readyState===WebSocket.OPEN)send({ping:1})},30000);
 };
 socket.onmessage=event=>{
  if(run!==generation)return;
  let data;try{data=JSON.parse(event.data)}catch(_){return}
  if(data.error){
   if(handleAutoScanResponse(data))return;
   const errorText=String(data.error.message||'Unable to retrieve market data.');
   setStatus('Deriv data error');
   if(backtestBusy){
    backtestBusy=false;backtestRequested=false;
    const button=$('runBacktest');if(button){button.disabled=false;button.textContent='Backtest selected asset'}
    const statusText=$('backtestStatus');if(statusText)statusText.textContent='Backtest could not retrieve this history: '+errorText;
    if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.renderBacktest({error:errorText});
   }
   if(selectedCode==='ZECUSD'){
    setMessage('ZECUSD public-feed check failed', 'Deriv lists ZEC/USD as a CFD instrument on MT5, Deriv X and cTrader, but this public chart endpoint did not return its market data. Use the supported broker feed/MT5 connection for ZECUSD candles; no synthetic price data has been substituted. Details: '+errorText);
   }else{
    setMessage('Deriv returned an error',errorText);
   }
   return;
  }
  if(Array.isArray(data.active_symbols)){
   catalogue=normaliseSymbols(data.active_symbols);
   renderAssetOptions();
   window.dispatchEvent(new CustomEvent('twoberich:catalogue',{detail:{symbols:catalogue.map(item=>({...item}))}}));
   subscribeScreenerSymbols(send);
   const available=catalogue.filter(item=>!item._twoberichManualEntry).length;
   if(!available){
    setStatus('No active markets returned');
    setMessage('No active markets found','Deriv did not return any active symbols for the public catalogue.');
    return;
   }
   setStatus(available+' active Deriv markets loaded'+(catalogue.some(item=>item._twoberichManualEntry)?' · ZECUSD quick-add available':''),true);
   if(autoScanWanted)startAutoScanner();
   if(backtestRequested)startBacktestSelected(run);
   else {
    // Open the selected chart on first page load so the workspace is live immediately.
    if(!scanRequested)scanRequested=true;
    startSelectedMarket(run);
   }
   return;
  }
  if(data.candles&&handleAutoScanResponse(data))return;
  if(data.candles&&Number(data.req_id??data.echo_req?.req_id)===4){
   const testCandles=data.candles.map(c=>({time:Number(c.epoch??c.open_time),open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)}))
    .filter(c=>Number.isFinite(c.time)&&Number.isFinite(c.open)&&Number.isFinite(c.high)&&Number.isFinite(c.low)&&Number.isFinite(c.close));
   const button=$('runBacktest');if(button){button.disabled=true;button.textContent='Running historical test…'}
   const statusText=$('backtestStatus');if(statusText)statusText.textContent='Received '+testCandles.length+' candles. Running all 25 strategy modules and the combined confluence test…';
   setTimeout(()=>{
    try{
     const report=window.TWOBERICH_ENGINE.backtest(testCandles,{symbol:selectedName,timeframe:$('timeframe').value},{maxHoldBars:Number($('backtestHold')?.value||48),costR:Number($('backtestCostR')?.value||0)});
     window.TWOBERICH_ENGINE.renderBacktest(report,{symbol:selectedName,timeframe:$('timeframe').value});
     if(statusText)statusText.textContent=report.error||'Backtest completed for '+selectedName+' on '+$('timeframe').value+'. Inspect the out-of-sample columns before judging any strategy.';
     setStatus('Backtest completed · '+selectedName,true);
    }catch(error){
     if(statusText)statusText.textContent='Backtest failed: '+String(error);
     window.TWOBERICH_ENGINE.renderBacktest({error:String(error)});
    }finally{
     backtestBusy=false;backtestRequested=false;
     if(button){button.disabled=false;button.textContent='Run backtest again'}
     if(scanRequested)startSelectedMarket();
    }
   },50);
   return;
  }
  if(data.candles){
   bars=data.candles.map(c=>({
    time:Number(c.epoch??c.open_time),
    open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)
   })).filter(c=>Number.isFinite(c.time)&&Number.isFinite(c.open)&&Number.isFinite(c.high)&&Number.isFinite(c.low)&&Number.isFinite(c.close));
   if(!bars.length){
    setStatus('No candle history');
    if(selectedCode==='ZECUSD'){
     setMessage('ZECUSD requires its broker feed', 'Deriv lists ZEC/USD as a CFD on MT5, Deriv X and cTrader, but this public chart endpoint returned no candles. The pair is available in the selector; a compatible Deriv MT5/CFD market-data connection is needed to display its live chart.');
    }else{
     setMessage('No candles returned','This market may be closed, suspended, or may not provide candle history. Choose another instrument.');
    }
    return;
   }
   historyLoaded=true;
   window.dispatchEvent(new CustomEvent('twoberich:history',{detail:{symbol:selectedCode,name:selectedName,timeframe:$('timeframe').value,bars:bars.map(bar=>({...bar}))}}));
   setStatus('Live data · '+selectedName,true);
   setMessage('Market data connected','Loaded '+bars.length+' candles for '+selectedName+' ('+$('timeframe').value+'). The 25 strategy modules will evaluate completed candles only.');
   if(window.TWBChart){window.TWBChart.setBars(bars,{symbol:selectedName,timeframe:$('timeframe').value});window.TWBChart.setStatus('Live price stream connected',true)}
   if(!screenerStreamSymbols.has(selectedCode))send({ticks:selectedCode,subscribe:1,req_id:3});
   evaluateClosed();
   return;
  }
  if(data.subscription&&data.subscription.id){
   const requestId=Number(data.req_id??data.echo_req?.req_id);
   if(requestId===10)screenerSubscription=data.subscription.id;
   else if(requestId===3)activeSubscription=data.subscription.id;
   else if(screenerRequestSymbols.has(requestId))screenerSubscriptions.set(requestId,data.subscription.id);
  }
  if(data.tick)onTick(data.tick,Number(data.req_id??data.echo_req?.req_id));
 };
 socket.onerror=()=>{
  if(run!==generation)return;
  setStatus('Connection error');
  setMessage('Could not reach Deriv','Check your internet connection and try Start analysis again.');
 };
 socket.onclose=()=>{
  if(run!==generation)return;
  if(heartbeat){clearInterval(heartbeat);heartbeat=null}
  historyLoaded=false;setStatus('Deriv feed disconnected');
 };
}
let mt5BridgeTimer=null,mt5BridgeBusy=false,mt5BridgeGeneration=0;

function stopMT5Bridge(){
 if(mt5BridgeTimer){clearInterval(mt5BridgeTimer);mt5BridgeTimer=null;}
 mt5BridgeGeneration++;
 mt5BridgeBusy=false;
}

async function pollMT5Bridge(run,symbol,timeframe,bridgeGeneration){
 if(mt5BridgeBusy)return;
 mt5BridgeBusy=true;
 try{
  if(!window.TWBMT5Bridge||typeof window.TWBMT5Bridge.getMarket!=='function')throw new Error('MT5 bridge browser client did not load.');
  const feed=await window.TWBMT5Bridge.getMarket(symbol,timeframe);
  if(run!==generation||bridgeGeneration!==mt5BridgeGeneration)return;
  const incoming=(feed.bars||[]).map(x=>({
   time:Number(x.time),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)
  })).filter(x=>Number.isFinite(x.time)&&[x.open,x.high,x.low,x.close].every(Number.isFinite))
    .sort((a,b)=>a.time-b.time);
  if(!incoming.length)throw new Error('MT5 bridge has not published candle history for '+symbol+' '+timeframe+'.');

  const priorLast=bars.length?bars[bars.length-1].time:0;
  if(!historyLoaded||!bars.length){
   bars=incoming.slice(-2200);
   historyLoaded=true;
   if(window.TWBChart){
    window.TWBChart.setBars(bars,{symbol:selectedName,timeframe});
    window.TWBChart.setStatus('MT5 live feed connected · '+symbol,true);
   }
   setMessage('MT5 market data connected','Received '+bars.length+' candles from your Deriv MT5 terminal for '+symbol+' ('+timeframe+'). Analysis uses the terminal candle feed.');
  }else{
   const merged=new Map(bars.map(bar=>[bar.time,bar]));
   for(const bar of incoming)merged.set(bar.time,bar);
   bars=[...merged.values()].sort((a,b)=>a.time-b.time).slice(-2200);
   const latest=bars[bars.length-1];
   if(latest.time>priorLast){
    if(window.TWBChart)window.TWBChart.setBars(bars,{symbol:selectedName,timeframe});
    evaluateClosed();
   }else if(window.TWBChart){
    window.TWBChart.updateBar(latest);
   }
  }

  historyLoaded=bars.length>=66;
  if(feed.last!==null&&feed.last!==undefined)updatePrice(feed.last);
  else updatePrice(bars[bars.length-1].close);
  const age=Number(feed.age_seconds||0);
  if(feed.stale||age>15){
   setStatus('MT5 bridge connected · waiting for fresh ZECUSD ticks');
   if(window.TWBChart)window.TWBChart.setStatus('MT5 data is stale · check the MT5 terminal');
  }else{
   setStatus('MT5 live · '+symbol+' · '+timeframe,true);
   if(window.TWBChart)window.TWBChart.setStatus('Live Deriv MT5 candles connected',true);
  }
  const meta=$('feedMeta');
  if(meta)meta.textContent=symbol+' · '+timeframe+' · Deriv MT5 terminal · received '+age+'s ago';
 }catch(error){
  if(run!==generation||bridgeGeneration!==mt5BridgeGeneration)return;
  const message=String(error&&error.message||error);
  if(error&&error.status===404){
   setStatus('Waiting for MT5 Expert Advisor');
   setMessage('Connect your Deriv MT5 terminal','Attach TWOBERICH_MT5_Bridge.mq5 to your ZECUSD chart in MT5, enable WebRequest for the TWOBERICH bridge URL, and enter the bridge token. This chart will load as soon as MT5 publishes its candles.');
   if(window.TWBChart)window.TWBChart.setStatus('Waiting for Deriv MT5 bridge data');
  }else{
   setStatus('MT5 bridge unavailable');
   setMessage('Could not read MT5 market data',message);
   if(window.TWBChart)window.TWBChart.setStatus('MT5 bridge connection error');
  }
 }finally{
  if(bridgeGeneration===mt5BridgeGeneration)mt5BridgeBusy=false;
 }
}

function startMT5Bridge(symbol,timeframe,run=generation){
 stopMT5Bridge();
 const bridgeGeneration=mt5BridgeGeneration;
 setStatus('Connecting to Deriv MT5 bridge…');
 setMessage('Waiting for your MT5 terminal','This symbol is routed to the MT5 bridge, not the Deriv public options feed.');
 if(window.TWBChart)window.TWBChart.setStatus('Waiting for Deriv MT5 market data');
 const poll=()=>pollMT5Bridge(run,symbol,timeframe,bridgeGeneration);
 poll();
 mt5BridgeTimer=setInterval(poll,1500);
}

function startSelectedMarket(run=generation){
 stopMT5Bridge();
 const selected=getSelected();
 if(!selected){
  setStatus('Choose a market');
  setMessage('No market selected','Choose an instrument from the full Deriv market list.');
  return;
 }
 selectedCode=symbolCode(selected);
 selectedName=symbolName(selected);
 period=TIMEFRAMES[$('timeframe')?.value||'M1']||60;
 bars=[];historyLoaded=false;lastBarSeen=null;
 if(selected._twoberichManualEntry&&String(selectedCode).toUpperCase()==='ZECUSD'){
  if(window.TWBChart){
   window.TWBChart.setMeta({symbol:selectedName,timeframe:$('timeframe').value});
   window.TWBChart.setBars([],{symbol:selectedName,timeframe:$('timeframe').value});
  }
  startMT5Bridge(selectedCode,$('timeframe').value,run);
  return;
 }
 if(window.TWBChart){window.TWBChart.setMeta({symbol:selectedName,timeframe:$('timeframe').value});window.TWBChart.setBars([],{symbol:selectedName,timeframe:$('timeframe').value});window.TWBChart.setStatus('Loading '+selectedName+' · '+$('timeframe').value+' history…')}
 const socket=ws;
 if(activeSubscription){try{socket.send(JSON.stringify({forget:activeSubscription}))}catch(_){}activeSubscription=null;}
 if(!socket||socket.readyState!==WebSocket.OPEN){connect();return}
 setStatus('Loading '+selectedName+' history…');
 setMessage('Preparing market analysis','Requesting '+$('timeframe').value+' candles for '+selectedName+'.');
 const historyCount=Math.max(250,Math.min(2000,Math.ceil(86400/period)+300));
 socket.send(JSON.stringify({
  ticks_history:selectedCode,count:historyCount,end:'latest',style:'candles',
  granularity:period,req_id:2
 }));
}

function startBridgeBacktest(selected,count){
 const timeframe=$('timeframe')?.value||'M1';
 const statusText=$('backtestStatus');
 if(statusText)statusText.textContent='Loading '+count+' historical '+timeframe+' candles from Deriv MT5 for '+symbolName(selected)+'…';
 setStatus('Downloading MT5 backtest history…');
 if(!window.TWBMT5Bridge){
  if(statusText)statusText.textContent='MT5 bridge client did not load.';
  backtestBusy=false;backtestRequested=false;
  const button=$('runBacktest');if(button){button.disabled=false;button.textContent='Backtest selected asset'}
  return;
 }
 window.TWBMT5Bridge.getMarket(symbolCode(selected),timeframe).then(feed=>{
  const candles=(feed.bars||[]).map(x=>({
   time:Number(x.time),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)
  })).filter(x=>Number.isFinite(x.time)&&[x.open,x.high,x.low,x.close].every(Number.isFinite)).sort((a,b)=>a.time-b.time).slice(-count);
  if(candles.length<100)throw new Error('MT5 bridge has fewer than 100 candles for '+timeframe+'.');
  const report=window.TWOBERICH_ENGINE.backtest(candles,{symbol:symbolName(selected),timeframe},{maxHoldBars:Number($('backtestHold')?.value||48),costR:Number($('backtestCostR')?.value||0)});
  window.TWOBERICH_ENGINE.renderBacktest(report,{symbol:symbolName(selected),timeframe});
  if(statusText)statusText.textContent=report.error||'Backtest completed using '+candles.length+' candles from the connected Deriv MT5 terminal.';
  setStatus('MT5 backtest completed · '+symbolCode(selected),true);
 }).catch(error=>{
  if(statusText)statusText.textContent='MT5 backtest unavailable: '+String(error.message||error);
  window.TWOBERICH_ENGINE.renderBacktest({error:String(error.message||error)});
 }).finally(()=>{
  backtestBusy=false;backtestRequested=false;
  const button=$('runBacktest');if(button){button.disabled=false;button.textContent='Backtest selected asset'}
 });
}

function startBacktestSelected(){
 const selected=getSelected();
 if(!selected){
  setMessage('No market selected','Choose an instrument before running a backtest.');
  backtestBusy=false;backtestRequested=false;
  const button=$('runBacktest');if(button){button.disabled=false;button.textContent='Backtest selected asset'}
  return;
 }
 selectedCode=symbolCode(selected);selectedName=symbolName(selected);
 period=TIMEFRAMES[$('timeframe')?.value||'M1']||60;
 const count=Math.max(100,Math.min(2000,Number($('backtestBars')?.value||2000)));
 if(selected._twoberichManualEntry&&String(selectedCode).toUpperCase()==='ZECUSD'){
  startBridgeBacktest(selected,count);
  return;
 }
 if(activeSubscription){try{ws.send(JSON.stringify({forget:activeSubscription}))}catch(_){}activeSubscription=null}
 const statusText=$('backtestStatus');
 if(statusText)statusText.textContent='Requesting '+count+' historical '+$('timeframe').value+' candles for '+selectedName+'…';
 setStatus('Downloading backtest history…');
 if(!ws||ws.readyState!==WebSocket.OPEN){connect();return}
 ws.send(JSON.stringify({ticks_history:selectedCode,count,end:'latest',style:'candles',granularity:period,req_id:4}));
}
function runBacktest(){
 if(backtestBusy)return;
 backtestRequested=true;backtestBusy=true;
 const button=$('runBacktest');if(button){button.disabled=true;button.textContent='Loading historical data…'}
 const result=$('backtestResults');if(result)result.textContent='Waiting for historical candles…';
 if(catalogue.length&&ws&&ws.readyState===WebSocket.OPEN)startBacktestSelected();
 else connect();
}

function scanTimeframes(){
 const selected=[...document.querySelectorAll('[data-scan-timeframe]:checked')].map(el=>el.value).filter(tf=>TIMEFRAMES[tf]);
 return selected.length?selected:['M1','M5','M15','H1','H4'];
}
function setAutoScanStatus(message,good=false){
 const el=$('autoScanStatus');if(el){el.textContent=message;el.dataset.good=good?'1':'0';}
 const progress=$('autoScanProgress');
 if(progress)progress.textContent=autoScanStats.total
  ? autoScanStats.completed+' / '+autoScanStats.total+' instruments/timeframes · '+autoScanStats.failed+' unavailable'
  : 'Waiting to start';
 const toggle=$('autoScanToggle');if(toggle){toggle.textContent=autoScanRunning?'Scanner running':'Start full scan';toggle.disabled=autoScanRunning;}
 const stop=$('autoScanStop');if(stop)stop.disabled=!autoScanRunning;
}
function escapeHTML(value){
 return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function chartSignalFromSetup(setup){
 return {state:'QUALIFIED',confirmed:true,side:setup.side,entry:setup.entry,sl:setup.sl,tp1:setup.tp1,tp2:setup.tp2,barTime:setup.barTime,score:setup.score};
}
function isSameChart(symbol,timeframe){
 const selected=getSelected();
 return !!selected&&symbolCode(selected)===symbol&&$('timeframe')?.value===timeframe;
}
function updateChartSetup(symbol,timeframe){
 if(!window.TWBChart||!isSameChart(symbol,timeframe))return;
 const setup=autoScanSetups.get(symbol+'|'+timeframe);
 window.TWBChart.setSignal(setup?chartSignalFromSetup(setup):null);
}
function maintainSetup(setup,barsForSetup,periodSeconds){
 let latest=barsForSetup[barsForSetup.length-1];
 if(!latest)return false;
 for(const bar of barsForSetup){
  if(bar.time<=setup.lastCheckedBarTime||bar.time<=setup.barTime)continue;
  const stopHit=setup.direction==='LONG'?bar.low<=setup.sl:bar.high>=setup.sl;
  const targetHit=setup.direction==='LONG'?bar.high>=setup.tp2:bar.low<=setup.tp2;
  // Conservative assumption: a candle touching SL and TP2 is treated as a stop first.
  if(stopHit)return false;
  if(targetHit)return false;
 }
 setup.lastCheckedBarTime=Math.max(setup.lastCheckedBarTime,latest.time);
 if(latest.time>=setup.expiresAt)return false;
 return true;
}
function addOrMaintainSetup(analysis,barsForSetup,periodSeconds){
 const identity=analysis.identity;
 const previous=autoScanSetups.get(identity);
 if(previous&&!maintainSetup(previous,barsForSetup,periodSeconds)){
  autoScanSetups.delete(identity);
 }
 if(analysis.state==='QUALIFIED'&&Number(analysis.expiresAt)>Date.now()/1000){
  const existing=autoScanSetups.get(identity);
  if(!existing||existing.signalId!==analysis.signalId){
   autoScanSetups.set(identity,Object.assign({},analysis,{lastCheckedBarTime:analysis.barTime}));
  }
 }
 renderAutoScanSetups();
 updateChartSetup(analysis.symbol,analysis.timeframe);
}
function renderAutoScanSetups(){
 const root=$('autoScanResults');if(!root)return;
 const now=Date.now()/1000;
 for(const [key,setup] of autoScanSetups){if(Number(setup.expiresAt)<=now)autoScanSetups.delete(key);}
 const items=[...autoScanSetups.values()].sort((a,b)=>b.score-a.score||b.barTime-a.barTime).slice(0,30);
 if(!items.length){
  root.innerHTML='<div class="empty"><strong>No fully confirmed setups yet</strong>The scanner will list a setup only after the core strategy engine and at least two institutional confirmations agree. No setup is not a failure; it means the filters have not aligned.</div>';
  const count=$('autoScanSetupCount');if(count)count.textContent='0 ready';
  return;
 }
 const fmtPrice=value=>window.TWOBERICH_ENGINE?.formatPrice?window.TWOBERICH_ENGINE.formatPrice(value):String(value);
 const cards=items.map(item=>{
  const side=item.side==='BUY'?'LONG':'SHORT';
  const confirmations=item.institutionalConfirmations.map(x=>x.module.replaceAll('_',' ')).join(' · ');
  return '<article class="auto-setup-card">'+
   '<div class="auto-setup-top"><b class="'+(side==='LONG'?'auto-long':'auto-short')+'">'+side+'</b><strong>'+escapeHTML(item.symbol)+'</strong><span>'+escapeHTML(item.timeframe)+'</span><span class="auto-setup-score">'+item.score+'/100</span></div>'+
   '<div class="auto-setup-levels"><span>ENTRY <b>'+fmtPrice(item.entry)+'</b></span><span>SL <b>'+fmtPrice(item.sl)+'</b></span><span>TP1 <b>'+fmtPrice(item.tp1)+'</b></span><span>TP2 <b>'+fmtPrice(item.tp2)+'</b></span><span>R/R <b>1:'+Number(item.rewardRisk).toFixed(2)+'</b></span></div>'+
   '<div class="auto-setup-reasons">'+escapeHTML(confirmations)+' · Fixed entry at confirmation candle close</div>'+
   '<div class="auto-setup-bottom"><span>Expires '+new Date(item.expiresAt*1000).toLocaleString()+'</span><button type="button" class="chart-btn active" data-view-scan-setup data-symbol="'+escapeHTML(item.symbol)+'" data-timeframe="'+escapeHTML(item.timeframe)+'">View on chart</button></div>'+
  '</article>';
 }).join('');
 root.innerHTML='<div class="auto-setup-list">'+cards+'</div>';
 const count=$('autoScanSetupCount');if(count)count.textContent=items.length+' ready';
}
function finishAutoScanCycle(){
 if(!autoScanRunning)return;
 autoScanCurrent=null;
 setAutoScanStatus('Scan cycle completed. Active fixed-entry setups are ranked below; the next cycle will refresh them.',true);
 autoScanTimer=setTimeout(()=>{
  if(!autoScanRunning)return;
  buildAutoScanQueue();
  requestNextAutoScanItem();
 },45000);
}
function buildAutoScanQueue(){
 const tfs=scanTimeframes();
 const markets=catalogue.filter(item=>Number(item.is_trading_suspended)!==1);
 autoScanQueue=[];
 for(const item of markets){
  for(const tf of tfs){
   autoScanQueue.push({
    symbol:symbolCode(item),name:symbolName(item),timeframe:tf,
    period:TIMEFRAMES[tf],manual:!!item._twoberichManualEntry
   });
  }
 }
 autoScanStats={total:autoScanQueue.length,completed:0,failed:0,cycle:autoScanStats.cycle+1};
}
function requestNextAutoScanItem(){
 if(!autoScanRunning)return;
 if(autoScanCurrent)return;
 if(!autoScanQueue.length){finishAutoScanCycle();return;}
 if(!ws||ws.readyState!==WebSocket.OPEN){
  setAutoScanStatus('Market feed disconnected. Reconnecting before the next scan request…');
  autoScanTimer=setTimeout(()=>{if(autoScanRunning)connect()},4000);
  return;
 }
 const item=autoScanQueue.shift();
 const reqId=++autoScanRequestId;
 autoScanCurrent=Object.assign({reqId},item);
 autoScanRequestIds.add(reqId);
 setAutoScanStatus('Scanning '+item.name+' · '+item.timeframe+' · cycle '+autoScanStats.cycle);
 if(item.manual){
  autoScanTimeout=setTimeout(()=>{
   if(!autoScanCurrent||autoScanCurrent.reqId!==reqId)return;
   autoScanRequestIds.delete(reqId);autoScanCurrent=null;
   autoScanStats.failed++;autoScanStats.completed++;
   setAutoScanStatus(item.name+' · '+item.timeframe+' MT5 bridge timed out; continuing scan.');
   if(autoScanRunning)autoScanTimer=setTimeout(requestNextAutoScanItem,180);
  },20000);
  if(!window.TWBMT5Bridge){
   clearTimeout(autoScanTimeout);autoScanTimeout=null;
   autoScanRequestIds.delete(reqId);autoScanCurrent=null;
   autoScanStats.failed++;autoScanStats.completed++;
   setAutoScanStatus('MT5 bridge client is not available for '+item.name+'.');
   if(autoScanRunning)autoScanTimer=setTimeout(requestNextAutoScanItem,180);
   return;
  }
  window.TWBMT5Bridge.getMarket(item.symbol,item.timeframe).then(feed=>{
   if(!autoScanCurrent||autoScanCurrent.reqId!==reqId)return;
   if(autoScanTimeout){clearTimeout(autoScanTimeout);autoScanTimeout=null;}
   autoScanRequestIds.delete(reqId);autoScanCurrent=null;
   const raw=(feed.bars||[]).map(bar=>({
    time:Number(bar.time),open:Number(bar.open),high:Number(bar.high),low:Number(bar.low),close:Number(bar.close)
   })).filter(bar=>Number.isFinite(bar.time)&&[bar.open,bar.high,bar.low,bar.close].every(Number.isFinite));
   raw.sort((a,b)=>a.time-b.time);
   const closed=raw.length>1?raw.slice(0,-1):[];
   if(feed.stale||closed.length<100){
    autoScanStats.failed++;autoScanStats.completed++;
    setAutoScanStatus(item.name+' · '+item.timeframe+' MT5 feed is stale or has insufficient closed candles.');
   }else{
    try{
     if(!window.TWBConfirmationEngine||typeof window.TWBConfirmationEngine.evaluate!=='function')throw new Error('Confirmation engine did not load');
     const result=window.TWBConfirmationEngine.evaluate(closed,{symbol:item.symbol,timeframe:item.timeframe,period:item.period});
     addOrMaintainSetup(result,closed,item.period);
     autoScanLastBars.set(item.symbol+'|'+item.timeframe,closed[closed.length-1].time);
    }catch(error){
     autoScanStats.failed++;
     setAutoScanStatus('MT5 analysis error for '+item.name+' · '+item.timeframe+': '+String(error));
    }
    autoScanStats.completed++;
   }
   if(autoScanRunning){
    setAutoScanStatus('Scanning markets · '+autoScanStats.completed+' of '+autoScanStats.total+' checked',true);
    autoScanTimer=setTimeout(requestNextAutoScanItem,180);
   }
  }).catch(error=>{
   if(!autoScanCurrent||autoScanCurrent.reqId!==reqId)return;
   if(autoScanTimeout){clearTimeout(autoScanTimeout);autoScanTimeout=null;}
   autoScanRequestIds.delete(reqId);autoScanCurrent=null;
   autoScanStats.failed++;autoScanStats.completed++;
   setAutoScanStatus(item.name+' · '+item.timeframe+' MT5 data unavailable: '+String(error.message||error));
   if(autoScanRunning)autoScanTimer=setTimeout(requestNextAutoScanItem,180);
  });
  return;
 }
 try{
  ws.send(JSON.stringify({
   ticks_history:item.symbol,count:250,end:'latest',style:'candles',
   granularity:item.period,req_id:reqId
  }));
 }catch(error){
  autoScanRequestIds.delete(reqId);rememberDiscardedScanRequest(reqId);autoScanCurrent=null;
  autoScanStats.failed++;autoScanStats.completed++;
  setAutoScanStatus('Request could not be sent: '+String(error));
  autoScanTimer=setTimeout(requestNextAutoScanItem,180);
  return;
 }
 autoScanTimeout=setTimeout(()=>{
  if(!autoScanCurrent||autoScanCurrent.reqId!==reqId)return;
  autoScanRequestIds.delete(reqId);autoScanCurrent=null;
  autoScanStats.failed++;autoScanStats.completed++;
  setAutoScanStatus('Timed out on '+item.name+' · '+item.timeframe+'; continuing with the remaining markets.');
  autoScanTimer=setTimeout(requestNextAutoScanItem,180);
 },20000);
}
function rememberDiscardedScanRequest(reqId){
 autoScanDiscardIds.add(Number(reqId));
 while(autoScanDiscardIds.size>5000)autoScanDiscardIds.delete(autoScanDiscardIds.values().next().value);
}
function handleAutoScanResponse(data){
 const reqId=Number(data.req_id??data.echo_req?.req_id);
 if(autoScanDiscardIds.has(reqId)){autoScanDiscardIds.delete(reqId);return true;}
 if(!autoScanRequestIds.has(reqId))return false;
 autoScanRequestIds.delete(reqId);
 const item=autoScanCurrent&&autoScanCurrent.reqId===reqId?autoScanCurrent:null;
 // Ignore late replies from a paused/stopped scan without touching a newer request.
 if(!item)return true;
 if(autoScanTimeout){clearTimeout(autoScanTimeout);autoScanTimeout=null;}
 autoScanCurrent=null;
 if(data.error){
  autoScanStats.failed++;autoScanStats.completed++;
  setAutoScanStatus(item.name+' · '+item.timeframe+' unavailable: '+String(data.error.message||'No candle history'));
  if(autoScanRunning)autoScanTimer=setTimeout(requestNextAutoScanItem,180);
  return true;
 }
 const raw=(data.candles||[]).map(c=>({
  time:Number(c.epoch??c.open_time),open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)
 })).filter(c=>Number.isFinite(c.time)&&Number.isFinite(c.open)&&Number.isFinite(c.high)&&Number.isFinite(c.low)&&Number.isFinite(c.close));
 raw.sort((a,b)=>a.time-b.time);
 const closed=raw.length>1?raw.slice(0,-1):[];
 if(closed.length<100){
  autoScanStats.failed++;autoScanStats.completed++;
  setAutoScanStatus(item.name+' · '+item.timeframe+' returned insufficient completed candle history.');
  if(autoScanRunning)autoScanTimer=setTimeout(requestNextAutoScanItem,180);
  return true;
 }
 try{
  if(!window.TWBConfirmationEngine||typeof window.TWBConfirmationEngine.evaluate!=='function')throw new Error('Confirmation engine did not load');
  const result=window.TWBConfirmationEngine.evaluate(closed,{symbol:item.symbol,timeframe:item.timeframe,period:item.period});
  addOrMaintainSetup(result,closed,item.period);
  autoScanLastBars.set(item.symbol+'|'+item.timeframe,closed[closed.length-1].time);
 }catch(error){
  autoScanStats.failed++;
  setAutoScanStatus('Analysis error for '+item.name+' · '+item.timeframe+': '+String(error));
 }
 autoScanStats.completed++;
 if(autoScanRunning){
  setAutoScanStatus('Scanning markets · '+autoScanStats.completed+' of '+autoScanStats.total+' checked',true);
  autoScanTimer=setTimeout(requestNextAutoScanItem,180);
 }
 return true;
}
function startAutoScanner(){
 autoScanWanted=true;
 if(!catalogue.length||!ws||ws.readyState!==WebSocket.OPEN){
  setAutoScanStatus('Connecting to Deriv and loading the active market catalogue…');
  connect();return;
 }
 if(autoScanRunning)return;
 autoScanRunning=true;
 buildAutoScanQueue();
 setAutoScanStatus('Starting full scan of '+catalogue.length+' available instruments across '+scanTimeframes().join(', '),true);
 requestNextAutoScanItem();
}
function stopAutoScanner(){
 autoScanWanted=false;autoScanRunning=false;
 if(autoScanTimer){clearTimeout(autoScanTimer);autoScanTimer=null;}
 if(autoScanTimeout){clearTimeout(autoScanTimeout);autoScanTimeout=null;}
 // Mark any outstanding request as discard-only so its late response cannot replace chart candles.
 if(autoScanCurrent){autoScanRequestIds.delete(autoScanCurrent.reqId);rememberDiscardedScanRequest(autoScanCurrent.reqId);}
 autoScanCurrent=null;autoScanQueue=[];
 setAutoScanStatus('Scanner paused. Your existing fixed-entry setups remain visible until invalidated or expired.');
}
function viewAutoScanSetup(symbol,timeframe){
 const symbolSelect=$('symbol'),timeframeSelect=$('timeframe');
 if(!symbolSelect||![...symbolSelect.options].some(option=>option.value===symbol))return;
 symbolSelect.value=symbol;
 if(timeframeSelect&&TIMEFRAMES[timeframe])timeframeSelect.value=timeframe;
 syncChartAssetPicker();
 scanRequested=true;
 startSelectedMarket();
}

function evaluateClosed(){
 if(!window.TWOBERICH_ENGINE||!historyLoaded||bars.length<66)return;
 const closed=bars.slice(0,-1);if(!closed.length)return;
 const time=closed[closed.length-1].time;if(time===lastBarSeen)return;
 lastBarSeen=time;
 const context={symbol:selectedName,timeframe:$('timeframe').value,period};
 const result={...window.TWOBERICH_ENGINE.evaluate(closed,context),confirmed:true};
 window.TWOBERICH_ENGINE.render(result,context);
 if(window.TWBConfirmationEngine){
  const full=window.TWBConfirmationEngine.evaluate(closed,context);
  addOrMaintainSetup(full,closed,period);
 }else{
  const frozen=autoScanSetups.get(selectedCode+'|'+context.timeframe);
  if(frozen&&window.TWBChart)window.TWBChart.setSignal(chartSignalFromSetup(frozen));
 }
 const meta=$('feedMeta');
 if(meta)meta.textContent=selectedName+' ('+selectedCode+') · '+context.timeframe+' · Last completed candle: '+new Date(time*1000).toLocaleString();
}
function subscribeScreenerSymbols(send){
 if(!Array.isArray(catalogue)||!catalogue.length)return;
 const symbols=catalogue.filter(item=>!item._twoberichManualEntry).map(symbolCode).filter(Boolean).slice(0,80);
 if(!symbols.length)return;
 let subscribed=0,failed=0;
 symbols.forEach((code,index)=>{
  const requestId=6000+index;
  try{
   screenerRequestSymbols.set(requestId,code);
   send({ticks:code,subscribe:1,req_id:requestId});
   screenerStreamSymbols.add(code);subscribed++;
  }catch(error){failed++;screenerRequestSymbols.delete(requestId);}
 });
 window.dispatchEvent(new CustomEvent('twoberich:streamstatus',{detail:{status:failed?'partial':'subscribing',symbols:subscribed,failed,message:subscribed+' instrument tick subscriptions requested'+(failed?' · '+failed+' could not be requested':'')}}));
}
function publishQuote(code,quote,epoch,tick={}){
 if(!code||!Number.isFinite(quote)||!Number.isFinite(epoch))return;
 const previous=marketQuotes.get(code);
 const item={
  symbol:code,price:quote,epoch,updatedAt:Date.now(),
  previousPrice:previous?.price??null,
  change:previous?quote-previous.price:null,
  changePercent:previous&&previous.price!==0?(quote-previous.price)/previous.price*100:null,
  source:'Deriv public ticks',
  bid:Number.isFinite(Number(tick.bid))?Number(tick.bid):null,
  ask:Number.isFinite(Number(tick.ask))?Number(tick.ask):null
 };
 marketQuotes.set(code,item);
 window.dispatchEvent(new CustomEvent('twoberich:marketquote',{detail:{...item}}));
}
function updatePrice(quote){
 const el=$('livePrice');if(el)el.textContent=Number(quote).toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
}
function onTick(tick,requestId=0){
 const quote=Number(tick.quote),epoch=Number(tick.epoch);
 if(!Number.isFinite(quote)||!Number.isFinite(epoch))return;
 const reportedSymbol=String(tick.symbol||'').trim();
 const mappedSymbol=screenerRequestSymbols.get(requestId)||'';
 if(!reportedSymbol&&requestId!==3&&!mappedSymbol)return;
 const code=(reportedSymbol||mappedSymbol||selectedCode).toUpperCase();
 publishQuote(code,quote,epoch,tick);
 if(code!==selectedCode||window.TWBExternalChart?.active===true)return;
 updatePrice(quote);
 const bucket=Math.floor(epoch/period)*period,last=bars[bars.length-1];
 if(!last){
  bars.push({time:bucket,open:quote,high:quote,low:quote,close:quote});
  if(window.TWBChart)window.TWBChart.updateBar(bars[bars.length-1]);
  return;
 }
 if(bucket===last.time){
  last.high=Math.max(last.high,quote);last.low=Math.min(last.low,quote);last.close=quote;
  if(window.TWBChart)window.TWBChart.updateBar(last);
 }else if(bucket>last.time){
  bars.push({time:bucket,open:quote,high:quote,low:quote,close:quote});
  if(bars.length>2200)bars.shift();
  if(window.TWBChart)window.TWBChart.updateBar(bars[bars.length-1]);
  evaluateClosed();
 }
}
document.addEventListener('DOMContentLoaded',()=>{
 const btButton=$('runBacktest');
 if(btButton)btButton.addEventListener('click',runBacktest);
 const autoButton=$('autoScanToggle');if(autoButton)autoButton.addEventListener('click',startAutoScanner);
 const autoStop=$('autoScanStop');if(autoStop)autoStop.addEventListener('click',stopAutoScanner);
 $('autoScanResults')?.addEventListener('click',event=>{
  const button=event.target.closest('[data-view-scan-setup]');if(!button)return;
  viewAutoScanSetup(button.dataset.symbol,button.dataset.timeframe);
 });
 renderAutoScanSetups();setAutoScanStatus('Automatic scanner is stopped. Press Start full scan to inspect all available markets.');

 const button=$('scanBtn');
 if(button)button.addEventListener('click',event=>{
  event.preventDefault();scanRequested=true;
  if(catalogue.length&&ws&&ws.readyState===WebSocket.OPEN)startSelectedMarket();
  else connect();
 });
 $('assetSearch')?.addEventListener('input',renderAssetOptions);
 $('chartAssetSearch')?.addEventListener('input',()=>{
  const source=$('assetSearch');if(source)source.value=$('chartAssetSearch').value;
  renderAssetOptions();
 });
 $('chartSymbol')?.addEventListener('change',()=>{
  if(window.TWBExternalChart)window.TWBExternalChart.active=false;
  const source=$('symbol');if(source)source.value=$('chartSymbol').value;
 });
 $('chartScanBtn')?.addEventListener('click',()=>{
  const source=$('symbol');if(source)source.value=$('chartSymbol')?.value||'';
  $('scanBtn')?.click();
 });
 $('symbol')?.addEventListener('change',()=>{
  syncChartAssetPicker();
  if(scanRequested){if(ws&&ws.readyState===WebSocket.OPEN)startSelectedMarket();else connect()}
 });
 $('timeframe')?.addEventListener('change',()=>{
  if(window.TWBExternalChart?.active===true){window.dispatchEvent(new CustomEvent('twoberich:external-timeframe',{detail:{timeframe:$('timeframe').value}}));return;}
  if(scanRequested){if(ws&&ws.readyState===WebSocket.OPEN)startSelectedMarket();else connect()}
 });
 $('strategy')?.addEventListener('change',()=>{
  if(historyLoaded&&bars.length>65){lastBarSeen=null;evaluateClosed()}
 });
 if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.drawHistory();
 // Populate the asset catalogue on page load. The user still chooses when to start analysis.
 connect();
});
window.TWBMarketFeed={
 getCatalogue:()=>catalogue.map(item=>({...item})),
 getQuotes:()=>[...marketQuotes.values()].map(item=>({...item})),
 getQuote:symbol=>{const item=marketQuotes.get(String(symbol||'').toUpperCase());return item?{...item}:null;},
 getBars:()=>bars.map(item=>({...item})),
 getCurrentSymbol:()=>selectedCode,
 getCurrentName:()=>selectedName,
 getTimeframe:()=> $('timeframe')?.value||'M5',
 isConnected:()=>!!(ws&&ws.readyState===WebSocket.OPEN),
 getStreamedSymbols:()=>[...screenerStreamSymbols]
};
window.addEventListener('beforeunload',()=>{stopSocket();stopMT5Bridge();});
})();