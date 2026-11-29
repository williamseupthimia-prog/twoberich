/* TWOBERICH live chart. Powered by TradingView Lightweight Charts 5.3.0.
   Market prices come from Deriv's public market-data WebSocket. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
let chart=null,candleSeries=null,barSeries=null,lineSeries=null,ma20Series=null,ma50Series=null;
let activeType='Candles',bars=[],symbolLabel='',timeframe='M1',priceLines=[],currentSignal=null;
let ready=false,resizeObserver=null,tradeLowSeries=null,tradeHighSeries=null,manualShortPosition=null;
const priceFormat={type:'price',precision:8,minMove:0.00000001};
function setStatus(text,good=false){
 const el=$('chartStatus');if(el){el.textContent=text;el.dataset.good=good?'1':'0';}
 const overlay=$('chartOverlay');if(overlay){overlay.textContent=text;overlay.hidden=bars.length>0;}
}
function setMeta(meta={}){
 const changed=(meta.symbol&&symbolLabel&&meta.symbol!==symbolLabel)||(meta.timeframe&&timeframe&&meta.timeframe!==timeframe);
 if(changed){currentSignal=null;manualShortPosition=null;const layer=$('shortPositionLayer');if(layer)layer.textContent='';clearSignalDrawings();positionStatus('Drawing cleared because the market or timeframe changed.');}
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
 chart.timeScale().subscribeVisibleLogicalRangeChange(()=>{drawTradeBox();drawManualShortBox()});
 const roTarget=container;
 if('ResizeObserver'in window){
  if(resizeObserver)resizeObserver.disconnect();
  resizeObserver=new ResizeObserver(entries=>{
   const rect=entries[0]?.contentRect;if(!rect||!chart)return;
   chart.applyOptions({width:Math.max(320,Math.floor(rect.width)),height:Math.max(300,Math.floor(rect.height))});drawTradeBox();drawManualShortBox();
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
 const root=$('tradeBoxLayer');if(root)root.textContent='';
 syncTradeBounds();
 drawManualShortBox();
}
function syncTradeBounds(){
 if(!tradeLowSeries||!tradeHighSeries)return;
 const values=[];
 const r=currentSignal;
 if(r&&r.state==='QUALIFIED'&&r.confirmed===true&&[r.entry,r.sl,r.tp1,r.tp2].every(Number.isFinite))values.push(r.entry,r.sl,r.tp1,r.tp2);
 if(manualShortPosition)values.push(manualShortPosition.entry,manualShortPosition.stop,manualShortPosition.target);
 if(!values.length||!bars.length){tradeLowSeries.setData([]);tradeHighSeries.setData([]);return;}
 const lo=Math.min(...values),hi=Math.max(...values);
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
 const isLong=r.side==='BUY'||r.side==='LONG';
 const stopValid=isLong?r.sl<r.entry:r.sl>r.entry;
 const targetValid=isLong?r.tp2>r.entry:r.tp2<r.entry;
 if(!stopValid||!targetValid)return;
 const entryY=candleSeries.priceToCoordinate(r.entry);
 const slY=candleSeries.priceToCoordinate(r.sl);
 const tp1Y=candleSeries.priceToCoordinate(r.tp1);
 const tp2Y=candleSeries.priceToCoordinate(r.tp2);
 if(![entryY,slY,tp1Y,tp2Y].every(Number.isFinite))return;
 const risk=Math.abs(r.entry-r.sl),reward=Math.abs(r.tp2-r.entry);
 if(!(risk>0&&reward>0))return;
 const rr=reward/risk,scale=chart.timeScale(),height=wrap.clientHeight,plotWidth=scale.width();
 const signalTime=Number.isFinite(r.barTime)?r.barTime:bars[bars.length-1].time;
 let signalIndex=bars.findIndex(b=>b.time===signalTime);
 if(signalIndex<0)signalIndex=bars.length-1;
 const x1=scale.logicalToCoordinate(signalIndex),x2=scale.logicalToCoordinate(signalIndex+25);
 if(![x1,x2].every(Number.isFinite))return;
 const left=Math.min(x1,x2),right=Math.max(x1,x2);
 const clippedLeft=Math.max(0,left),clippedRight=Math.min(plotWidth,right),width=clippedRight-clippedLeft;
 if(width<2||clippedRight<0||clippedLeft>plotWidth)return;
 const addZone=(className,yA,yB,label)=>{
  const top=Math.max(0,Math.min(yA,yB)),bottom=Math.min(height,Math.max(yA,yB));
  if(bottom<0||top>height||bottom-top<2)return;
  const el=document.createElement('div');el.className='trade-zone '+className;
  el.style.left=clippedLeft+'px';el.style.width=width+'px';el.style.top=top+'px';el.style.height=Math.max(2,bottom-top)+'px';
  el.textContent=label;root.appendChild(el);
 };
 // TradingView-style position box: both zones begin at the signal candle and project right together.
 addZone('trade-reward',entryY,tp2Y,'');
 addZone('trade-risk',entryY,slY,'');
 const addLevel=(className,y,label)=>{
  if(y<0||y>height)return;
  const el=document.createElement('div');el.className='trade-level '+className;
  el.style.left=clippedLeft+'px';el.style.width=width+'px';el.style.top=Math.round(y-9)+'px';
  el.textContent=label;root.appendChild(el);
 };
 addLevel('trade-entry-level',entryY,(isLong?'LONG':'SHORT')+' · ENTRY '+fmt(r.entry)+' · RR 1:'+rr.toFixed(2));
 addLevel('trade-tp1-level',tp1Y,'TP1 '+fmt(r.tp1));
 addLevel('trade-tp2-level',tp2Y,'TP2 '+fmt(r.tp2));

 // Entry-trigger arrow is anchored to the confirmed signal candle and its entry price.
 const markerX=scale.timeToCoordinate(signalTime);
 if(Number.isFinite(markerX)&&entryY>=0&&entryY<=height){
  const marker=document.createElement('div');
  marker.className='entry-trigger-marker '+(isLong?'entry-trigger-long':'entry-trigger-short');
  marker.style.left=markerX+'px';
  marker.style.top=(isLong?entryY+3:entryY-34)+'px';
  marker.setAttribute('aria-label',isLong?'Long entry triggered':'Short entry triggered');
  const label=document.createElement('span');
  label.className='entry-trigger-label';
  label.textContent=isLong?'LONG ENTRY':'SHORT ENTRY';
  const arrow=document.createElement('span');
  arrow.className='entry-trigger-arrow';
  arrow.textContent=isLong?'▲':'▼';
  if(isLong){marker.appendChild(arrow);marker.appendChild(label);}
  else{marker.appendChild(label);marker.appendChild(arrow);}
  root.appendChild(marker);
 }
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
 syncTradeBounds();if(currentSignal)setSignal(currentSignal);else drawTradeBox();drawManualShortBox();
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
 let trimmed=false;if(bars.length>2200){bars.shift();trimmed=true;if(manualShortPosition){manualShortPosition.startIndex=Math.max(0,manualShortPosition.startIndex-1);manualShortPosition.endIndex=Math.max(0,manualShortPosition.endIndex-1);}}
 if(!ready||!chart)return;
 if(trimmed){drawAll();return;}
 try{
  candleSeries.update(item);
  barSeries.update(item);
  lineSeries.update({time:item.time,value:item.close});
  const sma20=latestMa(bars,20),sma50=latestMa(bars,50);
  if(sma20)ma20Series.update(sma20);
  if(sma50)ma50Series.update(sma50);
  updateLegend(item);if(currentSignal||manualShortPosition)syncTradeBounds();drawTradeBox();drawManualShortBox();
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
function fit(){if(chart){chart.timeScale().fitContent();drawTradeBox();drawManualShortBox()}}
function fullscreen(){
 const target=$('chartCard');if(!target)return;
 if(document.fullscreenElement)document.exitFullscreen?.();else target.requestFullscreen?.();
}
function positionStatus(message,good=false){
 const el=$('shortPositionStatus');if(el){el.textContent=message;el.dataset.good=good?'1':'0';}
}
function shortInputs(){
 const read=id=>{const el=$(id);if(!el||el.value.trim()==='')return null;const n=Number(el.value);return Number.isFinite(n)?n:null};
 return{entry:read('shortEntryPrice'),stop:read('shortStopPrice'),target:read('shortTargetPrice'),
  startOffset:read('shortStartOffset'),endOffset:read('shortEndOffset'),extension:$('shortProjectionStrip')?.checked===true};
}
function updateShortPreview(){
 const p=shortInputs(),el=$('shortPositionRRPreview');if(!el)return;
 if(p.entry===null||p.stop===null||p.target===null){el.textContent='RR 1:—';positionStatus('Enter entry, stop and target prices.');return;}
 if(!(p.stop>p.entry&&p.entry>p.target)){el.textContent='Invalid short levels';positionStatus('For a short: stop must be above entry, and target must be below entry.');return;}
 const rr=(p.entry-p.target)/(p.stop-p.entry);
 el.textContent='RR 1:'+rr.toFixed(2);
 positionStatus('Dynamic reward-to-risk · 1:'+rr.toFixed(2),true);
}
function drawManualShortBox(){
 const root=$('shortPositionLayer'),wrap=$('tvChart');
 if(!root)return;
 root.textContent='';
 const p=manualShortPosition;
 if(!chart||!candleSeries||!wrap||!bars.length||!p)return;
 const scale=chart.timeScale();
 const startLogical=p.startIndex,endLogical=p.endIndex;
 const x1=scale.logicalToCoordinate(startLogical),x2=scale.logicalToCoordinate(endLogical);
 const entryY=candleSeries.priceToCoordinate(p.entry),stopY=candleSeries.priceToCoordinate(p.stop),targetY=candleSeries.priceToCoordinate(p.target);
 if(![x1,x2,entryY,stopY,targetY].every(Number.isFinite))return;
 const left=Math.min(x1,x2),width=Math.abs(x2-x1),plotWidth=scale.width(),height=wrap.clientHeight;
 if(width<1||left>plotWidth||left+width<0)return;
 const clippedLeft=Math.max(0,left),clippedRight=Math.min(plotWidth,left+width);
 const clippedWidth=Math.max(0,clippedRight-clippedLeft);
 if(clippedWidth<1)return;
 const make=(className,top,bottom,label)=>{
  const yTop=Math.max(0,Math.min(top,bottom)),yBottom=Math.min(height,Math.max(top,bottom));
  if(yBottom<0||yTop>height||yBottom-yTop<1)return null;
  const el=document.createElement('div');el.className=className;
  el.style.left=clippedLeft+'px';el.style.width=clippedWidth+'px';el.style.top=yTop+'px';el.style.height=Math.max(1,yBottom-yTop)+'px';
  if(label)el.textContent=label;
  root.appendChild(el);return el;
 };
 const risk=p.stop-p.entry,reward=p.entry-p.target,rr=reward/risk;
 make('short-stop-zone',stopY,entryY,'STOP LOSS · '+fmt(p.stop));
 make('short-target-zone',entryY,targetY,'TAKE PROFIT · '+fmt(p.target)+' · 1:'+rr.toFixed(2));
 const entryLine=document.createElement('div');entryLine.className='short-entry-line';
 entryLine.style.left=clippedLeft+'px';entryLine.style.width=clippedWidth+'px';entryLine.style.top=Math.round(entryY)+'px';
 entryLine.textContent='SHORT ENTRY · '+fmt(p.entry);root.appendChild(entryLine);
 if(p.extension){
  const strip=document.createElement('div');strip.className='short-projection-strip';
  strip.style.left=Math.max(clippedLeft,clippedRight-12)+'px';strip.style.width=Math.min(12,clippedWidth)+'px';
  strip.style.top=Math.max(0,Math.min(entryY,targetY))+'px';
  strip.style.height=Math.max(0,Math.min(height,Math.max(entryY,targetY))-Math.max(0,Math.min(entryY,targetY)))+'px';
  root.appendChild(strip);
 }
}
function drawShortPosition(){
 if(!chart||!bars.length){positionStatus('Load a market chart first, then draw the position.');return;}
 const p=shortInputs();
 if([p.entry,p.stop,p.target,p.startOffset,p.endOffset].some(v=>v===null)){positionStatus('Complete all five numeric inputs first.');return;}
 if(!(p.stop>p.entry&&p.entry>p.target)){positionStatus('Invalid short: SL must be above entry and TP below entry.');return;}
 const risk=p.stop-p.entry,reward=p.entry-p.target,rr=reward/risk;

 if(!Number.isInteger(p.startOffset)||!Number.isInteger(p.endOffset)||p.startOffset>=p.endOffset){positionStatus('Start/end offsets must be whole numbers, with the end offset greater than the start.');return;}
 const lastLogical=bars.length-1,startLogical=lastLogical+p.startOffset,endLogical=lastLogical+p.endOffset;
 if(startLogical<0){positionStatus('The start bar is older than the loaded candle history. Choose a smaller negative offset.');return;}
 manualShortPosition={entry:p.entry,stop:p.stop,target:p.target,startOffset:p.startOffset,endOffset:p.endOffset,startIndex:startLogical,endIndex:endLogical,extension:p.extension,symbol:symbolLabel,timeframe};
 syncTradeBounds();
 const scale=chart.timeScale(),range=scale.getVisibleLogicalRange();
 const from=Math.min(range?.from??startLogical,startLogical-3);
 const to=Math.max(range?.to??endLogical,endLogical+4);
 scale.setVisibleLogicalRange({from,to});
 drawManualShortBox();
 positionStatus('Short Position box drawn · RR 1:'+rr.toFixed(2)+' · fixed entry/SL/TP levels',true);
}
function clearManualShortPosition(){
 manualShortPosition=null;
 const root=$('shortPositionLayer');if(root)root.textContent='';
 syncTradeBounds();
 positionStatus('Manual Short Position box cleared.');
}
function wireShortPositionTool(){
 ['shortEntryPrice','shortStopPrice','shortTargetPrice'].forEach(id=>$(id)?.addEventListener('input',updateShortPreview));
 $('drawShortPosition')?.addEventListener('click',drawShortPosition);
 $('clearShortPosition')?.addEventListener('click',clearManualShortPosition);
 $('shortProjectionStrip')?.addEventListener('change',()=>{if(manualShortPosition){manualShortPosition.extension=$('shortProjectionStrip').checked;drawManualShortBox()}});
 updateShortPreview();
}
function wireControls(){
 document.querySelectorAll('[data-chart-type]').forEach(btn=>btn.addEventListener('click',()=>setType(btn.dataset.chartType)));
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.addEventListener('click',()=>setTimeframe(btn.dataset.chartTf)));
 $('toggleSma20')?.addEventListener('change',applyIndicators);
 $('toggleSma50')?.addEventListener('change',applyIndicators);
 $('fitChart')?.addEventListener('click',fit);
 $('fullscreenChart')?.addEventListener('click',fullscreen);
 wireShortPositionTool();
}
window.TWBChart={init:createChart,setBars,updateBar,setSignal,setStatus:setStatusFromFeed,setMeta,setType,setTimeframe,fit,drawShortPosition,clearShortPosition:clearManualShortPosition};
document.addEventListener('DOMContentLoaded',()=>{
 wireControls();
 const chosen=$('timeframe')?.value||'M1';
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.classList.toggle('active',btn.dataset.chartTf===chosen));
 if(window.LightweightCharts)createChart();
 else setStatus('Waiting for chart library…');
});
})();