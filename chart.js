/* TWOBERICH live chart. Powered by TradingView Lightweight Charts 5.3.0.
   Market prices come from Deriv's public market-data WebSocket. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
let chart=null,candleSeries=null,barSeries=null,lineSeries=null,ma20Series=null,ma50Series=null;
let activeType='Candles',bars=[],symbolLabel='',timeframe='M1',priceLines=[],currentSignal=null;
let ready=false,resizeObserver=null,tradeLowSeries=null,tradeHighSeries=null;
const priceFormat={type:'price',precision:8,minMove:0.00000001};
function setStatus(text,good=false){
 const el=$('chartStatus');if(el){el.textContent=text;el.dataset.good=good?'1':'0';}
 const overlay=$('chartOverlay');if(overlay){overlay.textContent=text;overlay.hidden=bars.length>0;}
}
function setMeta(meta={}){
 const changed=(meta.symbol&&symbolLabel&&meta.symbol!==symbolLabel)||(meta.timeframe&&timeframe&&meta.timeframe!==timeframe);
 if(changed){currentSignal=null;clearSignalDrawings();}
 symbolLabel=meta.symbol||symbolLabel;timeframe=meta.timeframe||timeframe;
 const label=$('chartAsset');if(label)label.textContent=(symbolLabel||'Select a Deriv asset')+' · '+timeframe;
 document.querySelectorAll('[data-chart-tf]').forEach(b=>b.classList.toggle('active',b.dataset.chartTf===timeframe));
}
function fmt(v){
 if(!Number.isFinite(v))return'—';
 return Number(v).toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
}
function normalise(data){
 const sorted=(data||[]).filter(x=>Number.isFinite(Number(x.time))&&
  [x.open,x.high,x.low,x.close].every(v=>Number.isFinite(Number(v)))&&
  Number(x.high)>=Math.max(Number(x.open),Number(x.close))&&
  Number(x.low)<=Math.min(Number(x.open),Number(x.close)))
  .map(x=>({time:Math.floor(Number(x.time)),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)}))
  .sort((a,b)=>a.time-b.time);
 const out=[];
 for(const item of sorted){if(out.length&&out[out.length-1].time===item.time)out[out.length-1]=item;else out.push(item)}
 return out;
}
function movingAverage(data,period){
 const out=[];let total=0;
 for(let i=0;i<data.length;i++){
  total+=data[i].close;
  if(i>=period)total-=data[i-period].close;
  if(i>=period-1)out.push({time:data[i].time,value:total/period});
 }
 return out;
}
function latestMa(data,period){
 if(data.length<period)return null;
 return {time:data[data.length-1].time,value:data.slice(-period).reduce((s,x)=>s+x.close,0)/period};
}
function updateLegend(bar){
 if(!bar)return;
 const el=$('chartLegend');
 if(el)el.textContent='O '+fmt(bar.open)+'   H '+fmt(bar.high)+'   L '+fmt(bar.low)+'   C '+fmt(bar.close);
 const close=$('chartLastPrice');if(close)close.textContent=fmt(bar.close);
}
function createChart(){
 const container=$('tvChart');if(!container)return false;
 if(!window.LightweightCharts||typeof window.LightweightCharts.createChart!=='function'){
  setStatus('Chart library could not be loaded');container.innerHTML='<div class="chart-fallback">The chart library did not load. Refresh the page or check your connection.</div>';return false;
 }
 if(chart){try{chart.remove()}catch(_){}chart=null}
 const LW=window.LightweightCharts;
 chart=LW.createChart(container,{
  width:Math.max(320,container.clientWidth),height:Math.max(360,container.clientHeight||460),
  layout:{background:{type:LW.ColorType.Solid,color:'#071522'},textColor:'#91a5ba',fontFamily:'Inter,system-ui,sans-serif',fontSize:12},
  grid:{vertLines:{color:'#162a3c',style:LW.LineStyle.Solid},horzLines:{color:'#162a3c',style:LW.LineStyle.Solid}},
  crosshair:{mode:LW.CrosshairMode.Normal,vertLine:{color:'#7694ad',width:1,style:LW.LineStyle.Dashed,labelBackgroundColor:'#263f55'},horzLine:{color:'#7694ad',width:1,style:LW.LineStyle.Dashed,labelBackgroundColor:'#263f55'}},
  rightPriceScale:{borderColor:'#263b50',autoScale:true,scaleMargins:{top:.08,bottom:.08}},
  timeScale:{borderColor:'#263b50',timeVisible:true,secondsVisible:false,rightOffset:10,barSpacing:8,minBarSpacing:2,fixLeftEdge:false},
  localization:{locale:'en-GB'},
  handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:true},
  handleScale:{axisPressedMouseMove:{time:true,price:true},mouseWheel:true,pinch:true,axisDoubleClickReset:true},
  kineticScroll:{mouse:true,touch:true}
 });
 candleSeries=chart.addSeries(LW.CandlestickSeries,{
  upColor:'#26a69a',downColor:'#ef5350',borderUpColor:'#26a69a',borderDownColor:'#ef5350',
  wickUpColor:'#26a69a',wickDownColor:'#ef5350',priceFormat
 });
 // Transparent anchor series force the chart price scale to include the confirmed SL/TP range.
 // They are drawn across the full visible history so the position boxes remain inside the plot.
 tradeLowSeries=chart.addSeries(LW.LineSeries,{
  color:'rgba(7,21,34,0)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,
  crosshairMarkerVisible:false,priceFormat
 });
 tradeHighSeries=chart.addSeries(LW.LineSeries,{
  color:'rgba(7,21,34,0)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,
  crosshairMarkerVisible:false,priceFormat
 });
 barSeries=chart.addSeries(LW.BarSeries,{
  upColor:'#26a69a',downColor:'#ef5350',openVisible:true,thinBars:false,priceFormat,visible:false
 });
 lineSeries=chart.addSeries(LW.LineSeries,{
  color:'#40b8e8',lineWidth:2,priceFormat,visible:false,crosshairMarkerRadius:4
 });
 ma20Series=chart.addSeries(LW.LineSeries,{
  color:'#f4c96b',lineWidth:1,priceLineVisible:false,lastValueVisible:true,title:'SMA 20',visible:false
 });
 ma50Series=chart.addSeries(LW.LineSeries,{
  color:'#ae91ff',lineWidth:1,priceLineVisible:false,lastValueVisible:true,title:'SMA 50',visible:false
 });
 chart.subscribeCrosshairMove(param=>{
  if(!param||!param.time){updateLegend(bars[bars.length-1]);return}
  const series=activeType==='Candles'?candleSeries:activeType==='Bars'?barSeries:lineSeries;
  const item=param.seriesData.get(series);
  if(item){
   if(activeType==='Line'){const v=item.value;const el=$('chartLegend');if(el)el.textContent='C '+fmt(v)}
   else updateLegend(item);
  }
 });
 chart.timeScale().subscribeVisibleLogicalRangeChange(()=>drawTradeBox());
 const roTarget=container;
 if('ResizeObserver'in window){
  if(resizeObserver)resizeObserver.disconnect();
  resizeObserver=new ResizeObserver(entries=>{
   const rect=entries[0]?.contentRect;if(!rect||!chart)return;
   chart.applyOptions({width:Math.max(320,Math.floor(rect.width)),height:Math.max(300,Math.floor(rect.height))});drawTradeBox();
  });
  resizeObserver.observe(roTarget);
 }
 ready=true;
 applyType();applyIndicators();
 if(bars.length)drawAll();
 return true;
}
function applyType(){
 if(!chart)return;
 candleSeries.applyOptions({visible:activeType==='Candles'});
 barSeries.applyOptions({visible:activeType==='Bars'});
 lineSeries.applyOptions({visible:activeType==='Line'});
 document.querySelectorAll('[data-chart-type]').forEach(btn=>btn.classList.toggle('active',btn.dataset.chartType===activeType));
 applyIndicators();
}
function applyIndicators(){
 if(!chart)return;
 const s20=$('toggleSma20')?.checked===true,s50=$('toggleSma50')?.checked===true;
 ma20Series.applyOptions({visible:s20});ma50Series.applyOptions({visible:s50});
 document.querySelectorAll('[data-indicator]').forEach(btn=>{
  const key=btn.dataset.indicator,checked=key==='sma20'?s20:s50;
  btn.classList.toggle('active',checked);
 });
}
function clearSignalDrawings(){
 for(const line of priceLines){try{line.series.removePriceLine(line.ref)}catch(_){}}
 priceLines=[];
 if(tradeLowSeries)tradeLowSeries.setData([]);
 if(tradeHighSeries)tradeHighSeries.setData([]);
 const root=$('tradeBoxLayer');if(root)root.textContent='';
}
function syncTradeBounds(){
 if(!tradeLowSeries||!tradeHighSeries)return;
 const r=currentSignal;
 if(!r||r.state!=='QUALIFIED'||r.confirmed!==true||!bars.length||
    ![r.entry,r.sl,r.tp1,r.tp2].every(Number.isFinite)){
  tradeLowSeries.setData([]);tradeHighSeries.setData([]);return;
 }
 const lo=Math.min(r.entry,r.sl,r.tp1,r.tp2);
 const hi=Math.max(r.entry,r.sl,r.tp1,r.tp2);
 const first=bars[0].time,last=bars[bars.length-1].time;
 const lowData=first===last?[{time:first,value:lo}]:[{time:first,value:lo},{time:last,value:lo}];
 const highData=first===last?[{time:first,value:hi}]:[{time:first,value:hi},{time:last,value:hi}];
 tradeLowSeries.setData(lowData);tradeHighSeries.setData(highData);
}
function drawTradeBox(){
 const root=$('tradeBoxLayer'),wrap=$('tvChart');
 if(!root)return;
 root.textContent='';
 const r=currentSignal;
 if(!chart||!candleSeries||!wrap||!bars.length||!r||r.state!=='QUALIFIED'||r.confirmed!==true)return;
 if(![r.entry,r.sl,r.tp1,r.tp2].every(Number.isFinite))return;
 if(!['BUY','SELL','LONG','SHORT'].includes(r.side))return;
 const entryY=candleSeries.priceToCoordinate(r.entry);
 const slY=candleSeries.priceToCoordinate(r.sl);
 const tp1Y=candleSeries.priceToCoordinate(r.tp1);
 const tp2Y=candleSeries.priceToCoordinate(r.tp2);
 if(![entryY,slY,tp1Y,tp2Y].every(Number.isFinite))return;
 const risk=Math.abs(r.entry-r.sl),reward=Math.abs(r.tp2-r.entry);
 if(!(risk>0&&reward>0))return;
 const rr=reward/risk,isLong=r.side==='BUY'||r.side==='LONG';
 const start=chart.timeScale().timeToCoordinate(r.barTime);
 const maxLeft=Math.max(8,wrap.clientWidth-140);
 const left=Math.max(8,Math.min(Number.isFinite(start)?Math.round(start):8,maxLeft));
 const width=Math.max(90,wrap.clientWidth-left-62),height=wrap.clientHeight;
 const addZone=(className,yA,yB,label)=>{
  const top=Math.max(0,Math.min(yA,yB)),bottom=Math.min(height,Math.max(yA,yB));
  if(bottom<0||top>height||bottom-top<2)return;
  const el=document.createElement('div');el.className='trade-zone '+className;
  el.style.left=left+'px';el.style.width=width+'px';el.style.top=top+'px';el.style.height=Math.max(2,bottom-top)+'px';
  el.textContent=label;root.appendChild(el);
 };
 // The two filled rectangles share the entry edge, like TradingView's Long/Short Position tool.
 addZone('trade-reward',entryY,tp2Y,'TAKE PROFIT ZONE · TP2 '+fmt(r.tp2));
 addZone('trade-risk',entryY,slY,'STOP LOSS ZONE · SL '+fmt(r.sl));
 const addLevel=(className,y,label)=>{
  if(y<0||y>height)return;
  const el=document.createElement('div');el.className='trade-level '+className;
  el.style.left=left+'px';el.style.width=width+'px';el.style.top=Math.round(y-9)+'px';
  el.textContent=label;root.appendChild(el);
 };
 addLevel('trade-entry-level',entryY,(isLong?'LONG':'SHORT')+' · ENTRY '+fmt(r.entry)+' · RR 1:'+rr.toFixed(2));
 addLevel('trade-tp1-level',tp1Y,'TP1 '+fmt(r.tp1));
 addLevel('trade-tp2-level',tp2Y,'TP2 '+fmt(r.tp2));
}
function drawAll(){
 if(!ready||!chart)return;
 bars=normalise(bars);
 candleSeries.setData(bars);barSeries.setData(bars);
 lineSeries.setData(bars.map(x=>({time:x.time,value:x.close})));
 ma20Series.setData(movingAverage(bars,20));ma50Series.setData(movingAverage(bars,50));
 updateLegend(bars[bars.length-1]);
 const label=$('chartAsset');if(label)label.textContent=(symbolLabel||'Select a Deriv asset')+' · '+timeframe;
 chart.timeScale().fitContent();applyType();applyIndicators();
 const overlay=$('chartOverlay');if(overlay)overlay.hidden=bars.length>0;
 if(currentSignal){syncTradeBounds();setSignal(currentSignal)}else drawTradeBox();
}
function setBars(data,meta={}){
 bars=normalise(data);setMeta(meta);
 if(!ready)createChart();
 if(ready){drawAll();setStatus(bars.length+' candles loaded · live feed starting',true)}
}
function updateBar(bar){
 if(!bar||!Number.isFinite(Number(bar.time)))return;
 const item={time:Math.floor(Number(bar.time)),open:Number(bar.open),high:Number(bar.high),low:Number(bar.low),close:Number(bar.close)};
 if(![item.open,item.high,item.low,item.close].every(Number.isFinite))return;
 const last=bars[bars.length-1];
 if(last&&item.time<last.time)return;
 if(last&&item.time===last.time)bars[bars.length-1]=item;else bars.push(item);
 let trimmed=false;if(bars.length>2200){bars.shift();trimmed=true;}
 if(!ready||!chart)return;
 if(trimmed){drawAll();return;}
 try{
  candleSeries.update(item);
  barSeries.update(item);
  lineSeries.update({time:item.time,value:item.close});
  const sma20=latestMa(bars,20),sma50=latestMa(bars,50);
  if(sma20)ma20Series.update(sma20);
  if(sma50)ma50Series.update(sma50);
  updateLegend(item);if(currentSignal)syncTradeBounds();drawTradeBox();
 }catch(error){console.warn('Chart update skipped',error)}
}
function setSignal(result){
 if(!result||result.state!=='QUALIFIED'||result.confirmed!==true){
  currentSignal=null;clearSignalDrawings();return;
 }
 currentSignal=result;
 if(!ready||!candleSeries)return;
 for(const line of priceLines){try{line.series.removePriceLine(line.ref)}catch(_){}}
 priceLines=[];
 syncTradeBounds();
 const target=activeType==='Line'?lineSeries:activeType==='Bars'?barSeries:candleSeries;
 const LW=window.LightweightCharts,lines=[
  ['ENTRY',result.entry,'#48d9d0'],
  ['SL',result.sl,'#ff7185'],
  ['TP1',result.tp1,'#49d6a3'],
  ['TP2',result.tp2,'#72d6a8']
 ];
 for(const [title,price,color] of lines){
  if(!Number.isFinite(price))continue;
  const ref=target.createPriceLine({price,color,lineWidth:1,lineStyle:LW.LineStyle.Dashed,axisLabelVisible:true,title});
  priceLines.push({series:target,ref});
 }
 drawTradeBox();
}
function setStatusFromFeed(text,good=false){setStatus(text,good)}
function setType(type){if(['Candles','Bars','Line'].includes(type)){activeType=type;applyType();if(currentSignal)setSignal(currentSignal)}}
function setTimeframe(tf){
 const select=$('timeframe');if(!select)return;
 if(![...select.options].some(o=>o.value===tf||o.textContent===tf))return;
 select.value=tf;timeframe=tf;setMeta({timeframe:tf});
 select.dispatchEvent(new Event('change',{bubbles:true}));
 document.querySelectorAll('[data-chart-tf]').forEach(b=>b.classList.toggle('active',b.dataset.chartTf===tf));
}
function fit(){if(chart){chart.timeScale().fitContent();drawTradeBox()}}
function fullscreen(){
 const target=$('chartCard');if(!target)return;
 if(document.fullscreenElement)document.exitFullscreen?.();else target.requestFullscreen?.();
}
function wireControls(){
 document.querySelectorAll('[data-chart-type]').forEach(btn=>btn.addEventListener('click',()=>setType(btn.dataset.chartType)));
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.addEventListener('click',()=>setTimeframe(btn.dataset.chartTf)));
 $('toggleSma20')?.addEventListener('change',applyIndicators);
 $('toggleSma50')?.addEventListener('change',applyIndicators);
 $('fitChart')?.addEventListener('click',fit);
 $('fullscreenChart')?.addEventListener('click',fullscreen);
}
window.TWBChart={init:createChart,setBars,updateBar,setSignal,setStatus:setStatusFromFeed,setMeta,setType,setTimeframe,fit};
document.addEventListener('DOMContentLoaded',()=>{
 wireControls();
 const chosen=$('timeframe')?.value||'M1';
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.classList.toggle('active',btn.dataset.chartTf===chosen));
 if(window.LightweightCharts)createChart();
 else setStatus('Waiting for chart library…');
});
})();