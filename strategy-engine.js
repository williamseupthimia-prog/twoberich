/* TWOBERICH strategy engine: 25 deterministic rule modules; analysis-only, never sends orders. */
(() => {
'use strict';
const NAMES=[
'BOS continuation','CHoCH reversal','Liquidity sweep reversal','Equal highs/lows raid','Order-block retest',
'Fair value gap retest','Inverse FVG flip','Breaker-block retest','Mitigation-block return','Premium/discount POI reaction',
'OTE retracement','Displacement continuation','Inducement sweep + MSS','Power of Three (AMD)','ICT killzone displacement + MSS',
'Asian-range sweep & reclaim','Consequent Encroachment retest','Liquidity void creation','Unicorn model (OB + FVG)','Liquidity void retracement',
'Rejection-block retest','Judas swing reversal','Change in State of Delivery (CISD)','Balanced Price Range (BPR)','Higher-timeframe PD-array alignment'
];
const $=id=>document.getElementById(id),mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const body=c=>Math.abs(c.close-c.open),range=c=>Math.max(c.high-c.low,1e-12),bull=c=>c.close>c.open,bear=c=>c.close<c.open;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const highest=(cs,from,to,f='high')=>Math.max(...cs.slice(Math.max(0,from),to).map(c=>c[f]));
const lowest=(cs,from,to,f='low')=>Math.min(...cs.slice(Math.max(0,from),to).map(c=>c[f]));
function atr(cs,p=14){if(cs.length<p+1)return 0;const tr=[];for(let i=1;i<cs.length;i++){const c=cs[i],q=cs[i-1];tr.push(Math.max(c.high-c.low,Math.abs(c.high-q.close),Math.abs(c.low-q.close)))}return mean(tr.slice(-p))}
function resample(cs,f){const o=[];for(let i=0;i+f<=cs.length;i+=f){const g=cs.slice(i,i+f);o.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(x=>x.high)),low:Math.min(...g.map(x=>x.low)),close:g[g.length-1].close})}return o}
function evaluate(cs,ctx={}){
 if(!Array.isArray(cs)||cs.length<65)return{state:'warming',message:'Collecting at least 65 completed candles before analysis.',modules:NAMES.map(name=>({name,state:'WAIT'}))};
 const n=cs.length,c=cs[n-1],p=cs[n-2],cl=cs.map(x=>x.close),a=atr(cs),avgBody=mean(cs.slice(-24,-1).map(body));
 if(!a)return{state:'warming',message:'Waiting for sufficient volatility data.',modules:NAMES.map(name=>({name,state:'WAIT'}))};
 const structureUp=highest(cs,n-10,n-4)>highest(cs,n-16,n-10)&&lowest(cs,n-10,n-4)>lowest(cs,n-16,n-10),structureDown=highest(cs,n-10,n-4)<highest(cs,n-16,n-10)&&lowest(cs,n-10,n-4)<lowest(cs,n-16,n-10),trend=structureUp?'BUY':structureDown?'SELL':'FLAT';
 const hi20=highest(cs,n-21,n-1),lo20=lowest(cs,n-21,n-1),hi12=highest(cs,n-13,n-1),lo12=lowest(cs,n-13,n-1);
 const hi30=highest(cs,n-31,n-1),lo30=lowest(cs,n-31,n-1),mid=(hi30+lo30)/2;
 const hits=[];
 const add=(module,dir,strength,family,reason)=>hits.push({module,dir,strength,family,reason});
 // 01 — Break of structure
 if(c.close>hi20&&bull(c))add(1,'BUY',.82,'Structure','Closed above the previous 20-bar high.');
 if(c.close<lo20&&bear(c))add(1,'SELL',.82,'Structure','Closed below the previous 20-bar low.');
 // 02 — Change of character
 const down=mean(cl.slice(-20,-10))<mean(cl.slice(-30,-20)),up=mean(cl.slice(-20,-10))>mean(cl.slice(-30,-20));
 if(down&&c.close>highest(cs,n-8,n-1)&&bull(c))add(2,'BUY',.79,'Structure','Bullish character shift after a declining sequence.');
 if(up&&c.close<lowest(cs,n-8,n-1)&&bear(c))add(2,'SELL',.79,'Structure','Bearish character shift after a rising sequence.');
 // 03 — Liquidity sweep
 if(c.low<lo20&&c.close>lo20&&bull(c))add(3,'BUY',.87,'Liquidity','Swept prior lows and closed back above them.');
 if(c.high>hi20&&c.close<hi20&&bear(c))add(3,'SELL',.87,'Liquidity','Swept prior highs and closed back below them.');
 // 04 — Equal highs/lows pool sweep
 const tol=a*.16,prior=cs.slice(-25,-2),eqH=prior.some((x,j)=>prior.slice(j+1).some(y=>Math.abs(x.high-y.high)<tol)),eqL=prior.some((x,j)=>prior.slice(j+1).some(y=>Math.abs(x.low-y.low)<tol));
 if(eqL&&c.low<lo20&&c.close>lo20&&bull(c))add(4,'BUY',.83,'Liquidity','Equal-low liquidity pool was raided and reclaimed.');
 if(eqH&&c.high>hi20&&c.close<hi20&&bear(c))add(4,'SELL',.83,'Liquidity','Equal-high liquidity pool was raided and rejected.');
 // 05 — Order-block retest
 for(let k=n-8;k<n-3;k++){const x=cs[k],next=cs[k+1];if(bear(x)&&next.close>x.high+a*.2&&c.low<=x.high&&c.close>x.open&&bull(c)){add(5,'BUY',.80,'Institutional zone','Retest of the last bearish candle before bullish displacement.');break}if(bull(x)&&next.close<x.low-a*.2&&c.high>=x.low&&c.close<x.open&&bear(c)){add(5,'SELL',.80,'Institutional zone','Retest of the last bullish candle before bearish displacement.');break}}
 // 06 — Three-candle FVG retest
 const ga=cs[n-4],gc=cs[n-2];
 if(gc.low>ga.high&&c.low<=gc.low&&c.close>=ga.high&&bull(c))add(6,'BUY',.82,'Imbalance','Bullish fair-value gap was revisited and defended.');
 if(gc.high<ga.low&&c.high>=gc.high&&c.close<=ga.low&&bear(c))add(6,'SELL',.82,'Imbalance','Bearish fair-value gap was revisited and defended.');
 // 07 — Inverse FVG
 if(gc.low>ga.high&&p.close<ga.high&&c.high>=ga.high&&bear(c))add(7,'SELL',.81,'Imbalance','Bullish gap failed and now rejects price as resistance.');
 if(gc.high<ga.low&&p.close>ga.low&&c.low<=ga.low&&bull(c))add(7,'BUY',.81,'Imbalance','Bearish gap failed and now supports price.');
 // 08 — Breaker-block retest
 for(let k=n-14;k<n-5;k++){const x=cs[k];if(bear(x)&&cs.slice(k+1,n-1).some(z=>z.close<x.low)&&c.low<=x.low+a*.12&&c.close>x.low&&bull(c)){add(8,'BUY',.78,'Institutional zone','Invalidated bearish block reclaimed as a bullish breaker.');break}if(bull(x)&&cs.slice(k+1,n-1).some(z=>z.close>x.high)&&c.high>=x.high-a*.12&&c.close<x.high&&bear(c)){add(8,'SELL',.78,'Institutional zone','Invalidated bullish block rejected as a bearish breaker.');break}}
 // 09 — Mitigation return
 const displacement=cs.slice(-10,-2).findLast(x=>body(x)>avgBody*1.65);
 if(displacement&&bull(displacement)&&c.low<=displacement.open+a*.12&&c.close>displacement.open&&bull(c))add(9,'BUY',.76,'Institutional zone','Price mitigated bullish displacement origin and held.');
 if(displacement&&bear(displacement)&&c.high>=displacement.open-a*.12&&c.close<displacement.open&&bear(c))add(9,'SELL',.76,'Institutional zone','Price mitigated bearish displacement origin and held.');
 // 10 — Premium/discount position rejection
 if(c.close<mid&&c.low<=lo30+a*.25&&bull(c)&&c.close>c.low+range(c)*.65)add(10,'BUY',.75,'Range location','Discount-side rejection from lower dealing range.');
 if(c.close>mid&&c.high>=hi30-a*.25&&bear(c)&&c.close<c.low+range(c)*.35)add(10,'SELL',.75,'Range location','Premium-side rejection from upper dealing range.');
 // 11 — OTE retracement
 const legH=highest(cs,n-26,n-3),legL=lowest(cs,n-26,n-3),leg=legH-legL;
 if(leg>2*a&&c.close<legH-leg*.62&&c.close>legH-leg*.79&&bull(c)&&trend==='BUY')add(11,'BUY',.79,'Retracement','Bullish impulse retraced into the 62–79% retracement band.');
 if(leg>2*a&&c.close>legL+leg*.62&&c.close<legL+leg*.79&&bear(c)&&trend==='SELL')add(11,'SELL',.79,'Retracement','Bearish impulse retraced into the 62–79% retracement band.');
 // 12 — Displacement continuation
 if(body(c)>avgBody*1.8&&body(c)>a*.8&&bull(c)&&c.close>hi12)add(12,'BUY',.84,'Momentum','Bullish displacement closed beyond nearby structure.');
 if(body(c)>avgBody*1.8&&body(c)>a*.8&&bear(c)&&c.close<lo12)add(12,'SELL',.84,'Momentum','Bearish displacement closed beyond nearby structure.');
 // 13 — Inducement sweep then market structure shift
 if(cs[n-3].low<lowest(cs,n-12,n-4)&&c.close>highest(cs,n-5,n-1)&&bull(c))add(13,'BUY',.85,'Liquidity','Sell-side inducement sweep followed by bullish structure shift.');
 if(cs[n-3].high>highest(cs,n-12,n-4)&&c.close<lowest(cs,n-5,n-1)&&bear(c))add(13,'SELL',.85,'Liquidity','Buy-side inducement sweep followed by bearish structure shift.');
 // 14 — AMD-style range contraction and release
 const compression=mean(cs.slice(-18,-3).map(range))<mean(cs.slice(-55,-18).map(range))*.72;
 if(compression&&c.close>hi12&&bull(c))add(14,'BUY',.79,'Volatility regime','Compressed dealing range released upward.');
 if(compression&&c.close<lo12&&bear(c))add(14,'SELL',.79,'Volatility regime','Compressed dealing range released downward.');
 // 15 — ICT killzone displacement + MSS
 const localMinute=(ts,zone)=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ts*1000));const get=t=>Number(parts.find(p=>p.type===t)?.value||0);return get('hour')*60+get('minute')};
 const londonMinute=localMinute(c.time,'Europe/London'),newYorkMinute=localMinute(c.time,'America/New_York');
 const inKillzone=(londonMinute>=480&&londonMinute<630)||(newYorkMinute>=480&&newYorkMinute<630);
 if(inKillzone&&c.low<lo12&&c.close>lo12&&bull(c)&&body(c)>avgBody*1.25)add(15,'BUY',.84,'Session','Killzone sell-side raid reclaimed with bullish displacement.');
 if(inKillzone&&c.high>hi12&&c.close<hi12&&bear(c)&&body(c)>avgBody*1.25)add(15,'SELL',.84,'Session','Killzone buy-side raid rejected with bearish displacement.')
 // 16 — Asian-session range sweep/reclaim (FX and gold)
 if(/eur|xau|gold/i.test(ctx.symbol||'')){const asia=cs.filter(x=>{const h=new Date(x.time*1000).getUTCHours();return h>=0&&h<7}),hour=new Date(c.time*1000).getUTCHours();if(asia.length>5&&hour>=7&&hour<16){const ah=Math.max(...asia.map(x=>x.high)),al=Math.min(...asia.map(x=>x.low));if(c.low<al&&c.close>al&&bull(c))add(16,'BUY',.81,'Session','Asian-session low swept and reclaimed.');if(c.high>ah&&c.close<ah&&bear(c))add(16,'SELL',.81,'Session','Asian-session high swept and reclaimed.')}}
 // 17 — Consequent Encroachment (50% imbalance retest)
 const ceA=cs[n-5],ceC=cs[n-3];
 if(ceC.low>ceA.high){const ce=(ceC.low+ceA.high)/2;if(c.low<=ce&&c.close>ce&&bull(c))add(17,'BUY',.82,'Imbalance','Bullish FVG consequent-encroachment midpoint reclaimed.')}
 if(ceC.high<ceA.low){const ce=(ceC.high+ceA.low)/2;if(c.high>=ce&&c.close<ce&&bear(c))add(17,'SELL',.82,'Imbalance','Bearish FVG consequent-encroachment midpoint rejected.')}
 // 18 — Liquidity void creation through displacement inefficiency
 if(p.low>cs[n-3].high&&bull(p)&&bull(c)&&body(p)>avgBody*1.5&&c.close>p.close)add(18,'BUY',.84,'Displacement','Bullish displacement left a price void and continued.');
 if(p.high<cs[n-3].low&&bear(p)&&bear(c)&&body(p)>avgBody*1.5&&c.close<p.close)add(18,'SELL',.84,'Displacement','Bearish displacement left a price void and continued.')
 // 19 — Unicorn model: order block and FVG confluence
 const obBuy=hits.some(x=>x.module===5&&x.dir==='BUY'),fvgBuy=hits.some(x=>x.module===6&&x.dir==='BUY');
 const obSell=hits.some(x=>x.module===5&&x.dir==='SELL'),fvgSell=hits.some(x=>x.module===6&&x.dir==='SELL');
 if(obBuy&&fvgBuy)add(19,'BUY',.90,'ICT model','Order block and fair-value gap overlap in a bullish Unicorn setup.');
 if(obSell&&fvgSell)add(19,'SELL',.90,'ICT model','Order block and fair-value gap overlap in a bearish Unicorn setup.');
 // 20 — Liquidity void retracement: pullback into displacement candle body
 const voidBars=cs.slice(-10,-2).filter(x=>body(x)>avgBody*1.8&&range(x)>a*1.15);
 const voidBar=voidBars.at(-1);
 if(voidBar&&bull(voidBar)){const vm=(voidBar.open+voidBar.close)/2;if(c.low<=vm&&c.close>vm&&bull(c))add(20,'BUY',.81,'Displacement','Price retraced into the midpoint of a bullish displacement void and held.')}
 if(voidBar&&bear(voidBar)){const vm=(voidBar.open+voidBar.close)/2;if(c.high>=vm&&c.close<vm&&bear(c))add(20,'SELL',.81,'Displacement','Price retraced into the midpoint of a bearish displacement void and held.')}
 // 21 — Rejection-block retest
 const wickCandidates=cs.slice(-10,-1);
 const bullReject=wickCandidates.findLast(x=>(Math.min(x.open,x.close)-x.low)>body(x)*2.1&&bull(x));
 const bearReject=wickCandidates.findLast(x=>(x.high-Math.max(x.open,x.close))>body(x)*2.1&&bear(x));
 if(bullReject&&c.low<=bullReject.high&&c.close>bullReject.open&&bull(c))add(21,'BUY',.80,'Institutional zone','Bullish rejection-block wick zone retested and defended.');
 if(bearReject&&c.high>=bearReject.low&&c.close<bearReject.open&&bear(c))add(21,'SELL',.80,'Institutional zone','Bearish rejection-block wick zone retested and defended.')
 // 22 — Judas swing: session fakeout and reversal
 const judasWindow=(londonMinute>=480&&londonMinute<540)||(newYorkMinute>=480&&newYorkMinute<570);
 if(judasWindow&&c.low<lo20&&c.close>lo20&&bull(c))add(22,'BUY',.83,'Session','Judas-style downside manipulation reversed during a killzone.');
 if(judasWindow&&c.high>hi20&&c.close<hi20&&bear(c))add(22,'SELL',.83,'Session','Judas-style upside manipulation reversed during a killzone.')
 // 23 — Change in State of Delivery (CISD)
 const lastBear=cs.slice(-8,-1).findLast(bear),lastBull=cs.slice(-8,-1).findLast(bull);
 if(lastBear&&bull(c)&&c.close>lastBear.open&&c.close>highest(cs,n-5,n-1))add(23,'BUY',.84,'Structure','Bullish delivery shift closed through the last bearish candle open and internal highs.');
 if(lastBull&&bear(c)&&c.close<lastBull.open&&c.close<lowest(cs,n-5,n-1))add(23,'SELL',.84,'Structure','Bearish delivery shift closed through the last bullish candle open and internal lows.')
 // 24 — Balanced Price Range (overlapping opposing imbalances)
 const bullGaps=[],bearGaps=[];
 for(let j=Math.max(0,n-24);j<n-4;j++){const left=cs[j],right=cs[j+2];if(right.low>left.high)bullGaps.push([left.high,right.low]);if(right.high<left.low)bearGaps.push([right.high,left.low])}
 let bprDone=false;
 for(const bg of bullGaps){for(const sg of bearGaps){const bottom=Math.max(bg[0],sg[0]),top=Math.min(bg[1],sg[1]);if(bottom<=top){const center=(bottom+top)/2;if(c.low<=top&&c.close>center&&bull(c)){add(24,'BUY',.83,'Imbalance','Bullish response from a balanced price range overlap.');bprDone=true;break}if(c.high>=bottom&&c.close<center&&bear(c)){add(24,'SELL',.83,'Imbalance','Bearish response from a balanced price range overlap.');bprDone=true;break}}}if(bprDone)break}
 // 25 — Higher-timeframe PD-array alignment
 const higher=resample(cs,5);
 if(higher.length>=24){const hA=higher[higher.length-3],hC=higher[higher.length-1];
  if(hC.low>hA.high){const hMid=(hC.low+hA.high)/2;if(c.low<=hMid&&c.close>hMid&&bull(c))add(25,'BUY',.86,'Multi-horizon','Higher-timeframe bullish imbalance midpoint aligned with lower-timeframe reclaim.')}
  if(hC.high<hA.low){const hMid=(hC.high+hA.low)/2;if(c.high>=hMid&&c.close<hMid&&bear(c))add(25,'SELL',.86,'Multi-horizon','Higher-timeframe bearish imbalance midpoint aligned with lower-timeframe rejection.')}
 }
 const profile=ctx.profile||'Adaptive confluence';
 const allowed=profile==='Structure + liquidity'?['Structure','Liquidity','Institutional zone','Imbalance','Range location','Retracement','ICT model','Session']:
 profile==='Trend + momentum'?['Structure','Momentum','Displacement','Multi-horizon','Session','ICT model']:
 profile==='Range / mean reversion'?['Liquidity','Institutional zone','Imbalance','Range location','Retracement','Session','ICT model']:null;
 const activeHits=allowed?hits.filter(x=>allowed.includes(x.family)):hits;
 const buys=activeHits.filter(x=>x.dir==='BUY'),sells=activeHits.filter(x=>x.dir==='SELL'),side=buys.length>=sells.length?'BUY':'SELL',chosen=side==='BUY'?buys:sells,opposite=side==='BUY'?sells:buys;
 const families=new Set(chosen.map(x=>x.family)),avg=mean(chosen.map(x=>x.strength)),agree=chosen.length/Math.max(1,chosen.length+opposite.length),rawScore=Math.round(avg*50+agree*20+Math.min(chosen.length/4,1)*30),score=chosen.length<3||families.size<2||chosen.length<=opposite.length?Math.min(rawScore,74):rawScore;
 const qualified=chosen.length>=3&&families.size>=2&&score>=76&&chosen.length>opposite.length;
 const entry=c.close,buffer=a*.15,low=lowest(cs,n-8,n),high=highest(cs,n-8,n);
 const risk=side==='BUY'?clamp(Math.max(entry-low+buffer,a*1.15),a*1.15,a*2.6):clamp(Math.max(high-entry+buffer,a*1.15),a*1.15,a*2.6);
 const sl=side==='BUY'?entry-risk:entry+risk,tp1=side==='BUY'?entry+risk*1.5:entry-risk*1.5,tp2=side==='BUY'?entry+risk*2.5:entry-risk*2.5;
 const modules=NAMES.map((name,i)=>{const h=activeHits.find(x=>x.module===i+1);return{name,state:h?h.dir:'IDLE',reason:h?h.reason:'No qualifying condition in this profile on this closed candle.',family:h?h.family:''}});
 return{state:qualified?'QUALIFIED':'NO TRADE',side:qualified?side:'NONE',score,confirmations:chosen.length,opposition:opposite.length,families:[...families],entry:qualified?entry:null,sl:qualified?sl:null,tp1:qualified?tp1:null,tp2:qualified?tp2:null,atr:a,price:c.close,barTime:c.time,signals:chosen,opposing:opposite,modules,message:qualified?side+' candidate met the confluence threshold.': 'Only '+chosen.length+' aligned confirmations across '+families.size+' families; the engine is waiting for stronger agreement.'};
}
function fmt(v){if(!Number.isFinite(v))return'—';return v.toFixed(8).replace(/0+$/,'').replace(/\.$/,'')}
function render(r,meta={}){
 const box=$('scanResult');if(!box)return;
 if(r.state==='warming'){box.innerHTML='<strong>Collecting candle history</strong>'+r.message;renderMatrix(r.modules||[]);return}
 if(r.state==='QUALIFIED'){
  box.innerHTML='<strong style="color:#49d6a3">'+r.side+' · QUALIFIED CANDIDATE · '+r.score+'/100</strong>'+
  '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:12px;text-align:left">'+
  '<div><small>ENTRY · CLOSED CANDLE</small><div>'+fmt(r.entry)+'</div></div><div><small>STOP LOSS</small><div>'+fmt(r.sl)+'</div></div>'+
  '<div><small>TAKE PROFIT 1 · 1.5R</small><div>'+fmt(r.tp1)+'</div></div><div><small>TAKE PROFIT 2 · 2.5R</small><div>'+fmt(r.tp2)+'</div></div></div>'+
  '<p style="margin:10px 0 0">'+r.message+'</p><p style="font-size:11px;color:#8fa5bb">Votes: '+r.confirmations+' · Families: '+r.families.join(', ')+' · ATR: '+fmt(r.atr)+'</p>';
 }else{
  box.innerHTML='<strong>NO TRADE · '+r.score+'/100 confluence</strong>'+r.message+'<p style="font-size:11px;color:#8fa5bb;margin:7px 0 0">Price: '+fmt(r.price)+' · Aligned votes: '+r.confirmations+' · Opposing: '+r.opposition+'</p>';
 }
 $('qualified').textContent=r.state==='QUALIFIED'?'1':'0';renderMatrix(r.modules||[]);saveHistory(r,meta);
}
function renderMatrix(mods){const root=$('strategyMatrix');if(!root)return;root.innerHTML=(mods.length?mods:NAMES.map(name=>({name,state:'WAIT'})).map(x=>x)).map((m,j)=>'<div style="display:flex;justify-content:space-between;gap:8px;padding:7px 9px;border-bottom:1px solid #20364c;font-size:11px"><span>'+String(j+1).padStart(2,'0')+'. '+m.name+'</span><span style="color:'+(m.state==='BUY'?'#49d6a3':m.state==='SELL'?'#ff7185':'#8fa5bb')+'">'+m.state+'</span></div>').join('')}
function saveHistory(r,meta){
 if(!r.barTime||r.barTime===window.__twbLastBar)return;window.__twbLastBar=r.barTime;if(r.state!=='QUALIFIED')return;
 try{const key='twoberich-signals-v1',arr=JSON.parse(localStorage.getItem(key)||'[]');arr.unshift({time:new Date(r.barTime*1000).toISOString(),symbol:meta.symbol||'',timeframe:meta.timeframe||'',side:r.side,score:r.score,entry:r.entry,sl:r.sl,tp1:r.tp1,tp2:r.tp2,confirmations:r.confirmations,why:r.signals.map(x=>x.reason)});localStorage.setItem(key,JSON.stringify(arr.slice(0,50)));renderHistory(arr);if('Notification'in window&&Notification.permission==='granted')new Notification('TWOBERICH '+r.side+' candidate',{body:(meta.symbol||'Market')+' · '+r.score+'/100 · Entry '+fmt(r.entry)})}catch(e){console.warn('Could not save signal history',e)}
}
function renderHistory(arr){const root=$('signalLog');if(!root)return;root.innerHTML=arr.slice(0,12).map(x=>'<div style="padding:8px 0;border-bottom:1px solid #20364c;font-size:11px"><b style="color:'+(x.side==='BUY'?'#49d6a3':'#ff7185')+'">'+x.side+' '+x.symbol+'</b> · '+x.score+'/100<br>'+new Date(x.time).toLocaleString()+' · '+x.timeframe+' · Entry '+fmt(x.entry)+'</div>').join('')||'<strong>No qualified signals yet</strong>'}

