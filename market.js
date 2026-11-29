/* Public Deriv market-data connection. It is read-only and never places orders. */
(() => {
'use strict';
const $=id=>document.getElementById(id),tfSeconds={M1:60,M5:300,M15:900,H1:3600,H4:14400};
const hints={
'Volatility 75 (1s) Index':'1HZ75V','Volatility 100 (1s) Index':'1HZ100V','Volatility 50 (1s) Index':'1HZ50V',
'Volatility 25 (1s) Index':'1HZ25V','Volatility 10 (1s) Index':'1HZ10V',
'Volatility 75 Index':'R_75','Volatility 100 Index':'R_100','Volatility 50 Index':'R_50',
'Volatility 25 Index':'R_25','Volatility 10 Index':'R_10','Step Index':'stpRNG',
'Gold (XAUUSD)':'frxXAUUSD','EURUSD':'frxEURUSD','BTCUSD':'cryBTCUSD'
};
let ws=null,selectedSymbol='',bars=[],interval=60,subscribed=false,lastEvaluated=null,heartbeat=null,connecting=false;
const statusMessage=(s,ok=false)=>{const e=document.querySelector('.status');if(e)e.innerHTML='<i style="background:'+(ok?'#49d6a3':'#f4c96b')+'"></i>'+s};
const boxMessage=(title,body)=>{const e=$('scanResult');if(e)e.innerHTML='<strong>'+title+'</strong>'+body};
function send(o){if(!ws||ws.readyState!==WebSocket.OPEN)throw new Error('Deriv connection is not open');ws.send(JSON.stringify(o))}
function normal(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function resolveSymbol(items,label){
 const exact=items.find(x=>normal(x.display_name)===normal(label)||normal(x.market_display_name)===normal(label));
 if(exact)return exact;
 const hint=hints[label];return hint?items.find(x=>x.symbol===hint):null;
}
function connect(){
 if(connecting)return;connecting=true;
 if(ws){try{ws.close()}catch(_){}}
 if(heartbeat)clearInterval(heartbeat);
 selectedSymbol=$('symbol')?.value||'Volatility 75 (1s) Index';interval=tfSeconds[$('timeframe')?.value||'M1']||60;
 bars=[];subscribed=false;lastEvaluated=null;
 statusMessage('Connecting to Deriv public data…');boxMessage('Connecting to Deriv','Opening a read-only market-data connection. No trading account login or trading permissions are used.');
 // Current Deriv public market-data WebSocket endpoint; no app id or account token required.
 ws=new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
 ws.onopen=()=>{connecting=false;statusMessage('Connected · discovering markets');send({active_symbols:'brief',req_id:1});heartbeat=setInterval(()=>{if(ws&&ws.readyState===WebSocket.OPEN)send({ping:1})},30000)};
 ws.onmessage=ev=>{
  let d;try{d=JSON.parse(ev.data)}catch(_){return}
  if(d.error){connecting=false;statusMessage('Deriv feed error');boxMessage('Market data error',String(d.error.message||'Deriv returned an unspecified error.'));return}
  if(d.active_symbols){
   const sym=resolveSymbol(d.active_symbols,selectedSymbol);
   if(!sym){statusMessage('Selected market unavailable');boxMessage('Market not available','Deriv did not list '+selectedSymbol+' as an active public market. Try another symbol from the selector.');return}
   selectedSymbol=sym.display_name||selectedSymbol;
   statusMessage('Loading '+selectedSymbol+' history…');
   send({ticks_history:sym.symbol,count:250,end:'latest',style:'candles',granularity:interval,req_id:2});
   return;
  }
  if(d.candles){
   bars=d.candles.map(x=>({time:Number(x.epoch),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)})).filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.close));
   if(!bars.length){boxMessage('No candle history returned','Deriv did not return usable candles for this symbol and timeframe.');return}
   const chosen=resolveSymbolCache||null;
   // subscribe to spot ticks after history arrives; ticks are aggregated to the selected timeframe.
   if(!subscribed){subscribed=true;send({ticks:currentSymbolCode,subscribe:1,req_id:3})}
   statusMessage('History loaded · waiting for live ticks',true);
   boxMessage('Historical candles received','Loaded '+bars.length+' candles for '+selectedSymbol+' ('+$('timeframe').value+'). Waiting for the live price stream before qualifying setups.');
   evaluateOnClosedBar();
   return;
  }
  if(d.tick){onTick(d.tick);return}
  if(d.msg_type==='ping')return;
 };
 ws.onerror=()=>{connecting=false;statusMessage('Connection error');boxMessage('Could not reach Deriv','The browser could not establish the public market-data connection. Check your internet connection and retry.');};
 ws.onclose=()=>{connecting=false;subscribed=false;if(heartbeat)clearInterval(heartbeat);statusMessage('Feed disconnected')};
 // retain the active symbol code from the active_symbols response
 var resolveSymbolCache=null,currentSymbolCode='';
 const oldMessage=ws.onmessage;
 // overwrite resolver safely: active_symbols handler sets the selected code below via property
 ws.addEventListener('message',ev=>{try{const x=JSON.parse(ev.data);if(x.active_symbols){const found=resolveSymbol(x.active_symbols,selectedSymbol);if(found)currentSymbolCode=found.symbol}}catch(_){}});
}
function onTick(t){
 const q=Number(t.quote),epoch=Number(t.epoch);if(!Number.isFinite(q)||!Number.isFinite(epoch))return;
 const bucket=Math.floor(epoch/interval)*interval, last=bars[bars.length-1];
 if(!last){bars.push({time:bucket,open:q,high:q,low:q,close:q});return}
 if(bucket===last.time){last.high=Math.max(last.high,q);last.low=Math.min(last.low,q);last.close=q}
 else if(bucket>last.time){bars.push({time:bucket,open:q,high:q,low:q,close:q});if(bars.length>260)bars.shift();evaluateOnClosedBar()}
 const e=$('livePrice');if(e)e.textContent=q.toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
}
function evaluateOnClosedBar(){
 if(!window.TWOBERICH_ENGINE||bars.length<66)return;
 const activeBar=bars[bars.length-1],closed=bars.slice(0,-1);if(!closed.length)return;
 const end=closed[closed.length-1].time;if(end===lastEvaluated)return;lastEvaluated=end;
 const result=window.TWOBERICH_ENGINE.evaluate(closed,{symbol:selectedSymbol,timeframe:$('timeframe').value});
 window.TWOBERICH_ENGINE.render(result,{symbol:selectedSymbol,timeframe:$('timeframe').value});
 const el=$('feedMeta');if(el)el.textContent=selectedSymbol+' · '+$('timeframe').value+' · Last closed candle '+new Date(end*1000).toLocaleString();
}
document.addEventListener('DOMContentLoaded',()=>{
 const btn=$('scanBtn');if(btn)btn.addEventListener('click',ev=>{ev.preventDefault();ev.stopImmediatePropagation();connect()},true);
 ['symbol','timeframe'].forEach(id=>$(id)?.addEventListener('change',()=>{if(ws&&ws.readyState===WebSocket.OPEN)connect()}));
 if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.drawHistory();
});
window.addEventListener('beforeunload',()=>{if(heartbeat)clearInterval(heartbeat);if(ws)ws.close()});
})();