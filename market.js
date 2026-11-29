/* TWOBERICH Deriv market catalogue + public live data feed.
   Loads every active underlying returned by Deriv's current public API.
   No authentication, account access, or trade execution. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
const TIMEFRAMES={M1:60,M5:300,M15:900,H1:3600,H4:14400};
let ws=null,heartbeat=null,generation=0,bars=[],period=60,selectedName='',selectedCode='';
let catalogue=[],scanRequested=false,backtestRequested=false,backtestBusy=false,historyLoaded=false,lastBarSeen=null,activeSubscription=null;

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
 if(el)el.textContent=filtered===catalogue.length
  ? catalogue.length+' Deriv instruments found'
  : filtered+' of '+catalogue.length+' markets match your search';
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
  const group=getMarket(item)+' / '+getSubmarket(item);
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
   option.textContent=name+(isSuspended?' — Suspended':isClosed?' — Market closed':'');
   option.title=code+' · '+groupName;
   group.appendChild(option);
  }
  if(group.children.length)select.appendChild(group);
 }
 if([...select.options].some(o=>o.value===previous))select.value=previous;
 else {
  const preferred=catalogue.find(x=>symbolCode(x)==='1HZ75V'&&!query);
  const firstSynthetic=filtered.find(x=>/synthetic/i.test(String(x.market||''))||/volatility|step index|jump index|crash|boom/i.test(symbolName(x)));
  const fallback=filtered.find(x=>symbolCode(x)==='1HZ75V')||firstSynthetic||filtered[0];
  select.value=symbolCode(preferred||fallback);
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
 return out;
}
function stopSocket(){
 if(heartbeat){clearInterval(heartbeat);heartbeat=null}
 if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close()}catch(_){}}
 ws=null;activeSubscription=null;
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
   const errorText=String(data.error.message||'Unable to retrieve market data.');
   setStatus('Deriv data error');
   if(backtestBusy){
    backtestBusy=false;backtestRequested=false;
    const button=$('runBacktest');if(button){button.disabled=false;button.textContent='Backtest selected asset'}
    const statusText=$('backtestStatus');if(statusText)statusText.textContent='Backtest could not retrieve this history: '+errorText;
    if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.renderBacktest({error:errorText});
   }
   setMessage('Deriv returned an error',errorText);
   return;
  }
  if(Array.isArray(data.active_symbols)){
   catalogue=normaliseSymbols(data.active_symbols);
   renderAssetOptions();
   const available=catalogue.length;
   if(!available){
    setStatus('No active markets returned');
    setMessage('No active markets found','Deriv did not return any active symbols for the public catalogue.');
    return;
   }
   setStatus(available+' Deriv markets loaded',true);
   if(backtestRequested)startBacktestSelected(run);
   else if(scanRequested)startSelectedMarket(run);
   else setMessage('All Deriv markets loaded',available+' active instruments are available. Search or browse the grouped market list, select an instrument, then press Start analysis.');
   return;
  }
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
    setMessage('No candles returned','This market may be closed, suspended, or may not provide candle history. Choose another instrument.');
    return;
   }
   historyLoaded=true;
   setStatus('Live data · '+selectedName,true);
   setMessage('Market data connected','Loaded '+bars.length+' candles for '+selectedName+' ('+$('timeframe').value+'). The 25 strategy modules will evaluate completed candles only.');
   if(window.TWBChart){window.TWBChart.setBars(bars,{symbol:selectedName,timeframe:$('timeframe').value});window.TWBChart.setStatus('Live price stream connected',true)}
   send({ticks:selectedCode,subscribe:1,req_id:3});
   evaluateClosed();
   return;
  }
  if(data.subscription&&data.subscription.id)activeSubscription=data.subscription.id;
  if(data.tick)onTick(data.tick);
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
function startSelectedMarket(run=generation){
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
 if(activeSubscription){try{ws.send(JSON.stringify({forget:activeSubscription}))}catch(_){}activeSubscription=null}
 const count=Math.max(100,Math.min(2000,Number($('backtestBars')?.value||2000)));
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
function evaluateClosed(){
 if(!window.TWOBERICH_ENGINE||!historyLoaded||bars.length<66)return;
 const closed=bars.slice(0,-1);if(!closed.length)return;
 const time=closed[closed.length-1].time;if(time===lastBarSeen)return;
 lastBarSeen=time;
 const result={...window.TWOBERICH_ENGINE.evaluate(closed,{
  symbol:selectedName,timeframe:$('timeframe').value,profile:$('strategy').value
 }),confirmed:true};
 window.TWOBERICH_ENGINE.render(result,{symbol:selectedName,timeframe:$('timeframe').value});
 // Keep the last confirmed setup visible. A later NO TRADE result must not erase or move it.
 if(window.TWBChart&&result.state==='QUALIFIED')window.TWBChart.setSignal(result);
 const meta=$('feedMeta');
 if(meta)meta.textContent=selectedName+' ('+selectedCode+') · '+$('timeframe').value+' · Last completed candle: '+new Date(time*1000).toLocaleString();
}
function updatePrice(quote){
 const el=$('livePrice');if(el)el.textContent=Number(quote).toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
}
function onTick(tick){
 const quote=Number(tick.quote),epoch=Number(tick.epoch);
 if(!Number.isFinite(quote)||!Number.isFinite(epoch))return;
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
  if(scanRequested){if(ws&&ws.readyState===WebSocket.OPEN)startSelectedMarket();else connect()}
 });
 $('strategy')?.addEventListener('change',()=>{
  if(historyLoaded&&bars.length>65){lastBarSeen=null;evaluateClosed()}
 });
 if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.drawHistory();
 // Populate the asset catalogue on page load. The user still chooses when to start analysis.
 connect();
});
window.addEventListener('beforeunload',stopSocket);
})();