function backtest(allCandles,ctx={},options={}){
 const cleaned=(allCandles||[]).filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.open)&&Number.isFinite(x.high)&&Number.isFinite(x.low)&&Number.isFinite(x.close)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)&&x.high>=x.low).slice().sort((a,b)=>a.time-b.time);
 const cs=cleaned.filter((x,i)=>i===0||x.time!==cleaned[i-1].time);
 if(cs.length<100)return{error:'At least 100 valid, unique historical candles are required; received '+cs.length+'.',rows:[],candleCount:cs.length};
 const hold=clamp(Math.floor(options.maxHoldBars||48),5,200),costR=clamp(Number(options.costR)||0,0,5),warmup=65,split=Math.floor(cs.length*.7);
 const ledgers=Array.from({length:26},()=>[]),nextFree=Array(26).fill(warmup);
 function simulate(i,side){
  const hist=cs.slice(0,i+1),n=hist.length,a=atr(hist),c=hist[n-1],next=cs[i+1];
  if(!next||!a)return null;
  const lo=lowest(hist,n-8,n),hi=highest(hist,n-8,n),buffer=a*.15;
  const risk=side==='BUY'?clamp(Math.max(c.close-lo+buffer,a*1.15),a*1.15,a*2.6):clamp(Math.max(hi-c.close+buffer,a*1.15),a*1.15,a*2.6);
  const entry=next.open,sl=side==='BUY'?entry-risk:entry+risk;
  const tp1=side==='BUY'?entry+1.5*risk:entry-1.5*risk,tp2=side==='BUY'?entry+2.5*risk:entry-2.5*risk;
  const last=Math.min(cs.length-1,i+hold);let partial=false,reason='TIMEOUT',r=0,exit=i+1;
  for(let j=i+1;j<=last;j++){
   exit=j;const b=cs[j],stop=side==='BUY'?b.low<=sl:b.high>=sl;
   const one=side==='BUY'?b.high>=tp1:b.low<=tp1;
   const two=side==='BUY'?b.high>=tp2:b.low<=tp2;
   // If a candle contains both stop and target, pessimistically assume stop first.
   if(stop){reason=partial?'SL_AFTER_TP1':'SL';r=partial?.25:-1;break}
   if(!partial&&one){partial=true;continue}
   if(partial&&two){reason='TP2';r=2;break}
  }
  if(reason==='TIMEOUT'){
   const b=cs[exit],exitR=side==='BUY'?(b.close-entry)/risk:(entry-b.close)/risk;
   r=partial?.75+.5*clamp(exitR,-1,2.5):clamp(exitR,-1,2.5);
  }
  return{signalIndex:i,signalTime:c.time,entryTime:next.time,exitTime:cs[exit].time,side,entry,sl,tp1,tp2,risk,r,reason,tp1Hit:partial,tp2Hit:reason==='TP2'};
 }
 for(let i=warmup;i<cs.length-1;i++){
  const result=evaluate(cs.slice(0,i+1),{...ctx,profile:'Adaptive confluence'});
  const votes=result.modules||[];
  for(let k=0;k<25;k++){
   const vote=votes[k];
   if((vote.state==='BUY'||vote.state==='SELL')&&i>=nextFree[k]){
    const t=simulate(i,vote.state);
    if(t){ledgers[k].push(t);const idx=cs.findIndex(x=>x.time>t.exitTime);nextFree[k]=idx<0?cs.length:idx}
   }
  }
  if(result.state==='QUALIFIED'&&i>=nextFree[25]){
   const t=simulate(i,result.side);
   if(t){ledgers[25].push(t);const idx=cs.findIndex(x=>x.time>t.exitTime);nextFree[25]=idx<0?cs.length:idx}
  }
 }
 function stats(trades,start=0){
  const list=trades.filter(t=>t.signalIndex>=start),adjusted=list.map(t=>t.r-costR);
  const wins=adjusted.filter(x=>x>0),losses=adjusted.filter(x=>x<0);
  const net=adjusted.reduce((s,x)=>s+x,0),gross=list.reduce((s,t)=>s+t.r,0);
  const grossWin=wins.reduce((s,x)=>s+x,0),grossLoss=Math.abs(losses.reduce((s,x)=>s+x,0));
  let equity=0,peak=0,dd=0;
  for(const x of adjusted){equity+=x;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity)}
  return{trades:list.length,wins:wins.length,losses:losses.length,winRate:list.length?100*wins.length/list.length:0,
   grossNetR:gross,netR:net,costR:list.length*costR,avgR:list.length?net/list.length:0,
   profitFactor:grossLoss?grossWin/grossLoss:grossWin?null:0,maxDrawdownR:dd,
   tp1Hits:list.filter(t=>t.tp1Hit).length,tp2Hits:list.filter(t=>t.tp2Hit).length,
   stopHits:list.filter(t=>t.reason==='SL').length,stopAfterTp1:list.filter(t=>t.reason==='SL_AFTER_TP1').length,
   timeouts:list.filter(t=>t.reason==='TIMEOUT').length};
 }
 const rows=NAMES.map((name,k)=>({name,all:stats(ledgers[k]),outOfSample:stats(ledgers[k],split)}));
 rows.push({name:'COMBINED · 25-strategy confluence',all:stats(ledgers[25]),outOfSample:stats(ledgers[25],split)});
 rows.sort((a,b)=>b.outOfSample.netR-a.outOfSample.netR);
 const interval=({M1:60,M5:300,M15:900,H1:3600,H4:14400})[ctx.timeframe]||60;
 const gapCount=cs.slice(1).filter((x,i)=>x.time-cs[i].time>interval*1.5).length;
 return{rows,candleCount:cs.length,firstTime:cs[0].time,lastTime:cs.at(-1).time,splitIndex:split,gapCount,
  outOfSampleStartsAt:cs[split]?.time||null,holdBars:hold,
  costRPerTrade:costR,
  assumptions:'Signals use completed candles; entry is next candle open. Simulation closes 50% at TP1 (1.5R) and 50% at TP2 (2.5R), without assuming a break-even stop. When stop and target occur inside one candle, stop is assumed first. Net R deducts '+costR+'R per round trip; this is a user-supplied estimate, not a measured historical spread.',
  methodology:'Walk-forward: each evaluation uses only candles available at that signal. The first 70% of history is in-sample; the final 30% is reported separately as out-of-sample. Each strategy has its own non-overlapping trade ledger.'};
}
function renderBacktest(report,meta={}){
 const root=$('backtestResults');if(!root)return;
 if(report.error){root.textContent=report.error;return}
 const pct=x=>Number(x||0).toFixed(1)+'%',fmtR=x=>Number(x||0).toFixed(2);
 const safe=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 root.innerHTML='<div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;color:#8fa5bb;font-size:11px"><span>'+safe(meta.symbol||'Selected asset')+'</span><span>'+safe(meta.timeframe||'')+'</span><span>'+report.candleCount+' candles</span><span>History: '+(report.firstTime?new Date(report.firstTime*1000).toLocaleString():'—')+' → '+(report.lastTime?new Date(report.lastTime*1000).toLocaleString():'—')+'</span><span>'+report.gapCount+' time gaps</span><span>Cost input: '+Number(report.costRPerTrade||0).toFixed(2)+'R/trade</span><span>OOS begins '+(report.outOfSampleStartsAt?new Date(report.outOfSampleStartsAt*1000).toLocaleString():'—')+'</span><span>Max hold '+report.holdBars+' bars</span></div>'+
 '<div style="overflow-x:auto"><table style="width:100%;min-width:920px;border-collapse:collapse;font-size:11px"><thead><tr style="text-align:left;color:#8fa5bb"><th>Strategy</th><th>Trades</th><th>Win %</th><th>Gross R</th><th>Net R</th><th>Avg R</th><th>PF</th><th>Max DD</th><th>OOS trades</th><th>OOS win %</th><th>OOS Net R</th></tr></thead><tbody>'+
 report.rows.map(x=>'<tr style="border-top:1px solid #20364c"><td style="padding:8px">'+safe(x.name)+'</td><td>'+x.all.trades+'</td><td>'+pct(x.all.winRate)+'</td><td>'+fmtR(x.all.grossNetR)+'</td><td style="color:'+(x.all.netR>=0?'#49d6a3':'#ff7185')+'">'+fmtR(x.all.netR)+'</td><td>'+fmtR(x.all.avgR)+'</td><td>'+(x.all.profitFactor===null?'∞':fmtR(x.all.profitFactor))+'</td><td>'+fmtR(x.all.maxDrawdownR)+'</td><td>'+x.outOfSample.trades+'</td><td>'+pct(x.outOfSample.winRate)+'</td><td style="color:'+(x.outOfSample.netR>=0?'#49d6a3':'#ff7185')+'">'+fmtR(x.outOfSample.netR)+'</td></tr>').join('')+
 '</tbody></table></div><p style="font-size:11px;color:#8fa5bb;margin-top:12px">'+safe(report.methodology)+'</p><p style="font-size:11px;color:#8fa5bb">'+safe(report.assumptions)+'</p><p style="font-size:11px;color:#f4c96b">Do not rank a strategy as reliable on a small sample. Require at least 30 out-of-sample trades, positive net R, acceptable drawdown and realistic costs before considering it for live use.</p>';
}
window.TWOBERICH_ENGINE={evaluate,render,backtest,renderBacktest,names:NAMES,formatPrice:fmt,drawHistory(){try{renderHistory(JSON.parse(localStorage.getItem('twoberich-signals-v1')||'[]'))}catch(_){}}};
renderMatrix(NAMES.map(name=>({name,state:'WAIT'})));
})();