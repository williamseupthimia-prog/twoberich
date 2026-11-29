/* Public Deriv market-data connection. Read-only: no orders or account access. */
(() => {
'use strict';
const $=id=>document.getElementById(id),timeframes={M1:60,M5:300,M15:900,H1:3600,H4:14400};
const aliases={'Volatility 75 (1s) Index':'1HZ75V','Volatility 100 (1s) Index':'1HZ100V','Volatility 50 (1s) Index':'1HZ50V','Volatility 25 (1s) Index':'1HZ25V','Volatility 10 (1s) Index':'1HZ10V','Volatility 75 Index':'R_75','Volatility 100 Index':'R_100','Volatility 50 Index':'R_50','Volatility 25 Index':'R_25','Volatility 10 Index':'R_10','Step Index':'stpRNG','Gold (XAUUSD)':'frxXAUUSD','EURUSD':'frxEURUSD','BTCUSD':'cryBTCUSD'};
let ws=null,heartbeat=null,generation=0,bars=[],period=60,selectedName='',lastBarSeen=null;
function status(s,good=false){const e=document.querySelector('.status');if(e)e.innerHTML='<i style="background:'+(good?'#49d6a3':'#f4c96b')+'"></i>'+s}
function message(title,body){const e=$('scanResult');if(e)e.innerHTML='<strong>'+title+'</strong>'+body}
function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function findSymbol(list,label){return list.find(x=>norm(x.display_name)===norm(label)||norm(x.market_display_name)===norm(label))||list.find(x=>x.symbol===aliases[label])}
function showPrice(q){const e=$('livePrice');if(e)e.textContent=Number(q).toFixed(8).replace(/0+$/,'').replace(/\.$/,'')}
function connect(){
 const run=++generation;
 selectedName=$('symbol')?.value||'Volatility 75 (1s) Index';period=timeframes[$('timeframe')?.value||'M1']||60;bars=[];lastBarSeen=null;
 if(heartbeat){clearInterval(heartbeat);heartbeat=null}
 if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close()}catch(_){}}
 status('Connecting to Deriv public data…');message('Connecting to Deriv','Opening Deriv’s public, read-only market-data stream. No account login or trading permission is used.');
 const socket=new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');ws=socket;
 let code='';
 const send=o=>{if(socket.readyState!==WebSocket.OPEN)throw new Error('Socket is not ready');socket.send(JSON.stringify(o))};
 socket.onopen=()=>{if(run!==generation)return;status('Connected · discovering markets');send({active_symbols:'brief',req_id:1});heartbeat=setInterval(()=>{if(run===generation&&socket.readyState===WebSocket.OPEN)send({ping:1})},30000)};
 socket.onmessage=event=>{
  if(run!==generation)return;
  let d;try{d=JSON.parse(event.data)}catch(_){return}
  if(d.error){status('Deriv feed error');message('Market data error',String(d.error.message||'The Deriv API returned an error.'));return}
  if(d.active_symbols){
   const found=findSymbol(d.active_symbols,selectedName);
   if(!found){status('Selected market unavailable');message('Market unavailable',selectedName+' is not listed as active by Deriv’s public feed. Try another symbol.');return}
   code=found.symbol;selectedName=found.display_name||selectedName;
   status('Loading '+selectedName+' history…');
   const historyCount=Math.max(250,Math.min(2000,Math.ceil(86400/period)+300));send({ticks_history:code,count:historyCount,end:'latest',style:'candles',granularity:period,req_id:2});return;
  }
  if(d.candles){
   bars=d.candles.map(x=>({time:Number(x.epoch),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)})).filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.close));
   if(!bars.length){message('No candles returned','Deriv did not return usable history for this symbol and timeframe.');return}
   send({ticks:code,subscribe:1,req_id:3});
   status('Live market data connected',true);
   message('Historical candles received','Loaded '+bars.length+' candles for '+selectedName+' ('+$('timeframe').value+'). The engine will score only completed candles.');
   evaluateClosed();return;
  }
  if(d.tick)onTick(d.tick);
 };
 socket.onerror=()=>{if(run!==generation)return;status('Connection error');message('Could not reach Deriv','The browser could not establish the market-data connection. Check internet access and press Start analysis to retry.')};
 socket.onclose=()=>{if(run!==generation)return;if(heartbeat){clearInterval(heartbeat);heartbeat=null}status('Feed disconnected')};
}
function evaluateClosed(){
 if(!window.TWOBERICH_ENGINE||bars.length<66)return;
 const closed=bars.slice(0,-1);if(!closed.length)return;
 const t=closed[closed.length-1].time;if(t===lastBarSeen)return;lastBarSeen=t;
 const r=window.TWOBERICH_ENGINE.evaluate(closed,{symbol:selectedName,timeframe:$('timeframe').value,profile:$('strategy').value});
 window.TWOBERICH_ENGINE.render(r,{symbol:selectedName,timeframe:$('timeframe').value});
 const meta=$('feedMeta');if(meta)meta.textContent=selectedName+' · '+$('timeframe').value+' · Last completed candle: '+new Date(t*1000).toLocaleString();
}
function onTick(t){
 const quote=Number(t.quote),epoch=Number(t.epoch);if(!Number.isFinite(quote)||!Number.isFinite(epoch))return;
 showPrice(quote);
 const bucket=Math.floor(epoch/period)*period,last=bars[bars.length-1];
 if(!last){bars.push({time:bucket,open:quote,high:quote,low:quote,close:quote});return}
 if(bucket===last.time){last.high=Math.max(last.high,quote);last.low=Math.min(last.low,quote);last.close=quote}
 else if(bucket>last.time){bars.push({time:bucket,open:quote,high:quote,low:quote,close:quote});if(bars.length>260)bars.shift();evaluateClosed()}
}
document.addEventListener('DOMContentLoaded',()=>{
 const button=$('scanBtn');if(button)button.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();connect()},true);
 ['symbol','timeframe'].forEach(id=>$(id)?.addEventListener('change',()=>{if(ws&&ws.readyState!==WebSocket.CLOSED)connect()}));
 $('strategy')?.addEventListener('change',()=>{if(bars.length>65){lastBarSeen=null;evaluateClosed()}});
 if(window.TWOBERICH_ENGINE)window.TWOBERICH_ENGINE.drawHistory();
});
window.addEventListener('beforeunload',()=>{if(heartbeat)clearInterval(heartbeat);if(ws)ws.close()});
})();