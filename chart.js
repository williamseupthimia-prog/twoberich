/* TWOBERICH live chart. Powered by TradingView Lightweight Charts 5.3.0.
   Market prices come from Deriv's public market-data WebSocket. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
let chart=null,candleSeries=null,barSeries=null,lineSeries=null,areaSeries=null,baselineSeries=null;
let ma20Series=null,ma50Series=null,ema20Series=null,ema50Series=null,bbUpperSeries=null,bbLowerSeries=null;
let wma20Series=null,hma20Series=null,donchianUpperSeries=null,donchianLowerSeries=null,supertrendSeries=null,keltnerUpperSeries=null,keltnerLowerSeries=null,vwapSeries=null,ichimokuConversionSeries=null,ichimokuBaseSeries=null,sarSeries=null;
let activeType='Candles',bars=[],symbolLabel='',timeframe='M5',priceLines=[],currentSignal=null;
let ready=false,resizeObserver=null,tradeLowSeries=null,tradeHighSeries=null,manualPosition=null;
let indicatorState={ema20:false,ema50:false,bollinger:false,wma20:false,hma20:false,donchian:false,supertrend:false,keltner:false,vwap:false,ichimoku:false,parabolicSar:false};
let oscillatorChart=null,oscillatorSeries=[],activeOscillator=null,oscillatorResizeObserver=null,oscillatorHasFitted=false,syncingRange=false;
let replayFullBars=null,replayIndex=-1,replayTimer=null,replaySpeed=1;
const externalIndicatorSeries=new Map();
const priceFormat={type:'price',precision:8,minMove:0.00000001};
function setStatus(text,good=false){
 const el=$('chartStatus');if(el){el.textContent=text;el.dataset.good=good?'1':'0';}
 const overlay=$('chartOverlay');if(overlay){overlay.textContent=text;overlay.hidden=bars.length>0;}
}
function setMeta(meta={}){
 const changed=(meta.symbol&&symbolLabel&&meta.symbol!==symbolLabel)||(meta.timeframe&&timeframe&&meta.timeframe!==timeframe);
 if(changed){currentSignal=null;manualPosition=null;const layer=$('shortPositionLayer');if(layer)layer.textContent='';clearSignalDrawings();positionStatus('Drawing cleared because the market or timeframe changed.');}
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
function wmaValues(data,period){
 const out=[],den=period*(period+1)/2;
 for(let i=period-1;i<data.length;i++){
  let total=0;for(let j=0;j<period;j++)total+=data[i-period+1+j].close*(j+1);
  out.push({time:data[i].time,value:total/den});
 }
 return out;
}
function hmaValues(data,period=20){
 const half=Math.max(1,Math.floor(period/2)),root=Math.max(1,Math.round(Math.sqrt(period)));
 const fast=new Map(wmaValues(data,half).map(p=>[p.time,p.value]));
 const slow=new Map(wmaValues(data,period).map(p=>[p.time,p.value]));
 const raw=data.filter(p=>fast.has(p.time)&&slow.has(p.time)).map(p=>({time:p.time,close:2*fast.get(p.time)-slow.get(p.time)}));
 const out=[],den=root*(root+1)/2;
 for(let i=root-1;i<raw.length;i++){
  let total=0;for(let j=0;j<root;j++)total+=raw[i-root+1+j].close*(j+1);
  out.push({time:raw[i].time,value:total/den});
 }
 return out;
}
function donchianValues(data,period=20){
 const upper=[],lower=[];
 for(let i=period-1;i<data.length;i++){
  const slice=data.slice(i-period+1,i+1);
  upper.push({time:data[i].time,value:Math.max(...slice.map(x=>x.high))});
  lower.push({time:data[i].time,value:Math.min(...slice.map(x=>x.low))});
 }
 return {upper,lower};
}
function supertrendValues(data,period=10,multiplier=3){
 const atr=new Map(atrValues(data,period).map(p=>[p.time,p.value]));
 let upper=null,lower=null,trend=1;
 const out=[];
 for(let i=0;i<data.length;i++){
  const bar=data[i],value=atr.get(bar.time);if(!Number.isFinite(value))continue;
  const mid=(bar.high+bar.low)/2,rawUpper=mid+multiplier*value,rawLower=mid-multiplier*value;
  const previous=data[i-1],previousClose=previous?previous.close:bar.close;
  upper=upper===null?rawUpper:(rawUpper<upper||previousClose>upper?rawUpper:upper);
  lower=lower===null?rawLower:(rawLower>lower||previousClose<lower?rawLower:lower);
  if(trend===1&&bar.close<lower)trend=-1;
  else if(trend===-1&&bar.close>upper)trend=1;
  out.push({time:bar.time,value:trend===1?lower:upper});
 }
 return out;
}
function keltnerValues(data,period=20,atrPeriod=10,multiplier=2){
 const mid=emaValues(data,period),atr=new Map(atrValues(data,atrPeriod).map(p=>[p.time,p.value]));
 const upper=[],lower=[];
 mid.forEach(p=>{const a=atr.get(p.time);if(!Number.isFinite(a))return;upper.push({time:p.time,value:p.value+multiplier*a});lower.push({time:p.time,value:p.value-multiplier*a});});
 return {upper,lower};
}
function vwapValues(data){
 const out=[];let key='',pv=0,volume=0,volumeAvailable=false;
 data.forEach(bar=>{
  const date=new Date(bar.time*1000).toISOString().slice(0,10);
  if(date!==key){key=date;pv=0;volume=0;}
  const raw=Number(bar.volume??bar.tick_volume),weight=Number.isFinite(raw)&&raw>0?raw:1;
  if(Number.isFinite(raw)&&raw>0)volumeAvailable=true;
  pv+=((bar.high+bar.low+bar.close)/3)*weight;volume+=weight;
  out.push({time:bar.time,value:pv/volume});
 });
 return {values:out,volumeAvailable};
}
function midpointRange(data,start,end){
 const rows=data.slice(start,end+1);if(!rows.length)return null;
 return (Math.max(...rows.map(x=>x.high))+Math.min(...rows.map(x=>x.low)))/2;
}
function ichimokuValues(data){
 const conversion=[],base=[];
 for(let i=8;i<data.length;i++)conversion.push({time:data[i].time,value:midpointRange(data,i-8,i)});
 for(let i=25;i<data.length;i++)base.push({time:data[i].time,value:midpointRange(data,i-25,i)});
 return {conversion,base};
}
function parabolicSarValues(data,step=.02,maxStep=.2){
 if(data.length<3)return [];
 let rising=data[1].close>=data[0].close,af=step,extreme=rising?data[1].high:data[1].low;
 let sar=rising?Math.min(data[0].low,data[1].low):Math.max(data[0].high,data[1].high);
 const out=[];
 for(let i=2;i<data.length;i++){
  const bar=data[i],p1=data[i-1],p2=data[i-2];
  sar+=af*(extreme-sar);
  if(rising){
   sar=Math.min(sar,p1.low,p2.low);
   if(bar.low<sar){rising=false;sar=extreme;extreme=bar.low;af=step;}
   else if(bar.high>extreme){extreme=bar.high;af=Math.min(maxStep,af+step);}
  }else{
   sar=Math.max(sar,p1.high,p2.high);
   if(bar.high>sar){rising=true;sar=extreme;extreme=bar.high;af=step;}
   else if(bar.low<extreme){extreme=bar.low;af=Math.min(maxStep,af+step);}
  }
  out.push({time:bar.time,value:sar});
 }
 return out;
}
function cciValues(data,period=20){
 const out=[];
 for(let i=period-1;i<data.length;i++){
  const rows=data.slice(i-period+1,i+1),typical=rows.map(x=>(x.high+x.low+x.close)/3);
  const mean=typical.reduce((a,b)=>a+b,0)/period;
  const deviation=typical.reduce((sum,value)=>sum+Math.abs(value-mean),0)/period;
  out.push({time:data[i].time,value:deviation?((typical[typical.length-1]-mean)/(.015*deviation)):0});
 }
 return out;
}
function williamsRValues(data,period=14){
 const out=[];
 for(let i=period-1;i<data.length;i++){
  const rows=data.slice(i-period+1,i+1),high=Math.max(...rows.map(x=>x.high)),low=Math.min(...rows.map(x=>x.low));
  out.push({time:data[i].time,value:high===low?-50:-100*(high-data[i].close)/(high-low)});
 }
 return out;
}
function rocValues(data,period=12){
 const out=[];
 for(let i=period;i<data.length;i++){const previous=data[i-period].close;if(previous)out.push({time:data[i].time,value:100*(data[i].close/previous-1)});}
 return out;
}
function adxValues(data,period=14){
 if(data.length<=period*2)return [];
 const tr=[],plus=[],minus=[];
 for(let i=1;i<data.length;i++){
  const bar=data[i],prev=data[i-1],up=bar.high-prev.high,down=prev.low-bar.low;
  tr.push(Math.max(bar.high-bar.low,Math.abs(bar.high-prev.close),Math.abs(bar.low-prev.close)));
  plus.push(up>down&&up>0?up:0);minus.push(down>up&&down>0?down:0);
 }
 let st=tr.slice(0,period).reduce((a,b)=>a+b,0);
 let sp=plus.slice(0,period).reduce((a,b)=>a+b,0),sm=minus.slice(0,period).reduce((a,b)=>a+b,0);
 const dx=[];
 for(let i=period-1;i<tr.length;i++){
  if(i>=period){st=st-st/period+tr[i];sp=sp-sp/period+plus[i];sm=sm-sm/period+minus[i];}
  const pdi=st?100*sp/st:0,mdi=st?100*sm/st:0;
  dx.push({time:data[i+1].time,value:pdi+mdi?100*Math.abs(pdi-mdi)/(pdi+mdi):0});
 }
 if(dx.length<period)return [];
 let value=dx.slice(0,period).reduce((a,b)=>a+b.value,0)/period;
 const out=[{time:dx[period-1].time,value}];
 for(let i=period;i<dx.length;i++){value=(value*(period-1)+dx[i].value)/period;out.push({time:dx[i].time,value});}
 return out;
}
function heikinAshi(data){
 const out=[];let previousOpen=null,previousClose=null;
 data.forEach((bar,index)=>{
  const close=(bar.open+bar.high+bar.low+bar.close)/4;
  const open=index===0?(bar.open+bar.close)/2:(previousOpen+previousClose)/2;
  const high=Math.max(bar.high,open,close),low=Math.min(bar.low,open,close);
  out.push({time:bar.time,open,high,low,close});
  previousOpen=open;previousClose=close;
 });
 return out;
}
function emaValues(data,period){
 const out=[];if(data.length<period)return out;
 const k=2/(period+1);
 let value=data.slice(0,period).reduce((sum,item)=>sum+item.close,0)/period;
 out.push({time:data[period-1].time,value});
 for(let i=period;i<data.length;i++){
  value=data[i].close*k+value*(1-k);
  out.push({time:data[i].time,value});
 }
 return out;
}
function bollingerValues(data,period=20,multiplier=2){
 const mid=movingAverage(data,period),upper=[],lower=[];
 mid.forEach(point=>{
  const index=data.findIndex(item=>item.time===point.time);
  const slice=data.slice(index-period+1,index+1);
  if(slice.length!==period)return;
  const variance=slice.reduce((sum,item)=>sum+Math.pow(item.close-point.value,2),0)/period;
  const deviation=Math.sqrt(variance);
  upper.push({time:point.time,value:point.value+multiplier*deviation});
  lower.push({time:point.time,value:point.value-multiplier*deviation});
 });
 return {upper,lower};
}
function rsiValues(data,period=14){
 if(data.length<=period)return [];
 const changes=data.slice(1).map((item,i)=>item.close-data[i].close);
 let gain=0,loss=0;
 for(let i=0;i<period;i++){const change=changes[i];if(change>0)gain+=change;else loss-=change;}
 let avgGain=gain/period,avgLoss=loss/period;
 const out=[{time:data[period].time,value:avgLoss===0?100:100-100/(1+avgGain/avgLoss)}];
 for(let i=period;i<changes.length;i++){
  const change=changes[i];
  avgGain=(avgGain*(period-1)+Math.max(0,change))/period;
  avgLoss=(avgLoss*(period-1)+Math.max(0,-change))/period;
  const value=avgLoss===0?100:100-100/(1+avgGain/avgLoss);
  out.push({time:data[i+1].time,value});
 }
 return out;
}
function atrValues(data,period=14){
 if(data.length<=period)return [];
 const tr=data.map((item,i)=>{
  if(!i)return item.high-item.low;
  return Math.max(item.high-item.low,Math.abs(item.high-data[i-1].close),Math.abs(item.low-data[i-1].close));
 });
 let value=tr.slice(1,period+1).reduce((a,b)=>a+b,0)/period;
 const out=[{time:data[period].time,value}];
 for(let i=period+1;i<data.length;i++){
  value=(value*(period-1)+tr[i])/period;
  out.push({time:data[i].time,value});
 }
 return out;
}
function macdValues(data){
 const fast=emaValues(data,12),slow=emaValues(data,26);
 const slowMap=new Map(slow.map(point=>[point.time,point.value]));
 const line=fast.filter(point=>slowMap.has(point.time)).map(point=>({time:point.time,value:point.value-slowMap.get(point.time)}));
 const signal=emaScalar(line,9);
 return {line,signal};
}
function emaScalar(data,period){
 if(data.length<period)return [];
 const k=2/(period+1);
 let value=data.slice(0,period).reduce((sum,item)=>sum+item.value,0)/period;
 const out=[{time:data[period-1].time,value}];
 for(let i=period;i<data.length;i++){value=data[i].value*k+value*(1-k);out.push({time:data[i].time,value});}
 return out;
}
function stochasticValues(data,period=14,smooth=3){
 const raw=[];
 for(let i=period-1;i<data.length;i++){
  const slice=data.slice(i-period+1,i+1);
  const high=Math.max(...slice.map(x=>x.high)),low=Math.min(...slice.map(x=>x.low));
  raw.push({time:data[i].time,value:high===low?50:(data[i].close-low)/(high-low)*100});
 }
 const k=raw.slice(smooth-1).map((point,index)=>({time:point.time,value:raw.slice(index,index+smooth).reduce((sum,x)=>sum+x.value,0)/smooth}));
 const d=k.slice(smooth-1).map((point,index)=>({time:point.time,value:k.slice(index,index+smooth).reduce((sum,x)=>sum+x.value,0)/smooth}));
 return {k,d};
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
  layout:{background:{type:LW.ColorType.Solid,color:'#0b0b0b'},textColor:'#909090',fontFamily:'Inter,system-ui,sans-serif',fontSize:11},
  grid:{vertLines:{color:'#242424',style:LW.LineStyle.Dotted},horzLines:{color:'#242424',style:LW.LineStyle.Dotted}},
  crosshair:{mode:LW.CrosshairMode.Normal,vertLine:{color:'#7694ad',width:1,style:LW.LineStyle.Dashed,labelBackgroundColor:'#263f55'},horzLine:{color:'#7694ad',width:1,style:LW.LineStyle.Dashed,labelBackgroundColor:'#263f55'}},
  rightPriceScale:{borderColor:'#303030',autoScale:true,scaleMargins:{top:.08,bottom:.08}},
  timeScale:{borderColor:'#303030',timeVisible:true,secondsVisible:false,rightOffset:10,barSpacing:6.5,minBarSpacing:2,fixLeftEdge:false},
  localization:{locale:'en-GB'},
  handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:true},
  handleScale:{axisPressedMouseMove:{time:true,price:true},mouseWheel:true,pinch:true,axisDoubleClickReset:true},
  kineticScroll:{mouse:true,touch:true}
 });
 candleSeries=chart.addSeries(LW.CandlestickSeries,{
  upColor:'#00b8a7',downColor:'#f04452',borderUpColor:'#00b8a7',borderDownColor:'#f04452',
  wickUpColor:'#00b8a7',wickDownColor:'#f04452',priceFormat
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
  upColor:'#00b8a7',downColor:'#f04452',openVisible:true,thinBars:false,priceFormat,visible:false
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
 areaSeries=chart.addSeries(LW.AreaSeries,{
  lineColor:'#3f9fe6',topColor:'rgba(63,159,230,.28)',bottomColor:'rgba(63,159,230,.02)',lineWidth:2,priceFormat,visible:false
 });
 baselineSeries=chart.addSeries(LW.BaselineSeries,{
  baseValue:{type:'price',price:0},topLineColor:'#00b8a7',topFillColor1:'rgba(0,184,167,.28)',topFillColor2:'rgba(0,184,167,.03)',
  bottomLineColor:'#f04452',bottomFillColor1:'rgba(240,68,82,.03)',bottomFillColor2:'rgba(240,68,82,.24)',priceFormat,visible:false
 });
 ema20Series=chart.addSeries(LW.LineSeries,{color:'#f5a742',lineWidth:1,priceLineVisible:false,lastValueVisible:true,title:'EMA 20',visible:false});
 ema50Series=chart.addSeries(LW.LineSeries,{color:'#7db4ff',lineWidth:1,priceLineVisible:false,lastValueVisible:true,title:'EMA 50',visible:false});
 bbUpperSeries=chart.addSeries(LW.LineSeries,{color:'rgba(150,160,175,.85)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'BB Upper',visible:false});
 bbLowerSeries=chart.addSeries(LW.LineSeries,{color:'rgba(150,160,175,.85)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'BB Lower',visible:false}); 
 wma20Series=chart.addSeries(LW.LineSeries,{color:'#d8a06a',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'WMA 20',visible:false});
 hma20Series=chart.addSeries(LW.LineSeries,{color:'#e3d16b',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'HMA 20',visible:false});
 donchianUpperSeries=chart.addSeries(LW.LineSeries,{color:'#6ea9d9',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Donchian High',visible:false});
 donchianLowerSeries=chart.addSeries(LW.LineSeries,{color:'#6ea9d9',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Donchian Low',visible:false});
 supertrendSeries=chart.addSeries(LW.LineSeries,{color:'#35b99d',lineWidth:2,priceLineVisible:false,lastValueVisible:true,title:'Supertrend',visible:false});
 keltnerUpperSeries=chart.addSeries(LW.LineSeries,{color:'#8d9ba9',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Keltner High',visible:false});
 keltnerLowerSeries=chart.addSeries(LW.LineSeries,{color:'#8d9ba9',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Keltner Low',visible:false});
 vwapSeries=chart.addSeries(LW.LineSeries,{color:'#c59be8',lineWidth:2,priceLineVisible:false,lastValueVisible:true,title:'VWAP',visible:false});
 ichimokuConversionSeries=chart.addSeries(LW.LineSeries,{color:'#56a3d9',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Tenkan-sen',visible:false});
 ichimokuBaseSeries=chart.addSeries(LW.LineSeries,{color:'#d78c80',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Kijun-sen',visible:false});
 sarSeries=chart.addSeries(LW.LineSeries,{color:'#eeeeee',lineWidth:1,priceLineVisible:false,lastValueVisible:false,title:'Parabolic SAR',visible:false});
 chart.subscribeCrosshairMove(param=>{
  if(!param||!param.time){updateLegend(bars[bars.length-1]);return}
  const series=['Candles','Hollow'].includes(activeType)?candleSeries:activeType==='Bars'?barSeries:
   activeType==='Area'?areaSeries:activeType==='Baseline'?baselineSeries:lineSeries;
  const item=param.seriesData.get(series);
  if(item){
   if(['Line','Area','Baseline'].includes(activeType)){const v=item.value;const el=$('chartLegend');if(el)el.textContent='C '+fmt(v)}
   else updateLegend(item);
  }
 });
 chart.timeScale().subscribeVisibleLogicalRangeChange(range=>{
  drawTradeBox();drawManualShortBox();notifyDrawingRenderer();
  if(oscillatorChart&&range&&!syncingRange){
   try{syncingRange=true;oscillatorChart.timeScale().setVisibleLogicalRange(range);}catch(_){}finally{syncingRange=false;}
  }
 });
 const roTarget=container;
 if('ResizeObserver'in window){
  if(resizeObserver)resizeObserver.disconnect();
  resizeObserver=new ResizeObserver(entries=>{
   const rect=entries[0]?.contentRect;if(!rect||!chart)return;
   chart.applyOptions({width:Math.max(320,Math.floor(rect.width)),height:Math.max(300,Math.floor(rect.height))});drawTradeBox();drawManualShortBox();notifyDrawingRenderer();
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
 const candleVisible=['Candles','Hollow','HeikinAshi'].includes(activeType);
 candleSeries.applyOptions({
  visible:candleVisible,
  upColor:activeType==='Hollow'?'#0b0b0b':'#00b8a7',
  borderUpColor:'#00b8a7',wickUpColor:'#00b8a7',
  downColor:'#f04452',borderDownColor:'#f04452',wickDownColor:'#f04452'
 });
 barSeries.applyOptions({visible:activeType==='Bars'});
 lineSeries.applyOptions({visible:activeType==='Line'});
 areaSeries.applyOptions({visible:activeType==='Area'});
 baselineSeries.applyOptions({visible:activeType==='Baseline'});
 document.querySelectorAll('[data-chart-type]').forEach(btn=>btn.classList.toggle('active',btn.dataset.chartType===activeType));
 document.querySelectorAll('[data-tv-chart-type]').forEach(btn=>btn.classList.toggle('active',btn.dataset.tvChartType===activeType));
 applyIndicators();
}
function applyIndicators(){
 if(!chart)return;
 const s20=$('toggleSma20')?.checked===true,s50=$('toggleSma50')?.checked===true;
 ma20Series.applyOptions({visible:s20});ma50Series.applyOptions({visible:s50});
 ema20Series?.applyOptions({visible:indicatorState.ema20});
 ema50Series?.applyOptions({visible:indicatorState.ema50});
 bbUpperSeries?.applyOptions({visible:indicatorState.bollinger});
 bbLowerSeries?.applyOptions({visible:indicatorState.bollinger});
 document.querySelectorAll('[data-indicator]').forEach(btn=>{
  const key=btn.dataset.indicator,checked=key==='sma20'?s20:s50;
  btn.classList.toggle('active',checked);
 });
}
function setIndicator(key,visible){
 if(!Object.prototype.hasOwnProperty.call(indicatorState,key))return false;
 indicatorState[key]=!!visible;
 try{localStorage.setItem('twoberich-indicator-state-v1',JSON.stringify(indicatorState));}catch(_){}
 applyIndicators();
 return true;
}
function getIndicatorState(key){return !!indicatorState[key];}
function refreshIndicatorData(){
 if(!chart||!bars.length)return;
 areaSeries?.setData(bars.map(x=>({time:x.time,value:x.close})));
 baselineSeries?.setData(bars.map(x=>({time:x.time,value:x.close})));
 ema20Series?.setData(emaValues(bars,20));
 ema50Series?.setData(emaValues(bars,50));
 const bands=bollingerValues(bars,20,2);
 bbUpperSeries?.setData(bands.upper);
 bbLowerSeries?.setData(bands.lower);
 if(baselineSeries&&bars.length)baselineSeries.applyOptions({baseValue:{type:'price',price:bars[0].close}});
 applyIndicators();
}
function ensureOscillatorChart(){
 const root=$('tvOscillatorChart');
 if(!root||!window.LightweightCharts)return false;
 if(oscillatorChart)return true;
 const LW=window.LightweightCharts;
 oscillatorChart=LW.createChart(root,{
  width:Math.max(250,root.clientWidth),height:Math.max(80,root.clientHeight),
  layout:{background:{type:LW.ColorType.Solid,color:'#0b0b0b'},textColor:'#888',fontFamily:'Inter,system-ui,sans-serif',fontSize:9},
  grid:{vertLines:{color:'#202020',style:LW.LineStyle.Dotted},horzLines:{color:'#202020',style:LW.LineStyle.Dotted}},
  rightPriceScale:{borderColor:'#303030',scaleMargins:{top:.1,bottom:.1}},
  timeScale:{visible:false,borderColor:'#303030',rightOffset:10,barSpacing:6.5,minBarSpacing:2},
  crosshair:{mode:LW.CrosshairMode.Normal},
  handleScroll:false,handleScale:false
 });
 oscillatorSeries=[
  oscillatorChart.addSeries(LW.LineSeries,{color:'#a985e8',lineWidth:1,title:'Indicator',priceLineVisible:false,lastValueVisible:true}),
  oscillatorChart.addSeries(LW.LineSeries,{color:'#e0b45c',lineWidth:1,title:'Signal',priceLineVisible:false,lastValueVisible:false,visible:false})
 ];
 if('ResizeObserver'in window){
  oscillatorResizeObserver=new ResizeObserver(entries=>{
   const rect=entries[0]?.contentRect;
   if(rect&&oscillatorChart)oscillatorChart.applyOptions({width:Math.max(250,Math.floor(rect.width)),height:Math.max(70,Math.floor(rect.height))});
  });
  oscillatorResizeObserver.observe(root);
 }
 return true;
}
function oscillatorData(type){
 if(type==='rsi')return {main:rsiValues(bars,14),signal:[]};
 if(type==='atr')return {main:atrValues(bars,14),signal:[]};
 if(type==='macd')return macdValues(bars);
 if(type==='stochastic')return stochasticValues(bars,14,3);
 return {main:[],signal:[]};
}
function refreshOscillator(){
 if(!activeOscillator||!ensureOscillatorChart())return;
 const data=oscillatorData(activeOscillator);
 oscillatorSeries[0].setData(activeOscillator==='macd'?data.line:activeOscillator==='stochastic'?data.k:data.main);
 oscillatorSeries[1].applyOptions({visible:activeOscillator==='macd'||activeOscillator==='stochastic'});
 oscillatorSeries[1].setData(activeOscillator==='macd'?data.signal:activeOscillator==='stochastic'?data.d:[]);
 if(!oscillatorHasFitted){try{oscillatorChart.timeScale().fitContent();}catch(_){}oscillatorHasFitted=true;}
 const pane=$('tvOscillatorPane');if(pane)pane.hidden=false;
}
function setOscillator(type){
 const allowed=[null,'none','rsi','macd','stochastic','atr'];
 if(!allowed.includes(type))return false;
 activeOscillator=!type||type==='none'?null:type;
 oscillatorHasFitted=false;
 const pane=$('tvOscillatorPane');if(pane)pane.hidden=!activeOscillator;
 if(activeOscillator)refreshOscillator();
 return true;
}
function getOscillator(){return activeOscillator||'none';}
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
 if(manualPosition)values.push(manualPosition.entry,manualPosition.stop,manualPosition.target);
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
 candleSeries.setData(activeType==='HeikinAshi'?heikinAshi(bars):bars);barSeries.setData(bars);
 lineSeries.setData(bars.map(x=>({time:x.time,value:x.close})));
 if(activeType==='HeikinAshi')candleSeries.setData(heikinAshi(bars));
 areaSeries.setData(bars.map(x=>({time:x.time,value:x.close})));
 baselineSeries.setData(bars.map(x=>({time:x.time,value:x.close})));
 ma20Series.setData(movingAverage(bars,20));ma50Series.setData(movingAverage(bars,50));
 refreshIndicatorData();refreshOscillator();
 updateLegend(bars[bars.length-1]);
 const label=$('chartAsset');if(label)label.textContent=(symbolLabel||'Select a Deriv asset')+' · '+timeframe;
 chart.timeScale().fitContent();applyType();applyIndicators();
 const overlay=$('chartOverlay');if(overlay)overlay.hidden=bars.length>0;
 syncTradeBounds();if(currentSignal)setSignal(currentSignal);else drawTradeBox();drawManualShortBox();notifyDrawingRenderer();
}
function setBars(data,meta={}){
 if(replayTimer){clearInterval(replayTimer);replayTimer=null;}
 replayFullBars=null;replayIndex=-1;
 bars=normalise(data);setMeta(meta);
 if(!ready)createChart();
 if(ready){drawAll();setStatus(bars.length+' candles loaded · live feed starting',true)}
}
function updateBar(bar){
 if(!bar||!Number.isFinite(Number(bar.time)))return;
 const item={time:Math.floor(Number(bar.time)),open:Number(bar.open),high:Number(bar.high),low:Number(bar.low),close:Number(bar.close)};
 if(![item.open,item.high,item.low,item.close].every(Number.isFinite))return;
 if(replayFullBars){
  const latest=replayFullBars[replayFullBars.length-1];
  if(latest&&item.time<latest.time)return;
  if(latest&&item.time===latest.time)replayFullBars[replayFullBars.length-1]=item;
  else replayFullBars.push(item);
  if(replayFullBars.length>2200)replayFullBars.shift();
  return;
 }
 const last=bars[bars.length-1];
 if(last&&item.time<last.time)return;
 if(last&&item.time===last.time)bars[bars.length-1]=item;else bars.push(item);
 let trimmed=false;if(bars.length>2200){bars.shift();trimmed=true;if(manualPosition){manualPosition.startIndex=Math.max(0,manualPosition.startIndex-1);manualPosition.endIndex=Math.max(0,manualPosition.endIndex-1);}}
 if(!ready||!chart)return;
 if(trimmed){drawAll();return;}
 try{
  if(activeType==='HeikinAshi')candleSeries.setData(heikinAshi(bars));else candleSeries.update(item);
  barSeries.update(item);
  lineSeries.update({time:item.time,value:item.close});
  areaSeries.update({time:item.time,value:item.close});baselineSeries.update({time:item.time,value:item.close});
  refreshIndicatorData();refreshOscillator();
  const sma20=latestMa(bars,20),sma50=latestMa(bars,50);
  if(sma20)ma20Series.update(sma20);
  if(sma50)ma50Series.update(sma50);
  updateLegend(item);if(currentSignal||manualPosition)syncTradeBounds();drawTradeBox();drawManualShortBox();notifyDrawingRenderer();
 }catch(error){console.warn('Chart update skipped',error)}
}
let drawingRenderer=null;
function logicalForTimestamp(timestamp){
 if(!bars.length)return null;
 const target=Number(timestamp);
 if(!Number.isFinite(target))return null;
 let lo=0,hi=bars.length-1;
 while(lo<=hi){
  const mid=(lo+hi)>>1, value=bars[mid].time;
  if(value===target)return mid;
  if(value<target)lo=mid+1;else hi=mid-1;
 }
 const right=lo,left=lo-1;
 if(left<0){
  const step=bars.length>1?bars[1].time-bars[0].time:60;
  return (target-bars[0].time)/Math.max(1,step);
 }
 if(right>=bars.length){
  const step=bars.length>1?bars[bars.length-1].time-bars[bars.length-2].time:60;
  return bars.length-1+(target-bars[bars.length-1].time)/Math.max(1,step);
 }
 const span=bars[right].time-bars[left].time;
 return left+(target-bars[left].time)/Math.max(1,span);
}
function timestampForLogical(logical){
 if(!bars.length)return null;
 const value=Number(logical);
 if(!Number.isFinite(value))return null;
 const left=Math.floor(value),frac=value-left;
 if(left<0){
  const step=bars.length>1?bars[1].time-bars[0].time:60;
  return Math.round(bars[0].time+value*step);
 }
 if(left>=bars.length-1){
  const step=bars.length>1?bars[bars.length-1].time-bars[bars.length-2].time:60;
  return Math.round(bars[bars.length-1].time+(value-(bars.length-1))*step);
 }
 return Math.round(bars[left].time+(bars[left+1].time-bars[left].time)*frac);
}
function getDrawingContext(){
 if(!chart||!candleSeries||!bars.length)return null;
 const scale=chart.timeScale(),container=$('tvChart');
 if(!container)return null;
 return {
  width:container.clientWidth,
  height:container.clientHeight,
  symbol:symbolLabel,
  timeframe,
  bars:bars.slice(),
  pointToCoordinate(point){
   const logical=logicalForTimestamp(point.time);
   if(logical===null)return null;
   const x=scale.logicalToCoordinate(logical);
   const y=candleSeries.priceToCoordinate(Number(point.price));
   if(x===null||x===undefined||y===null||y===undefined)return null;
   return {x:Number(x),y:Number(y)};
  },
  coordinateToPoint(x,y){
   const logical=scale.coordinateToLogical(Number(x));
   const price=candleSeries.coordinateToPrice(Number(y));
   const time=timestampForLogical(logical);
   if(time===null||price===null||price===undefined)return null;
   return {time:Number(time),price:Number(price)};
  },
  logicalForTime:logicalForTimestamp,
  timeForLogical:timestampForLogical
 };
}
function notifyDrawingRenderer(){
 if(typeof drawingRenderer==='function'){
  try{drawingRenderer(getDrawingContext())}catch(error){console.warn('Drawing render skipped',error)}
 }
}
function registerDrawingRenderer(callback){
 drawingRenderer=typeof callback==='function'?callback:null;
 notifyDrawingRenderer();
 return ()=>{if(drawingRenderer===callback)drawingRenderer=null};
}
function setExternalIndicators(items){
 if(!chart||!ready){if(!createChart())return;}
 const list=Array.isArray(items)?items:[];
 const active=new Set();
 const LW=window.LightweightCharts;
 for(const item of list){
  if(!item||!item.id)continue;
  const values=(item.values||[]).map(point=>({
   time:Math.floor(Number(point.time)),value:Number(point.value)
  })).filter(point=>Number.isFinite(point.time)&&Number.isFinite(point.value)).sort((a,b)=>a.time-b.time);
  if(!values.length)continue;
  const key=String(item.id);
  active.add(key);
  let entry=externalIndicatorSeries.get(key);
  const scaleId=item.scaleMode==='independent'?'mt4-independent':'right';
  if(!entry){
   const series=chart.addSeries(LW.LineSeries,{
    color:item.color||'#f6bd60',
    lineWidth:2,
    title:String(item.name||'MT4 indicator')+' · '+String(item.buffer??0),
    priceScaleId:scaleId,
    priceLineVisible:false,
    lastValueVisible:true,
    crosshairMarkerVisible:true,
    crosshairMarkerRadius:3
   });
   entry={series,scaleId};
   externalIndicatorSeries.set(key,entry);
  }else if(entry.scaleId!==scaleId){
   try{chart.removeSeries(entry.series)}catch(_){}
   const series=chart.addSeries(LW.LineSeries,{
    color:item.color||'#f6bd60',lineWidth:2,
    title:String(item.name||'MT4 indicator')+' · '+String(item.buffer??0),
    priceScaleId:scaleId,priceLineVisible:false,lastValueVisible:true,
    crosshairMarkerVisible:true,crosshairMarkerRadius:3
   });
   entry={series,scaleId};
   externalIndicatorSeries.set(key,entry);
  }
  entry.series.applyOptions({
   color:item.color||'#f6bd60',
   title:String(item.name||'MT4 indicator')+' · '+String(item.buffer??0)
  });
  entry.series.setData(values);
 }
 for(const [key,entry] of externalIndicatorSeries){
  if(active.has(key))continue;
  try{chart.removeSeries(entry.series)}catch(_){}
  externalIndicatorSeries.delete(key);
 }
 if(chart){
  try{chart.priceScale('mt4-independent').applyOptions({visible:true,borderVisible:true,scaleMargins:{top:.1,bottom:.1}})}catch(_){}
 }
}
function clearExternalIndicators(){
 setExternalIndicators([]);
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
function replayInfo(){return replayFullBars?{index:replayIndex,total:replayFullBars.length,playing:!!replayTimer}:null;}
function emitReplayState(){const info=replayInfo();if(info)window.dispatchEvent(new CustomEvent('twoberich:replaystate',{detail:info}));return info;}
function seekReplay(index){
 if(!replayFullBars){
  if(!bars.length)return null;
  replayFullBars=bars.slice();
 }
 if(replayTimer){clearInterval(replayTimer);replayTimer=null;}
 replayIndex=Math.max(0,Math.min(replayFullBars.length-1,Math.floor(Number(index)||0)));
 bars=replayFullBars.slice(0,replayIndex+1);
 drawAll();return emitReplayState();
}
function startReplay(index){
 if(!bars.length||bars.length<3)return null;
 if(!replayFullBars)replayFullBars=bars.slice();
 if(replayFullBars.length<3){replayFullBars=null;return null;}
 const start=Number.isFinite(Number(index))?Number(index):Math.max(1,replayFullBars.length-100);
 return seekReplay(Math.min(replayFullBars.length-1,start));
}
function pauseReplay(){
 if(replayTimer){clearInterval(replayTimer);replayTimer=null;}
 return emitReplayState();
}
function stepReplay(){
 if(!replayFullBars)return null;
 if(replayIndex>=replayFullBars.length-1){pauseReplay();return replayInfo();}
 replayIndex++;
 bars=replayFullBars.slice(0,replayIndex+1);
 drawAll();return emitReplayState();
}
function toggleReplay(speed=1){
 if(!replayFullBars){const info=startReplay();if(!info)return null;}
 if(replayTimer)return pauseReplay();
 replaySpeed=Math.max(1,Math.min(8,Number(speed)||1));
 replayTimer=setInterval(()=>{
  if(replayIndex>=replayFullBars.length-1){pauseReplay();return;}
  stepReplay();
 },Math.max(80,700/replaySpeed));
 return emitReplayState();
}
function stopReplay(){
 if(replayTimer){clearInterval(replayTimer);replayTimer=null;}
 if(replayFullBars){
  bars=replayFullBars.slice();replayFullBars=null;replayIndex=-1;
  drawAll();
 }
 const info={index:bars.length?bars.length-1:0,total:bars.length,playing:false};
 window.dispatchEvent(new CustomEvent('twoberich:replaystate',{detail:info}));
 return info;
}
function saveSnapshot(){
 if(!chart||typeof chart.takeScreenshot!=='function')return false;
 try{
  const canvas=chart.takeScreenshot(true,false);
  canvas.toBlob(blob=>{
   if(!blob)return;
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='twoberich-'+(symbolLabel||'chart')+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png';
   document.body.appendChild(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1500);
  },'image/png');
  return true;
 }catch(error){console.warn('Chart snapshot failed',error);return false;}
}
function exportCSV(){
 if(!bars.length)return false;
 const rows=[['time','open','high','low','close'],...bars.map(bar=>[
  new Date(bar.time*1000).toISOString(),bar.open,bar.high,bar.low,bar.close
 ])];
 const csv=rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download='twoberich-'+(symbolLabel||'chart')+'-'+timeframe+'.csv';
 document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 return true;
}
function getIndicatorSnapshot(){
 if(!bars.length)return null;
 const last=bars[bars.length-1];
 const ma20=movingAverage(bars,20),ma50=movingAverage(bars,50),ema20=emaValues(bars,20),ema50=emaValues(bars,50);
 const rsi=rsiValues(bars,14),macd=macdValues(bars),st=supertrendValues(bars,10,3),stochastic=stochasticValues(bars,14,3);
 const pick=(rows,index=-1)=>rows.length?rows.at(index)?.value??null:null;
 const macdLine=macd.line||[],macdSignal=macd.signal||[];
 const supertrend=pick(st);
 return {
  time:last.time,close:last.close,
  sma20:pick(ma20),sma50:pick(ma50),ema20:pick(ema20),ema50:pick(ema50),
  rsi:pick(rsi),macd:pick(macdLine),macdSignal:pick(macdSignal),
  supertrend,supertrendTrend:Number.isFinite(supertrend)?(last.close>=supertrend?'bull':'bear'):null,
  stochastic:pick(stochastic.k),stochasticSignal:pick(stochastic.d)
 };
}
function setStatusFromFeed(text,good=false){setStatus(text,good)}
function setType(type){
 if(['Candles','Hollow','Bars','Line','Area','Baseline','HeikinAshi'].includes(type)){
  activeType=type;applyType();if(currentSignal)setSignal(currentSignal);return true;
 }
 return false;
}
function setTimeframe(tf){
 const select=$('timeframe');if(!select)return;
 if(![...select.options].some(o=>o.value===tf||o.textContent===tf))return;
 select.value=tf;timeframe=tf;setMeta({timeframe:tf});
 select.dispatchEvent(new Event('change',{bubbles:true}));
 document.querySelectorAll('[data-chart-tf]').forEach(b=>b.classList.toggle('active',b.dataset.chartTf===tf));
}
function fit(){if(chart){chart.timeScale().fitContent();drawTradeBox();drawManualShortBox()}}
function setPriceScaleMode(mode){
 if(!chart||!window.LightweightCharts)return false;
 const modes={normal:window.LightweightCharts.PriceScaleMode.Normal,log:window.LightweightCharts.PriceScaleMode.Logarithmic,percent:window.LightweightCharts.PriceScaleMode.Percentage,indexed:window.LightweightCharts.PriceScaleMode.IndexedTo100};
 if(!Object.prototype.hasOwnProperty.call(modes,mode))return false;
 chart.priceScale('right').applyOptions({mode:modes[mode]});
 try{localStorage.setItem('twoberich-price-scale-v1',JSON.stringify({mode,inverted:!!chart.priceScale('right').options().invertScale}));}catch(_){}
 return true;
}
function setPriceScaleInverted(value){
 if(!chart)return false;
 chart.priceScale('right').applyOptions({invertScale:!!value});
 try{const saved=JSON.parse(localStorage.getItem('twoberich-price-scale-v1')||'{}');localStorage.setItem('twoberich-price-scale-v1',JSON.stringify({...saved,inverted:!!value}));}catch(_){}
 return true;
}
function setPriceScaleAuto(value){
 if(!chart)return false;
 chart.priceScale('right').applyOptions({autoScale:!!value});
 if(value)fit();
 return true;
}
function getPriceScaleState(){
 if(!chart)return {mode:'normal',inverted:false,autoScale:true};
 const options=chart.priceScale('right').options();
 const api=window.LightweightCharts.PriceScaleMode;
 const mode=Object.keys({normal:0,log:1,percent:2,indexed:3}).find(key=>{
  const target={normal:api.Normal,log:api.Logarithmic,percent:api.Percentage,indexed:api.IndexedTo100}[key];
  return target===options.mode;
 })||'normal';
 return {mode,inverted:!!options.invertScale,autoScale:!!options.autoScale};
}
function setRangePreset(preset){
 if(!chart||!bars.length)return;
 if(preset==='ALL'){fit();return;}
 const last=bars[bars.length-1].time,first=bars[0].time;
 const now=new Date(last*1000);
 let from=last-86400;
 if(preset==='5D')from=last-5*86400;
 else if(preset==='1M')from=last-30*86400;
 else if(preset==='3M')from=last-90*86400;
 else if(preset==='6M')from=last-183*86400;
 else if(preset==='1Y')from=last-365*86400;
 else if(preset==='YTD')from=Date.UTC(now.getUTCFullYear(),0,1)/1000;
 from=Math.max(first,from);
 try{chart.timeScale().setVisibleRange({from,to:last});}catch(_){fit();}
 drawTradeBox();drawManualShortBox();notifyDrawingRenderer();
}
function fullscreen(){
 const target=$('chartCard');if(!target)return;
 if(document.fullscreenElement)document.exitFullscreen?.();else target.requestFullscreen?.();
}
function positionStatus(message,good=false){
 const el=$('shortPositionStatus');if(el){el.textContent=message;el.dataset.good=good?'1':'0';}
}
function positionInputs(){
 const read=id=>{const el=$(id);if(!el||el.value.trim()==='')return null;const n=Number(el.value);return Number.isFinite(n)?n:null};
 const readText=(id,fallback)=>{const value=$(id)?.value?.trim();return value?value.slice(0,36):fallback};
 return{
  side:$('positionDirection')?.value==='SHORT'?'SHORT':'LONG',
  entry:read('shortEntryPrice'),stop:read('shortStopPrice'),target:read('shortTargetPrice'),
  startOffset:read('shortStartOffset'),endOffset:read('shortEndOffset'),
  extension:$('shortProjectionStrip')?.checked===true,
  showRR:$('positionShowRR')?.checked!==false,
  labelFormat:$('positionLabelFormat')?.value||'full',
  entryLabel:readText('positionEntryLabel','Entry'),
  stopLabel:readText('positionStopLabel','Stop'),
  targetLabel:readText('positionTargetLabel','Target')
 };
}
function positionLevelsValid(p){
 return p.side==='LONG'
  ? p.stop<p.entry&&p.entry<p.target
  : p.stop>p.entry&&p.entry>p.target;
}
function updateShortPreview(){
 const p=positionInputs(),el=$('shortPositionRRPreview');
 if(!el)return;
 if(p.entry===null||p.stop===null||p.target===null){
  el.textContent='RR 1:—';positionStatus('Enter entry, stop-loss and take-profit prices.');return;
 }
 if(!positionLevelsValid(p)){
  el.textContent='Invalid '+p.side+' levels';
  positionStatus(p.side==='LONG'
   ? 'For a Long: stop must be below entry, and target must be above entry.'
   : 'For a Short: stop must be above entry, and target must be below entry.');
  return;
 }
 const risk=Math.abs(p.entry-p.stop),reward=Math.abs(p.target-p.entry),rr=reward/risk;
 el.textContent='RR 1:'+rr.toFixed(2);
 positionStatus(p.side+' levels valid · risk '+fmt(risk)+' · reward '+fmt(reward)+' · RR 1:'+rr.toFixed(2),true);
}
function formatPositionLabel(label,price,distance,format,entry){
 if(format==='hidden')return'';
 if(format==='name')return label;
 if(format==='price')return fmt(price);
 const percent=entry?Math.abs(distance/entry)*100:0;
 return label+' · '+fmt(price)+' · '+fmt(Math.abs(distance))+' ('+percent.toFixed(2)+'%)';
}
function drawManualShortBox(){
 const root=$('shortPositionLayer'),wrap=$('tvChart');
 if(!root)return;
 root.textContent='';
 const p=manualPosition;
 if(!chart||!candleSeries||!wrap||!bars.length||!p)return;
 const scale=chart.timeScale();
 const x1=scale.logicalToCoordinate(p.startIndex),x2=scale.logicalToCoordinate(p.endIndex);
 const entryY=candleSeries.priceToCoordinate(p.entry),stopY=candleSeries.priceToCoordinate(p.stop),targetY=candleSeries.priceToCoordinate(p.target);
 if(![x1,x2,entryY,stopY,targetY].every(Number.isFinite))return;
 const left=Math.min(x1,x2),right=Math.max(x1,x2),width=right-left,plotWidth=scale.width(),height=wrap.clientHeight;
 if(width<1||left>plotWidth||right<0)return;
 const clippedLeft=Math.max(0,left),clippedRight=Math.min(plotWidth,right),clippedWidth=Math.max(0,clippedRight-clippedLeft);
 if(clippedWidth<1)return;
 const make=(className,yA,yB,label)=>{
  const top=Math.max(0,Math.min(yA,yB)),bottom=Math.min(height,Math.max(yA,yB));
  if(bottom<0||top>height||bottom-top<1)return null;
  const el=document.createElement('div');el.className=className;
  el.style.left=clippedLeft+'px';el.style.width=clippedWidth+'px';el.style.top=top+'px';el.style.height=Math.max(1,bottom-top)+'px';
  if(label)el.textContent=label;
  root.appendChild(el);return el;
 };
 const risk=Math.abs(p.entry-p.stop),reward=Math.abs(p.target-p.entry),rr=reward/risk;
 const stopText=formatPositionLabel(p.stopLabel,p.stop,p.stop-p.entry,p.labelFormat,p.entry);
 const targetText=formatPositionLabel(p.targetLabel,p.target,p.target-p.entry,p.labelFormat,p.entry);
 const entryText=formatPositionLabel(p.entryLabel,p.entry,0,p.labelFormat,p.entry);
 make('short-stop-zone',stopY,entryY,stopText);
 make('short-target-zone',entryY,targetY,targetText);
 const entryLine=document.createElement('div');entryLine.className='short-entry-line';
 entryLine.style.left=clippedLeft+'px';entryLine.style.width=clippedWidth+'px';entryLine.style.top=Math.round(entryY)+'px';
 entryLine.textContent=(p.side==='LONG'?'LONG':'SHORT')+' '+entryText+(p.showRR?' · R/R 1:'+rr.toFixed(2):'');
 root.appendChild(entryLine);
 if(p.extension){
  const strip=document.createElement('div');strip.className='short-projection-strip';
  strip.style.left=Math.max(clippedLeft,clippedRight-12)+'px';strip.style.width=Math.min(12,clippedWidth)+'px';
  const targetTop=Math.max(0,Math.min(entryY,targetY)),targetBottom=Math.min(height,Math.max(entryY,targetY));
  strip.style.top=targetTop+'px';strip.style.height=Math.max(0,targetBottom-targetTop)+'px';
  root.appendChild(strip);
 }
}
function drawShortPosition(){
 if(!chart||!bars.length){positionStatus('Load a market chart first, then draw the position.');return;}
 const p=positionInputs();
 if([p.entry,p.stop,p.target,p.startOffset,p.endOffset].some(v=>v===null)){
  positionStatus('Complete entry, stop, target, start offset and end offset first.');return;
 }
 if(!positionLevelsValid(p)){
  positionStatus(p.side==='LONG'
   ? 'Invalid Long: SL must be below entry and TP above entry.'
   : 'Invalid Short: SL must be above entry and TP below entry.');return;
 }
 if(!Number.isInteger(p.startOffset)||!Number.isInteger(p.endOffset)||p.startOffset>=p.endOffset){
  positionStatus('Start/end offsets must be whole numbers, with the end offset greater than the start.');return;
 }
 const lastLogical=bars.length-1,startLogical=lastLogical+p.startOffset,endLogical=lastLogical+p.endOffset;
 if(startLogical<0){positionStatus('The start bar is older than the loaded candle history. Choose a smaller negative offset.');return;}
 const risk=Math.abs(p.entry-p.stop),reward=Math.abs(p.target-p.entry),rr=reward/risk;
 manualPosition={
  side:p.side,entry:p.entry,stop:p.stop,target:p.target,
  startOffset:p.startOffset,endOffset:p.endOffset,startIndex:startLogical,endIndex:endLogical,
  extension:p.extension,showRR:p.showRR,labelFormat:p.labelFormat,
  entryLabel:p.entryLabel,stopLabel:p.stopLabel,targetLabel:p.targetLabel,
  symbol:symbolLabel,timeframe
 };
 syncTradeBounds();
 const scale=chart.timeScale(),range=scale.getVisibleLogicalRange();
 const from=Math.min(range?.from??startLogical,startLogical-3);
 const to=Math.max(range?.to??endLogical,endLogical+4);
 scale.setVisibleLogicalRange({from,to});
 drawManualShortBox();
 positionStatus(p.side+' Position box drawn · RR 1:'+rr.toFixed(2)+' · editable labels and price levels',true);
}
function applyPositionDisplayOptions(){
 if(!manualPosition)return;
 const p=positionInputs();
 manualPosition.extension=p.extension;
 manualPosition.showRR=p.showRR;
 manualPosition.labelFormat=p.labelFormat;
 manualPosition.entryLabel=p.entryLabel;
 manualPosition.stopLabel=p.stopLabel;
 manualPosition.targetLabel=p.targetLabel;
 drawManualShortBox();
}
function clearManualShortPosition(){
 manualPosition=null;
 const root=$('shortPositionLayer');if(root)root.textContent='';
 syncTradeBounds();
 positionStatus('Manual Long / Short position box cleared.');
}
function wirePositionTools(){
 ['shortEntryPrice','shortStopPrice','shortTargetPrice'].forEach(id=>$(id)?.addEventListener('input',updateShortPreview));
 ['positionEntryLabel','positionStopLabel','positionTargetLabel','positionLabelFormat','positionShowRR','shortProjectionStrip'].forEach(id=>{
  const el=$(id);if(!el)return;
  el.addEventListener(el.type==='checkbox'||el.tagName==='SELECT'?'change':'input',applyPositionDisplayOptions);
 });
 $('positionDirection')?.addEventListener('change',updateShortPreview);
 $('drawShortPosition')?.addEventListener('click',drawShortPosition);
 $('clearShortPosition')?.addEventListener('click',clearManualShortPosition);
 updateShortPreview();
}
function wireControls(){
 document.querySelectorAll('[data-chart-type]').forEach(btn=>btn.addEventListener('click',()=>setType(btn.dataset.chartType)));
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.addEventListener('click',()=>setTimeframe(btn.dataset.chartTf)));
 $('toggleSma20')?.addEventListener('change',applyIndicators);
 $('toggleSma50')?.addEventListener('change',applyIndicators);
 $('fitChart')?.addEventListener('click',fit);
 $('fullscreenChart')?.addEventListener('click',fullscreen);
 wirePositionTools();
}
window.TWBChart={init:createChart,setBars,updateBar,setSignal,setStatus:setStatusFromFeed,setMeta,setType,setTimeframe,fit,setRange:setRangePreset,setPriceScaleMode,setPriceScaleInverted,setPriceScaleAuto,getPriceScaleState,getIndicatorSnapshot,setExternalIndicators,clearExternalIndicators,getDrawingContext,registerDrawingRenderer,drawPosition:drawShortPosition,drawShortPosition,clearPosition:clearManualShortPosition,clearShortPosition:clearManualShortPosition,setIndicator,getIndicatorState,setOscillator,getOscillator,saveSnapshot,exportCSV,startReplay,seekReplay,stepReplay,toggleReplay,pauseReplay,stopReplay,getReplayInfo:replayInfo};
document.addEventListener('DOMContentLoaded',()=>{
 wireControls();
 const chosen=$('timeframe')?.value||'M1';
 document.querySelectorAll('[data-chart-tf]').forEach(btn=>btn.classList.toggle('active',btn.dataset.chartTf===chosen));
 try{
  const scale=JSON.parse(localStorage.getItem('twoberich-price-scale-v1')||'null');
  if(scale&&typeof scale==='object'){
   setPriceScaleMode(scale.mode||'normal');
   setPriceScaleInverted(!!scale.inverted);
  }
 }catch(_){}
 try{
  const saved=JSON.parse(localStorage.getItem('twoberich-indicator-state-v1')||'{}');
  indicatorState={...indicatorState,...Object.fromEntries(Object.entries(saved).filter(([k,v])=>Object.prototype.hasOwnProperty.call(indicatorState,k)&&typeof v==='boolean'))};
 }catch(_){}
 if(window.LightweightCharts)createChart();
 else setStatus('Waiting for chart library…');
});
})();