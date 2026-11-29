/* TWOBERICH strategy engine: 25 deterministic rule modules; analysis-only, never sends orders. */
(() => {
'use strict';
const NAMES=[
'BOS continuation','CHoCH reversal','Liquidity sweep reversal','Equal highs/lows sweep','Order-block retest',
'Fair value gap retest','Inverse FVG flip','Breaker-block retest','Mitigation-block return','Premium/discount rejection',
'OTE retracement','Displacement continuation','Inducement sweep + MSS','AMD compression release','Opening-range breakout',
'Asian-range sweep & reclaim','Volatility squeeze expansion','ATR expansion breakout','Trend pullback reclaim','Three-bar momentum impulse',
'Swing-zone wick rejection','Failed breakout reversal','Adaptive channel breakout','RSI divergence','Multi-horizon trend alignment'
];
const $=id=>document.getElementById(id),mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const body=c=>Math.abs(c.close-c.open),range=c=>Math.max(c.high-c.low,1e-12),bull=c=>c.close>c.open,bear=c=>c.close<c.open;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const highest=(cs,from,to,f='high')=>Math.max(...cs.slice(Math.max(0,from),to).map(c=>c[f]));
const lowest=(cs,from,to,f='low')=>Math.min(...cs.slice(Math.max(0,from),to).map(c=>c[f]));
function ema(a,p){if(a.length<p)return[];const k=2/(p+1);let v=mean(a.slice(0,p)),o=Array(p-1).fill(null);o.push(v);for(let i=p;i<a.length;i++){v=a[i]*k+v*(1-k);o.push(v)}return o}
function atr(cs,p=14){if(cs.length<p+1)return 0;const tr=[];for(let i=1;i<cs.length;i++){const c=cs[i],q=cs[i-1];tr.push(Math.max(c.high-c.low,Math.abs(c.high-q.close),Math.abs(c.low-q.close)))}return mean(tr.slice(-p))}
function rsi(a,p=14){if(a.length<p+1)return[];let g=0,l=0;for(let i=1;i<=p;i++){const d=a[i]-a[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}let ag=g/p,al=l/p,o=Array(p).fill(null);o.push(al===0?100:100-100/(1+ag/al));for(let i=p+1;i<a.length;i++){const d=a[i]-a[i-1];ag=(ag*(p-1)+Math.max(d,0))/p;al=(al*(p-1)+Math.max(-d,0))/p;o.push(al===0?100:100-100/(1+ag/al))}return o}
function resample(cs,f){const o=[];for(let i=0;i+f<=cs.length;i+=f){const g=cs.slice(i,i+f);o.push({time:g[0].time,open:g[0].open,high:Math.max(...g.map(x=>x.high)),low:Math.min(...g.map(x=>x.low)),close:g[g.length-1].close})}return o}
function evaluate(cs,ctx={}){
 if(!Array.isArray(cs)||cs.length<65)return{state:'warming',message:'Collecting at least 65 completed candles before analysis.',modules:NAMES.map(name=>({name,state:'WAIT'}))};
 const n=cs.length,c=cs[n-1],p=cs[n-2],cl=cs.map(x=>x.close),a=atr(cs),avgBody=mean(cs.slice(-24,-1).map(body));
 if(!a)return{state:'warming',message:'Waiting for sufficient volatility data.',modules:NAMES.map(name=>({name,state:'WAIT'}))};
 const e9=ema(cl,9),e21=ema(cl,21),e50=ema(cl,50),r=rsi(cl),trend=e21.at(-1)>e50.at(-1)&&e21.at(-1)>e21.at(-5)?'BUY':e21.at(-1)<e50.at(-1)&&e21.at(-1)<e21.at(-5)?'SELL':'FLAT';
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
 // 15 — Current local-day opening range escape
 const day=x=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kampala',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x.time*1000));
 const today=day(c),db=cs.filter(x=>day(x)===today),opening=db.slice(0,Math.max(3,Math.ceil(db.length*.2)));
 if(db.length>=8&&opening.length>=3){const oh=Math.max(...opening.map(x=>x.high)),ol=Math.min(...opening.map(x=>x.low));if(c.close>oh&&bull(c))add(15,'BUY',.78,'Session','Kampala trading-day opening range broke upward.');if(c.close<ol&&bear(c))add(15,'SELL',.78,'Session','Kampala trading-day opening range broke downward.')}
 // 16 — Asian-session range sweep/reclaim (FX and gold)
 if(/eur|xau|gold/i.test(ctx.symbol||'')){const asia=cs.filter(x=>{const h=new Date(x.time*1000).getUTCHours();return h>=0&&h<7}),hour=new Date(c.time*1000).getUTCHours();if(asia.length>5&&hour>=7&&hour<16){const ah=Math.max(...asia.map(x=>x.high)),al=Math.min(...asia.map(x=>x.low));if(c.low<al&&c.close>al&&bull(c))add(16,'BUY',.81,'Session','Asian-session low swept and reclaimed.');if(c.high>ah&&c.close<ah&&bear(c))add(16,'SELL',.81,'Session','Asian-session high swept and reclaimed.')}}
 // 17 — Volatility squeeze expansion
 const widths=[];for(let j=n-22;j<n-2;j++){const q=cl.slice(j-19,j+1),m=mean(q),sd=Math.sqrt(mean(q.map(v=>(v-m)**2)));widths.push(sd*4)}
 const m20=mean(cl.slice(-20,-1)),sd20=Math.sqrt(mean(cl.slice(-20,-1).map(v=>(v-m20)**2))),squeeze=widths.length>5&&sd20*4<mean(widths)*.72;
 if(squeeze&&c.close>m20+sd20*2&&bull(c))add(17,'BUY',.81,'Volatility regime','Low-width squeeze expanded above the upper band.');
 if(squeeze&&c.close<m20-sd20*2&&bear(c))add(17,'SELL',.81,'Volatility regime','Low-width squeeze expanded below the lower band.');
 // 18 — ATR expansion breakout
 if(range(c)>a*1.45&&c.close>hi20&&bull(c))add(18,'BUY',.83,'Volatility regime','True range expanded beyond prior high by 1.45 ATR.');
 if(range(c)>a*1.45&&c.close<lo20&&bear(c))add(18,'SELL',.83,'Volatility regime','True range expanded beyond prior low by 1.45 ATR.');
 // 19 — Trend pullback reclaim
 if(trend==='BUY'&&p.close<e21.at(-2)&&c.close>e21.at(-1)&&bull(c))add(19,'BUY',.78,'Trend','Uptrend reclaimed its adaptive mean after pullback.');
 if(trend==='SELL'&&p.close>e21.at(-2)&&c.close<e21.at(-1)&&bear(c))add(19,'SELL',.78,'Trend','Downtrend reclaimed its adaptive mean after pullback.');
 // 20 — Three-bar momentum impulse
 if(cs.slice(-3).every(bull)&&cs.slice(-3).reduce((s,x)=>s+body(x),0)>a*1.8)add(20,'BUY',.77,'Momentum','Three bullish closes formed an impulse greater than 1.8 ATR.');
 if(cs.slice(-3).every(bear)&&cs.slice(-3).reduce((s,x)=>s+body(x),0)>a*1.8)add(20,'SELL',.77,'Momentum','Three bearish closes formed an impulse greater than 1.8 ATR.');
 // 21 — Swing-zone wick rejection
 const lower=Math.min(c.open,c.close)-c.low,upper=c.high-Math.max(c.open,c.close);
 if(c.low<=lo30+a*.18&&lower>body(c)*1.7&&bull(c))add(21,'BUY',.79,'Price rejection','Long lower wick rejected a recent swing-low zone.');
 if(c.high>=hi30-a*.18&&upper>body(c)*1.7&&bear(c))add(21,'SELL',.79,'Price rejection','Long upper wick rejected a recent swing-high zone.');
 // 22 — Failed breakout
 const ph=highest(cs,n-9,n-2),pl=lowest(cs,n-9,n-2);
 if(p.high>ph&&c.close<ph&&bear(c))add(22,'SELL',.82,'Failed auction','Upside breakout failed and price closed back inside range.');
 if(p.low<pl&&c.close>pl&&bull(c))add(22,'BUY',.82,'Failed auction','Downside breakout failed and price closed back inside range.');
 // 23 — Volatility-normalised adaptive channel
 const relAtr=a/Math.max(mean(cs.slice(-30).map(x=>x.close)),1e-9);
 if(c.close>hi20+a*.08&&bull(c)&&relAtr<.02)add(23,'BUY',.79,'Channel','Upper channel break exceeded a volatility-scaled buffer.');
 if(c.close<lo20-a*.08&&bear(c)&&relAtr<.02)add(23,'SELL',.79,'Channel','Lower channel break exceeded a volatility-scaled buffer.');
 // 24 — RSI divergence
 const rp=r.slice(-12,-2).filter(Number.isFinite),rv=r.at(-1);
 if(rp.length&&c.low<lowest(cs,n-12,n-2)&&rv>Math.min(...rp)+4&&rv<48&&bull(c))add(24,'BUY',.78,'Momentum divergence','Price lower low accompanied by higher RSI low.');
 if(rp.length&&c.high>highest(cs,n-12,n-2)&&rv<Math.max(...rp)-4&&rv>52&&bear(c))add(24,'SELL',.78,'Momentum divergence','Price higher high accompanied by lower RSI high.');
 // 25 — Multi-horizon trend alignment from 5-bar aggregated candles
 const higher=resample(cs,5),hc=higher.map(x=>x.close),he8=ema(hc,8),he21=ema(hc,21);
 if(he8.length&&he8.at(-1)>he21.at(-1)&&e9.at(-1)>e21.at(-1)&&e21.at(-1)>e50.at(-1))add(25,'BUY',.83,'Multi-horizon','Aggregated higher horizon and base trend both point upward.');
 if(he8.length&&he8.at(-1)<he21.at(-1)&&e9.at(-1)<e21.at(-1)&&e21.at(-1)<e50.at(-1))add(25,'SELL',.83,'Multi-horizon','Aggregated higher horizon and base trend both point downward.');

 const profile=ctx.profile||'Adaptive confluence';
 const allowed=profile==='Structure + liquidity'?['Structure','Liquidity','Institutional zone','Imbalance','Range location','Retracement','Price rejection','Failed auction']:
 profile==='Trend + momentum'?['Trend','Momentum','Volatility regime','Multi-horizon','Channel','Momentum divergence']:
 profile==='Range / mean reversion'?['Liquidity','Institutional zone','Imbalance','Range location','Retracement','Price rejection','Failed auction','Momentum divergence','Session']:null;
 const activeHits=allowed?hits.filter(x=>allowed.includes(x.family)):hits;
 const buys=activeHits.filter(x=>x.dir==='BUY'),sells=activeHits.filter(x=>x.dir==='SELL'),side=buys.length>=sells.length?'BUY':'SELL',chosen=side==='BUY'?buys:sells,opposite=side==='BUY'?sells:buys;
 const families=new Set(chosen.map(x=>x.family)),avg=mean(chosen.map(x=>x.strength)),agree=chosen.length/Math.max(1,chosen.length+opposite.length),score=Math.round(avg*70+agree*30);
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
window.TWOBERICH_ENGINE={evaluate,render,names:NAMES,formatPrice:fmt,drawHistory(){try{renderHistory(JSON.parse(localStorage.getItem('twoberich-signals-v1')||'[]'))}catch(_){}}};
renderMatrix(NAMES.map(name=>({name,state:'WAIT'})));
})();