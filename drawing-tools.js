/* TWOBERICH chart drawing engine.
   Independent implementation inspired by common charting workflows; not TradingView code. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  const STORE = 'twoberich-drawings-v1';
  const DEFAULT_COLOR = '#f6bd60';
  const LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618];
  const TOOL_GROUPS = [
    ['Cursor', [
      ['select','Select / move','select'],
      ['eraser','Eraser','single']
    ]],
    ['Trend tools', [
      ['trendline','Trendline','drag'],['ray','Ray','drag'],['extended','Extended line','drag'],
      ['arrow','Arrow','drag'],['infoline','Info line / measure','drag'],['trendangle','Trend angle','drag'],
      ['hline','Horizontal line','single'],['hray','Horizontal ray','single'],['vline','Vertical line','single'],
      ['crossline','Crossline','single'],['parallel','Parallel channel','click3'],
      ['regression','Regression trend channel','drag'],['flat','Flat top / bottom','click3'],
      ['disjoint','Disjoint channel','click4'],['anchoredvwap','Anchored VWAP','single']
    ]],
    ['Fibonacci & Gann', [
      ['fibRetracement','Fib retracement','drag'],['fibExtension','Trend-based Fib extension','click3'],
      ['fibChannel','Fib channel','click3'],['fibTime','Fib time zone','drag'],
      ['gannFan','Gann fan','drag'],['gannBox','Gann box','drag'],['gannSquare','Gann square','drag'],
      ['fibCircles','Fib circles','drag'],['fibSpiral','Fib spiral','drag'],
      ['pitchfork','Pitchfork','click3'],['schiffPitchfork','Schiff pitchfork','click3']
    ]],
    ['Geometric shapes', [
      ['brush','Brush','freehand'],['highlighter','Highlighter','freehand'],
      ['rectangle','Rectangle','drag'],['rotatedRectangle','Rotated rectangle','click3'],
      ['ellipse','Ellipse','drag'],['circle','Circle','drag'],['triangle','Triangle','click3'],
      ['path','Path','polyline'],['polyline','Polyline','polyline'],['curve','Curve','click3'],['arc','Arc','click3']
    ]],
    ['Annotations', [
      ['text','Text','single'],['note','Note','single'],['anchoredNote','Anchored note','single'],
      ['callout','Callout','single'],['priceLabel','Price label','single'],['priceNote','Price note','single'],
      ['arrowUp','Arrow mark up','single'],['arrowDown','Arrow mark down','single'],['flag','Flag mark','single']
    ]],
    ['Patterns & cycles', [
      ['abcd','ABCD pattern','click4'],['xabcd','XABCD pattern','click5'],
      ['trianglePattern','Triangle pattern','click3'],['threeDrives','Three drives pattern','click5'],
      ['headShoulders','Head & shoulders','click5'],['elliottImpulse','Elliott impulse wave (12345)','click5'],
      ['elliottTriangle','Elliott triangle wave (ABCDE)','click5'],['elliottCorrection','Elliott correction wave (ABC)','click3'],
      ['cycleLines','Cyclic lines','drag'],['timeCycles','Time cycles','drag']
    ]],
    ['Forecast & measurement', [
      ['measure','Measure','drag'],['priceRange','Price range','drag'],['dateRange','Date range','drag'],
      ['datePriceRange','Date & price range','drag'],['longPosition','Long position box','drag'],['shortPosition','Short position box','drag']
    ]]
  ];
  const TOOL_MAP = new Map(TOOL_GROUPS.flatMap(group => group[1].map(tool => [tool[0], {id:tool[0],name:tool[1],mode:tool[2]}])));
  let drawings = [];
  let currentKey = '';
  let selectedId = null;
  let activeTool = 'select';
  let draft = null;
  let drag = null;
  let svg = null;
  let chartRoot = null;
  let ctx = null;
  let lockedAll = false;
  let hiddenAll = false;
  let stayDrawing = false;
  let magnet = 'off';
  let history = [], redoHistory = [];
  let suppressClick = false;

  function escapeText(value) { return String(value == null ? '' : value).replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch])); }
  function keyFor(c) { return String(c && c.symbol || 'unknown') + '|' + String(c && c.timeframe || 'M1'); }
  function storageKey(key) { return STORE + ':' + key; }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function snapshot() {
    history.push(clone(drawings));
    if (history.length > 60) history.shift();
    redoHistory = [];
  }
  function persist() {
    if (!currentKey) return;
    try { localStorage.setItem(storageKey(currentKey), JSON.stringify(drawings)); } catch (error) { console.warn('Drawing save failed', error); }
    updateCount();
  }
  function loadForKey(key) {
    currentKey = key;
    history = [];
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey(key)) || '[]');
      drawings = Array.isArray(raw) ? raw.filter(item => item && item.id && item.type && Array.isArray(item.anchors)).slice(-500) : [];
    } catch (_) { drawings = []; }
    selectedId = null;
    draft = null;
    updateCount();
    render();
    notifyDrawingState();
  }
  function makeId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); }
  function fmt(value) {
    if (!Number.isFinite(Number(value))) return '—';
    return Number(value).toFixed(5).replace(/0+$/,'').replace(/\.$/,'');
  }
  function describePoint(point) {
    if (!point) return '—';
    const date = new Date(Number(point.time) * 1000);
    return date.toLocaleString(undefined,{month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'}) + ' · ' + fmt(point.price);
  }
  function uiStatus(message, good=false) {
    const el = $('drawingStatus');
    if (el) { el.textContent = message; el.dataset.good = good ? '1' : '0'; }
  }
  function notifyDrawingState() {
    document.dispatchEvent(new CustomEvent('twoberich:drawingstate', {
      detail: { drawings: clone(drawings), selectedId, activeTool, lockedAll, hiddenAll, count: drawings.length }
    }));
  }
  function notifyDrawingEdit(id) {
    const drawing = drawings.find(item => item.id === id);
    if (drawing) document.dispatchEvent(new CustomEvent('twoberich:drawingedit', { detail: clone(drawing) }));
  }
  function toolLabel(id) { return TOOL_MAP.get(id)?.name || id; }

  function svgNode(tag, attrs={}, parent=svg) {
    const node = document.createElementNS(SVG, tag);
    Object.entries(attrs).forEach(([key,value]) => {
      if (value !== undefined && value !== null) node.setAttribute(key, String(value));
    });
    if (parent) parent.appendChild(node);
    return node;
  }
  function pointOf(point) {
    if (!ctx || !point) return null;
    const result = ctx.pointToCoordinate(point);
    if (!result || !Number.isFinite(result.x) || !Number.isFinite(result.y)) return null;
    return result;
  }
  function fromXY(x,y) {
    if (!ctx) return null;
    const point = ctx.coordinateToPoint(x,y);
    if (!point) return null;
    if (magnet !== 'off') {
      const nearest = nearestCandle(point.time);
      if (nearest) {
        point.time = nearest.time;
        if (magnet === 'strong') {
          const values = [nearest.open,nearest.high,nearest.low,nearest.close];
          point.price = values.reduce((best,value)=>Math.abs(value-point.price)<Math.abs(best-point.price)?value:best,values[0]);
        } else {
          const range = Math.max(0,nearest.high-nearest.low);
          const candidates = [nearest.open,nearest.high,nearest.low,nearest.close];
          const near = candidates.reduce((best,value)=>Math.abs(value-point.price)<Math.abs(best-point.price)?value:best,candidates[0]);
          if (Math.abs(near-point.price) <= range*0.08) point.price=near;
        }
      }
    }
    return {time:Math.round(point.time),price:Number(point.price)};
  }
  function nearestCandle(time) {
    if (!ctx || !ctx.bars || !ctx.bars.length) return null;
    let best=ctx.bars[0],distance=Math.abs(best.time-time);
    for (const bar of ctx.bars) {
      const d=Math.abs(bar.time-time);
      if (d<distance) {best=bar;distance=d;}
    }
    return best;
  }
  function pointFromEvent(event) {
    const rect = chartRoot.getBoundingClientRect();
    return fromXY(event.clientX-rect.left,event.clientY-rect.top);
  }
  function dimensions() {
    if (!svg || !chartRoot) return {width:0,height:0};
    return {width:chartRoot.clientWidth,height:chartRoot.clientHeight};
  }
  function addText(x,y,text,color,size=11,parent=svg) {
    const node=svgNode('text',{x,y,fill:color||DEFAULT_COLOR,'font-size':size,'font-family':'Arial, sans-serif','paint-order':'stroke','stroke':'#071522','stroke-width':3,'stroke-linejoin':'round'},parent);
    node.textContent=String(text);
    return node;
  }
  function addLine(a,b,style={},parent=svg) {
    if (!a || !b) return null;
    return svgNode('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:style.color||DEFAULT_COLOR,'stroke-width':style.width||2,'stroke-dasharray':style.dash||null,'stroke-linecap':'round','vector-effect':'non-scaling-stroke',opacity:style.opacity||1},parent);
  }
  function addPath(points,style={},parent=svg,close=false) {
    const valid=points.filter(Boolean);
    if (valid.length<2) return null;
    const d=valid.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' ')+(close?' Z':'');
    return svgNode('path',{d,fill:close?(style.fill||'rgba(246,189,96,.10)'):'none',stroke:style.color||DEFAULT_COLOR,'stroke-width':style.width||2,'stroke-dasharray':style.dash||null,'stroke-linecap':'round','stroke-linejoin':'round','vector-effect':'non-scaling-stroke',opacity:style.opacity||1},parent);
  }
  function bounds(a,b) { return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y)}; }
  function distance(a,b) { return Math.hypot(a.x-b.x,a.y-b.y); }
  function extrapolate(a,b,factor) { return {x:a.x+(b.x-a.x)*factor,y:a.y+(b.y-a.y)*factor}; }
  function lineBounds(a,b,mode) {
    const {width,height}=dimensions();
    const dx=b.x-a.x,dy=b.y-a.y;
    if (Math.abs(dx)+Math.abs(dy)<0.001) return [a,b];
    const candidates=[];
    const add=(x,y)=>{if(x>=-2&&x<=width+2&&y>=-2&&y<=height+2&&!candidates.some(p=>distance(p,{x,y})<1))candidates.push({x,y});};
    if (mode==='ray') {
      add(a.x,a.y); const t=[];
      if(dx>0)t.push((width-a.x)/dx); if(dx<0)t.push((0-a.x)/dx);
      if(dy>0)t.push((height-a.y)/dy); if(dy<0)t.push((0-a.y)/dy);
      const positive=t.filter(v=>v>=0).sort((x,y)=>x-y)[0]; if(positive!==undefined)add(a.x+dx*positive,a.y+dy*positive);
      return candidates;
    }
    const t=[(0-a.x)/dx,(width-a.x)/dx,(0-a.y)/dy,(height-a.y)/dy].filter(Number.isFinite);
    for(const k of t) add(a.x+dx*k,a.y+dy*k);
    return candidates.length>=2?[candidates[0],candidates[candidates.length-1]]:[a,b];
  }
  function fibLevelLabel(level) { return (level*100).toFixed(level*100%1?1:0)+'%'; }
  function drawDrawing(drawing, isDraft=false) {
    if (!svg || hiddenAll || drawing.hidden) return;
    const group=svgNode('g',{'data-drawing-id':drawing.id,'data-selected':drawing.id===selectedId?'true':'false',opacity:drawing.type==='highlighter'?.32:1});
    const color=drawing.color||DEFAULT_COLOR,width=Number(drawing.width)||2;
    const selected=drawing.id===selectedId;
    const lineStyle=drawing.lineStyle||(drawing.dash?'dashed':'solid');
    const style={color,width:selected?width+1.2:width,dash:lineStyle==='dotted'?'2 4':lineStyle==='dashed'?'7 5':null,opacity:Number(drawing.opacity??(drawing.type==='highlighter'?.32:1))};
    const pts=(drawing.anchors||[]).map(pointOf);
    const a=pts[0],b=pts[1],c=pts[2],d=pts[3],e=pts[4];
    const {width:W,height:H}=dimensions();
    const type=drawing.type;
    if (!pts.filter(Boolean).length) return;
    const text=String(drawing.text||$('drawingText')?.value||'Text');

    if (['trendline','arrow','ray','extended','infoline','trendangle','cycleLines','timeCycles'].includes(type) && a) {
      if (b) {
        const ends=['ray','extended'].includes(type)?lineBounds(a,b,type==='ray'?'ray':'extend'):[a,b];
        addLine(ends[0],ends[1],style,group);
        if(type==='arrow'){
          const ang=Math.atan2(b.y-a.y,b.x-a.x),size=10;
          const p1={x:b.x-size*Math.cos(ang-0.45),y:b.y-size*Math.sin(ang-0.45)};
          const p2={x:b.x-size*Math.cos(ang+0.45),y:b.y-size*Math.sin(ang+0.45)};
          addPath([p1,b,p2],style,group,false);
        }
        if(type==='infoline'||type==='trendangle'||type==='measure'||type==='dateRange'||type==='priceRange'||type==='datePriceRange'){
          const first=drawing.anchors[0],last=drawing.anchors[1];
          const delta=last.price-first.price,percent=first.price?delta/first.price*100:0;
          const bars=Math.abs((ctx.logicalForTime(last.time)||0)-(ctx.logicalForTime(first.time)||0));
          const seconds=Math.abs(last.time-first.time);
          const label=type==='trendangle'?'Angle '+(Math.atan2(-(b.y-a.y),b.x-a.x)*180/Math.PI).toFixed(1)+'°':
            'Δ '+fmt(delta)+' ('+(percent>=0?'+':'')+percent.toFixed(2)+'%) · '+Math.round(bars)+' bars · '+Math.round(seconds/60)+' min';
          addText((a.x+b.x)/2+8,(a.y+b.y)/2-9,label,color,11,group);
        }
      }
    }
    if(type==='hline'&&a)addLine({x:0,y:a.y},{x:W,y:a.y},style,group);
    if(type==='hray'&&a)addLine(a,{x:W,y:a.y},style,group);
    if(type==='vline'&&a)addLine({x:a.x,y:0},{x:a.x,y:H},style,group);
    if(type==='crossline'&&a){addLine({x:0,y:a.y},{x:W,y:a.y},style,group);addLine({x:a.x,y:0},{x:a.x,y:H},style,group);}
    if(type==='parallel'&&a&&b&&c){
      const dx=b.x-a.x,dy=b.y-a.y,base=Math.hypot(dx,dy)||1,nx=-dy/base,ny=dx/base,offset=(c.x-a.x)*nx+(c.y-a.y)*ny;
      const p1={x:a.x+nx*offset,y:a.y+ny*offset},p2={x:b.x+nx*offset,y:b.y+ny*offset};
      addLine(a,b,style,group);addLine(p1,p2,style,group);addLine({x:(a.x+p1.x)/2,y:(a.y+p1.y)/2},{x:(b.x+p2.x)/2,y:(b.y+p2.y)/2},{...style,dash:true},group);
    }
    if(type==='regression'&&a&&b){
      const first=drawing.anchors[0],last=drawing.anchors[1];
      const range=ctx.bars.filter(bar=>bar.time>=Math.min(first.time,last.time)&&bar.time<=Math.max(first.time,last.time));
      if(range.length>2){
        const xs=range.map((v,i)=>i),ys=range.map(v=>v.close),n=xs.length;
        const mx=xs.reduce((s,v)=>s+v,0)/n,my=ys.reduce((s,v)=>s+v,0)/n;
        const slope=xs.reduce((s,v,i)=>s+(v-mx)*(ys[i]-my),0)/(xs.reduce((s,v)=>s+(v-mx)*(v-mx),0)||1);
        const intercept=my-slope*mx;
        const residuals=ys.map((v,i)=>Math.abs(v-(intercept+slope*i)));
        const spread=Math.max(...residuals);
        const start={time:range[0].time,price:intercept},end={time:range[n-1].time,price:intercept+slope*(n-1)};
        const p1=pointOf(start),p2=pointOf(end);
        const up1=pointOf({time:start.time,price:start.price+spread}),up2=pointOf({time:end.time,price:end.price+spread});
        const dn1=pointOf({time:start.time,price:start.price-spread}),dn2=pointOf({time:end.time,price:end.price-spread});
        addLine(p1,p2,style,group);addLine(up1,up2,style,group);addLine(dn1,dn2,style,group);
      } else addLine(a,b,style,group);
    }
    if(type==='flat'&&a&&b&&c){
      addLine(a,b,style,group);
      const top= drawing.anchors[2].price;
      const y=pointOf({time:drawing.anchors[2].time,price:top})?.y;
      if(y!==undefined)addLine({x:a.x,y},{x:b.x,y},style,group);
    }
    if(type==='disjoint'&&a&&b&&c&&d){addLine(a,b,style,group);addLine(c,d,style,group);addLine(a,c,{...style,dash:true},group);}
    if(type==='fibRetracement'&&a&&b){
      const first=drawing.anchors[0].price,second=drawing.anchors[1].price;
      LEVELS.slice(0,9).forEach(level=>{
        const price=second+(first-second)*level;
        const y=pointOf({time:drawing.anchors[0].time,price})?.y;
        if(y===undefined)return;
        addLine({x:a.x,y},{x:b.x,y},{...style,opacity:.86},group);
        addText(b.x+6,y-3,fibLevelLabel(level)+'  '+fmt(price),color,10,group);
      });
    }
    if(type==='fibExtension'&&a&&b&&c){
      const A=drawing.anchors[0].price,B=drawing.anchors[1].price,C=drawing.anchors[2].price;
      [0,0.618,1,1.272,1.618,2,2.618].forEach(level=>{
        const price=C+(B-A)*level,y=pointOf({time:drawing.anchors[2].time,price})?.y;
        if(y===undefined)return;
        addLine({x:c.x,y},{x:W,y},{...style,opacity:.85},group);
        addText(c.x+6,y-3,String(level)+'  '+fmt(price),color,10,group);
      });
      addPath([a,b,c],{...style,dash:true},group,false);
    }
    if(type==='fibTime'&&a&&b){
      const span=b.x-a.x;
      [0,0.382,0.618,1,1.618,2,2.618,4.236].forEach(level=>{
        const x=a.x+span*level;
        addLine({x,y:0},{x,y:H},{...style,opacity:.8},group);
        addText(x+3,16,String(level),color,9,group);
      });
    }
    if(type==='fibChannel'&&a&&b&&c){
      const dx=b.x-a.x,dy=b.y-a.y,norm=Math.hypot(dx,dy)||1,nx=-dy/norm,ny=dx/norm;
      const offset=(c.x-a.x)*nx+(c.y-a.y)*ny;
      [0,.236,.382,.5,.618,.786,1,1.272,1.618].forEach(level=>{
        const p1={x:a.x+nx*offset*level,y:a.y+ny*offset*level};
        const p2={x:b.x+nx*offset*level,y:b.y+ny*offset*level};
        addLine(p1,p2,style,group);addText(p2.x+4,p2.y-3,fibLevelLabel(level),color,9,group);
      });
    }
    if((type==='pitchfork'||type==='schiffPitchfork')&&a&&b&&c){
      const mid=type==='schiffPitchfork'?{x:(a.x+b.x)/2,y:(a.y+b.y)/2+(c.y-(a.y+b.y)/2)*.5}:{x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const far=lineBounds(mid,c,'ray')[1]||c;
      const dx=far.x-mid.x,dy=far.y-mid.y;
      const offset1={x:far.x+(a.x-mid.x),y:far.y+(a.y-mid.y)};
      const offset2={x:far.x+(b.x-mid.x),y:far.y+(b.y-mid.y)};
      addLine(mid,far,style,group);addLine(a,offset1,style,group);addLine(b,offset2,style,group);
    }
    if(type==='gannFan'&&a&&b){
      const vx=b.x-a.x,vy=b.y-a.y;
      [0.125,.25,.333,.5,1,2,3,4,8].forEach(ratio=>{
        const end={x:a.x+vx*ratio*3,y:a.y+vy*3/ratio};
        const clipped=lineBounds(a,end,'ray');
        if(clipped.length>1)addLine(clipped[0],clipped[1],style,group);
      });
    }
    if((type==='gannBox'||type==='gannSquare')&&a&&b){
      const box=bounds(a,b);
      svgNode('rect',{...box,fill:'none',stroke:color,'stroke-width':width,'stroke-dasharray':style.dash||null},group);
      for(let i=1;i<8;i++){
        const x=box.x+box.width*i/8,y=box.y+box.height*i/8;
        addLine({x,y:box.y},{x,y:box.y+box.height},{...style,opacity:.55},group);
        addLine({x:box.x,y},{x:box.x+box.width,y},{...style,opacity:.55},group);
      }
      addLine({x:box.x,y:box.y},{x:box.x+box.width,y:box.y+box.height},{...style,dash:true},group);
      addLine({x:box.x+box.width,y:box.y},{x:box.x,y:box.y+box.height},{...style,dash:true},group);
    }
    if((type==='fibCircles'||type==='fibSpiral')&&a&&b){
      const radius=distance(a,b);
      if(type==='fibCircles'){
        [0.236,.382,.5,.618,.786,1,1.272,1.618,2].forEach(level=>svgNode('circle',{cx:a.x,cy:a.y,r:Math.max(2,radius*level),fill:'none',stroke:color,'stroke-width':width,opacity:.75},group));
      }else{
        let path='';
        for(let i=0;i<=240;i++){
          const t=i/240*Math.PI*6,r=radius*i/240;
          const x=a.x+Math.cos(t)*r,y=a.y+Math.sin(t)*r;
          path+=(i?' L':'M')+x.toFixed(2)+' '+y.toFixed(2);
        }
        svgNode('path',{d:path,fill:'none',stroke:color,'stroke-width':width},group);
      }
    }
    if(type==='anchoredvwap'&&a){
      const start=drawing.anchors[0].time;
      const rows=ctx.bars.filter(bar=>bar.time>=start);
      let volume=0,total=0;
      const values=[];
      for(const bar of rows){
        const v=Math.max(1,Number(bar.tick_volume||bar.volume||1));
        total+=((bar.high+bar.low+bar.close)/3)*v;volume+=v;
        values.push(pointOf({time:bar.time,price:total/volume}));
      }
      addPath(values,style,group,false);
      addText(a.x+6,a.y-9,'Anchored VWAP',color,10,group);
    }
    if(type==='rectangle'&&a&&b){
      const box=bounds(a,b);
      svgNode('rect',{...box,fill:drawing.fill===false?'none':(drawing.fillColor||'rgba(246,189,96,.10)'),stroke:color,'stroke-width':width,'stroke-dasharray':style.dash||null},group);
    }
    if(type==='ellipse'&&a&&b){
      const box=bounds(a,b);
      svgNode('ellipse',{cx:box.x+box.width/2,cy:box.y+box.height/2,rx:Math.max(1,box.width/2),ry:Math.max(1,box.height/2),fill:'rgba(246,189,96,.08)',stroke:color,'stroke-width':width},group);
    }
    if(type==='circle'&&a&&b){
      const radius=distance(a,b);
      svgNode('circle',{cx:a.x,cy:a.y,r:radius,fill:'rgba(246,189,96,.08)',stroke:color,'stroke-width':width},group);
    }
    if(type==='triangle'&&a&&b&&c)addPath([a,b,c],style,group,true);
    if(type==='rotatedRectangle'&&a&&b&&c){
      const dx=b.x-a.x,dy=b.y-a.y,n=Math.hypot(dx,dy)||1,nx=-dy/n,ny=dx/n;
      const offset=(c.x-a.x)*nx+(c.y-a.y)*ny;
      const p1={x:a.x+nx*offset,y:a.y+ny*offset},p2={x:b.x+nx*offset,y:b.y+ny*offset};
      addPath([a,b,p2,p1],style,group,true);
    }
    if(type==='brush'||type==='highlighter')addPath(pts,style,group,false);
    if(type==='path'||type==='polyline'||type==='curve'||type==='arc'){
      if(pts.length>1){
        if(type==='curve'&&pts.length>=3){
          const p0=pts[0],p1=pts[1],p2=pts[2];
          const dPath='M'+p0.x+' '+p0.y+' Q'+p1.x+' '+p1.y+' '+p2.x+' '+p2.y;
          svgNode('path',{d:dPath,fill:'none',stroke:color,'stroke-width':width},group);
        }else if(type==='arc'&&pts.length>=3){
          const dPath='M'+a.x+' '+a.y+' Q'+c.x+' '+c.y+' '+b.x+' '+b.y;
          svgNode('path',{d:dPath,fill:'none',stroke:color,'stroke-width':width},group);
        }else addPath(pts,style,group,false);
      }
    }
    if(['text','note','anchoredNote','callout','priceLabel','priceNote','arrowUp','arrowDown','flag'].includes(type)&&a){
      if(type==='arrowUp'||type==='arrowDown'){
        const up=type==='arrowUp';
        const symbol=up?'▲':'▼';
        addText(a.x,a.y,symbol,color,18,group);
      }else if(type==='flag'){
        addLine(a,{x:a.x,y:a.y-28},style,group);
        svgNode('rect',{x:a.x,y:a.y-28,width:25,height:14,fill:color,stroke:color},group);
        addText(a.x+4,a.y-18,text,'#071522',9,group);
      }else{
        const label=(type==='priceLabel'||type==='priceNote')?fmt(drawing.anchors[0].price):text;
        const lines=String(label).split('\n').slice(0,5);
        const maxLen=Math.max(...lines.map(line=>line.length),4),boxW=Math.min(240,maxLen*7+16),boxH=lines.length*15+12;
        if(type==='callout')addPath([a,{x:a.x+16,y:a.y-22},{x:a.x+boxW,y:a.y-22}],{...style,dash:false},group);
        svgNode('rect',{x:a.x+5,y:a.y-boxH-8,width:boxW,height:boxH,rx:4,fill:'#0b1623',stroke:color,'stroke-width':1.2,opacity:.94},group);
        lines.forEach((line,i)=>addText(a.x+13,a.y-boxH+8+i*15,line,color,11,group));
      }
    }
    if(type==='abcd'||type==='xabcd'||type==='trianglePattern'||type==='threeDrives'||type==='headShoulders'||type==='elliottImpulse'||type==='elliottTriangle'||type==='elliottCorrection'){
      if(pts.length>1){
        addPath(pts,style,group,false);
        const labels=type==='xabcd'?['X','A','B','C','D']:type==='abcd'?['A','B','C','D']:
          type==='elliottImpulse'?['1','2','3','4','5']:type==='elliottTriangle'?['A','B','C','D','E']:
          type==='elliottCorrection'?['A','B','C']:type==='headShoulders'?['LS','H','RS','N','N']:type==='threeDrives'?['A','B','C','D','E']:['1','2','3'];
        pts.forEach((point,i)=>addText(point.x+4,point.y-7,labels[i]||String(i+1),color,11,group));
      }
    }
    if(type==='longPosition'||type==='shortPosition'){
      if(a&&b){
        const box=bounds(a,b);
        const entry=(a.y+b.y)/2,stop=type==='longPosition'?box.y:box.y+box.height,target=type==='longPosition'?box.y+box.height:box.y;
        svgNode('rect',{x:box.x,y:box.y,width:box.width,height:box.height,fill:type==='longPosition'?'rgba(38,166,154,.10)':'rgba(239,83,80,.10)',stroke:color,'stroke-width':width},group);
        addText(box.x+6,box.y+15,type==='longPosition'?'LONG POSITION':'SHORT POSITION',color,10,group);
      }
    }
    if(type==='measure'||type==='priceRange'||type==='dateRange'||type==='datePriceRange'){
      if(a&&b){
        if(type==='measure')addLine(a,b,style,group);
        const box=bounds(a,b);
        if(type!=='measure')svgNode('rect',{...box,fill:'rgba(246,189,96,.08)',stroke:color,'stroke-width':1.2,'stroke-dasharray':'4 4'},group);
        const pa=drawing.anchors[0],pb=drawing.anchors[1];
        const delta=pb.price-pa.price,percent=pa.price?delta/pa.price*100:0;
        const bars=Math.abs((ctx.logicalForTime(pb.time)||0)-(ctx.logicalForTime(pa.time)||0));
        const label=(type==='dateRange'?'Bars: '+Math.round(bars):type==='priceRange'?'Δ '+fmt(delta)+' ('+percent.toFixed(2)+'%)':
          'Δ '+fmt(delta)+' ('+percent.toFixed(2)+'%) · '+Math.round(bars)+' bars');
        addText(box.x+box.width/2+5,box.y+box.height/2-6,label,color,11,group);
      }
    }
    if(type==='cycleLines'&&a&&b){
      const span=b.x-a.x;
      [1,2,3,4,5,6,7,8].forEach(k=>addLine({x:a.x+span*k,y:0},{x:a.x+span*k,y:H},style,group));
    }
    if(type==='timeCycles'&&a&&b){
      const span=b.x-a.x;
      [1,2,3,4,5,6,7,8].forEach(k=>svgNode('ellipse',{cx:a.x+span*k,cy:(a.y+b.y)/2,rx:Math.max(4,Math.abs(span*k)),ry:Math.max(4,Math.abs(b.y-a.y)),fill:'none',stroke:color,'stroke-width':1,opacity:.55},group));
    }
    if(isDraft) {
      pts.filter(Boolean).forEach(point=>svgNode('circle',{cx:point.x,cy:point.y,r:4,fill:color,stroke:'#08111c','stroke-width':1.5},group));
    }
    if(drawing.id===selectedId&&!drawing.locked&&!lockedAll){
      pts.filter(Boolean).forEach(point=>svgNode('circle',{cx:point.x,cy:point.y,r:5,fill:'#fff',stroke:color,'stroke-width':2},group));
    }
    if(drawing.locked)addText(a?.x||8,(a?.y||16)-14,'🔒',color,10,group);
  }

  function render() {
    if (!svg || !ctx) return;
    const {width,height}=dimensions();
    const wrapRect=svg.parentElement.getBoundingClientRect();
    const chartRect=chartRoot.getBoundingClientRect();
    svg.style.left=(chartRect.left-wrapRect.left)+'px';
    svg.style.top=(chartRect.top-wrapRect.top)+'px';
    svg.setAttribute('width',width);svg.setAttribute('height',height);
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.textContent='';
    drawings.forEach(item=>drawDrawing(item,false));
    if(draft)drawDrawing({...draft,id:'__draft'},true);
    const count=$('drawingCount');
    if(count)count.textContent=drawings.length+' drawing'+(drawings.length===1?'':'s');
  }
  function updateCount() {
    const count=$('drawingCount');
    if(count)count.textContent=drawings.length+' drawing'+(drawings.length===1?'':'s');
  }
  function activateTool(tool) {
    if (!TOOL_MAP.has(tool)) tool='select';
    activeTool=tool;draft=null;drag=null;
    const select=$('drawingToolSelect');
    if(select && select.value!==tool)select.value=tool;
    document.querySelectorAll('[data-drawing-tool]').forEach(button=>button.classList.toggle('active',button.dataset.drawingTool===tool));
    if(chartRoot)chartRoot.style.cursor=tool==='select'?'crosshair':tool==='eraser'?'not-allowed':'crosshair';
    uiStatus(tool==='select'?'Select drawings, drag handles to edit, or drag the chart to pan.':toolLabel(tool)+' selected · follow the chart prompts to place it.',true);
    render();notifyDrawingState();
  }
  function createDrawing(type,anchors) {
    snapshot();
    const color=$('drawingColor')?.value||DEFAULT_COLOR;
    const width=Number($('drawingWidth')?.value||2);
    const text=$('drawingText')?.value||'Text';
    const item={id:makeId(),type,anchors:clone(anchors),color,width,text,fill:true,fillColor:'rgba(246,189,96,.10)',dash:$('drawingDash')?.checked===true,locked:false,hidden:false,createdAt:Date.now()};
    drawings.push(item);selectedId=item.id;
    persist();render();notifyDrawingState();
    uiStatus(toolLabel(type)+' added. Drag it to reposition or drag a white handle to adjust an anchor.',true);
    if(!stayDrawing)activateTool('select');
  }
  function requiredCount(mode) {
    const match=String(mode).match(/^click(\d+)$/);
    return match?Number(match[1]):0;
  }
  function commitDraft() {
    if(!draft)return;
    const item=draft;draft=null;
    createDrawing(item.type,item.anchors);
  }
  function startToolAt(point) {
    if(!point)return;
    if(activeTool==='eraser') {
      const hit=hitTest(point);
      if(hit){snapshot();drawings=drawings.filter(item=>item.id!==hit.drawing.id);selectedId=null;persist();render();uiStatus('Drawing erased.',true);}
      return;
    }
    const meta=TOOL_MAP.get(activeTool);
    if(!meta || activeTool==='select')return;
    const base={type:activeTool,anchors:[point]};
    if(meta.mode==='single'){createDrawing(activeTool,[point]);return;}
    if(meta.mode==='click'||meta.mode.startsWith('click')){
      if(!draft||draft.type!==activeTool)draft=base;
      else draft.anchors.push(point);
      const required=requiredCount(meta.mode);
      render();
      if(required&&draft.anchors.length>=required)commitDraft();
      else uiStatus(required?'Point '+draft.anchors.length+' of '+required+' placed. Click the next point.':'Add points, then double-click to finish.',true);
      return;
    }
    if(meta.mode==='polyline'){
      if(!draft||draft.type!==activeTool)draft=base;else draft.anchors.push(point);
      render();uiStatus('Click to add points. Double-click to finish the path.',true);return;
    }
    if(meta.mode==='freehand'){
      draft=base;drag={mode:'draw-freehand',last:point};render();return;
    }
    draft=base;drag={mode:'draw-drag',last:point};render();
  }
  function finishPointer(point) {
    if(!draft||!drag)return;
    const mode=drag.mode;
    if(mode==='draw-drag'){
      if(point){
        const endScreen=pointOf(point);
        const startScreen=pointOf(draft.anchors[0]);
        if(endScreen&&startScreen&&distance(startScreen,endScreen)>=3)draft.anchors[1]=point;
      }
      if(draft.anchors.length>=2)commitDraft();else {draft=null;render();uiStatus('Drawing cancelled: choose two distinct points.');}
    } else if(mode==='draw-freehand'){
      if(point){
        const last=pointOf(draft.anchors[draft.anchors.length-1]),next=pointOf(point);
        if(last&&next&&distance(last,next)>2)draft.anchors.push(point);
      }
      if(draft.anchors.length>=2)commitDraft();else {draft=null;render();}
    }
    drag=null;
  }
  function onPointerDown(event) {
    if(event.button!==0 || !ctx)return;
    const point=pointFromEvent(event);
    if(!point)return;
    if(activeTool==='select'){
      const hit=hitTest(point);
      if(!hit){
        if(selectedId){selectedId=null;render();notifyDrawingState();}
        return;
      }
      event.preventDefault();event.stopPropagation();
      if(event.stopImmediatePropagation)event.stopImmediatePropagation();
      const drawing=hit.drawing;
      selectedId=drawing.id;render();notifyDrawingState();
      if(lockedAll||drawing.locked){uiStatus('Drawing is locked. Unlock drawings to edit it.');return;}
      snapshot();
      drag={mode:'move',id:drawing.id,startPoint:point,original:clone(drawing.anchors),anchorIndex:hit.anchorIndex};
      if(chartRoot.setPointerCapture)try{chartRoot.setPointerCapture(event.pointerId)}catch(_){}
      return;
    }
    event.preventDefault();event.stopPropagation();
    if(event.stopImmediatePropagation)event.stopImmediatePropagation();
    if(chartRoot.setPointerCapture)try{chartRoot.setPointerCapture(event.pointerId)}catch(_){}
    startToolAt(point);
    if(drag)drag.pointerId=event.pointerId;
  }
  function onPointerMove(event) {
    if(!ctx)return;
    const point=pointFromEvent(event);
    if(!point)return;
    if(drag&&drag.mode==='draw-drag'&&draft){
      if(draft.anchors.length===1){
        const ctx2=window.TWBChart.getDrawingContext();
        const r=chartRoot.getBoundingClientRect();
        const xy={x:event.clientX-r.left,y:event.clientY-r.top};
        draft.anchors[1]=ctx2.coordinateToPoint(xy.x,xy.y);
        render();
      }
      event.preventDefault();event.stopPropagation();return;
    }
    if(drag&&drag.mode==='draw-freehand'&&draft){
      const screen=pointOf(draft.anchors[draft.anchors.length-1]),next=pointOf(point);
      if(screen&&next&&distance(screen,next)>3)draft.anchors.push(point);
      render();event.preventDefault();event.stopPropagation();return;
    }
    if(drag&&drag.mode==='move'){
      const drawing=drawings.find(item=>item.id===drag.id);
      if(!drawing)return;
      if(drag.anchorIndex!==null&&drag.anchorIndex!==undefined){
        drawing.anchors[drag.anchorIndex]=point;
      }else{
        const dt=point.time-drag.startPoint.time,dp=point.price-drag.startPoint.price;
        drawing.anchors=drag.original.map(anchor=>({time:anchor.time+dt,price:anchor.price+dp}));
        drag.startPoint=point;drag.original=clone(drawing.anchors);
      }
      render();event.preventDefault();event.stopPropagation();return;
    }
  }
  function onPointerUp(event) {
    if(!drag)return;
    const point=pointFromEvent(event);
    if(drag.mode==='draw-drag'||drag.mode==='draw-freehand')finishPointer(point);
    else if(drag.mode==='move'){
      drag=null;persist();render();notifyDrawingState();uiStatus('Drawing updated and saved.',true);
    }
    event.preventDefault();event.stopPropagation();
  }
  function onDoubleClick(event) {
    if(draft&&['polyline'].includes(draft.type)){
      event.preventDefault();event.stopPropagation();
      if(draft.anchors.length>=2)commitDraft();
      else{draft=null;render();}
      return;
    }
    if(activeTool==='select'){
      const point=pointFromEvent(event);
      const hit=point&&hitTest(point);
      if(hit){selectedId=hit.drawing.id;render();notifyDrawingState();notifyDrawingEdit(selectedId);}
    }
  }
  function pointsForHit(drawing) {
    return (drawing.anchors||[]).map(pointOf).filter(Boolean);
  }
  function pointSegmentDistance(point,a,b) {
    const dx=b.x-a.x,dy=b.y-a.y;
    const length=dx*dx+dy*dy;
    if(!length)return distance(point,a);
    const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/length));
    return distance(point,{x:a.x+t*dx,y:a.y+t*dy});
  }
  function hitTest(point) {
    let best=null,bestDistance=13;
    const consider=(drawing,distanceValue,anchorIndex=null)=>{
      if(distanceValue<bestDistance){
        bestDistance=distanceValue;
        best={drawing,anchorIndex};
      }
    };
    for(const drawing of [...drawings].reverse()){
      if(drawing.hidden||hiddenAll)continue;
      const anchors=drawing.anchors||[];
      const pts=anchors.map(pointOf);
      // First priority: real anchor handles. Preserve their original indexes.
      pts.forEach((p,index)=>{if(p)consider(drawing,distance(point,p),index);});

      // Stored polylines, trend lines, arrows, patterns and freehand strokes.
      for(let i=1;i<pts.length;i++){
        if(pts[i-1]&&pts[i])consider(drawing,pointSegmentDistance(point,pts[i-1],pts[i]),null);
      }

      const a=pts[0],b=pts[1],c=pts[2],d=pts[3];
      const dims=dimensions();
      const testLine=(p1,p2,tolerance=10)=>{
        if(p1&&p2)consider(drawing,pointSegmentDistance(point,p1,p2)<=tolerance
          ? pointSegmentDistance(point,p1,p2) : Infinity,null);
      };
      if(a){
        // Infinite and semi-infinite price/time levels.
        if(['hline','hray','crossline'].includes(drawing.type))
          testLine({x:0,y:a.y},{x:dims.width,y:a.y},10);
        if(['vline','crossline'].includes(drawing.type))
          testLine({x:a.x,y:0},{x:a.x,y:dims.height},10);
        if(drawing.type==='hray')testLine(a,{x:dims.width,y:a.y},10);
      }

      // Fibonacci retracement and channel levels are selectable by clicking the
      // actual rendered levels, not only the invisible anchor-to-anchor diagonal.
      if(drawing.type==='fibRetracement'&&a&&b){
        const p0=anchors[0].price,p1=anchors[1].price;
        LEVELS.slice(0,9).forEach(level=>{
          const price=p1+(p0-p1)*level;
          const y=pointOf({time:anchors[0].time,price})?.y;
          if(y!==undefined)testLine(a&&b?{x:a.x,y}:{x:0,y},b?{x:b.x,y}:{x:dims.width,y},10);
        });
      }
      if(drawing.type==='fibChannel'&&a&&b&&c){
        const dx=b.x-a.x,dy=b.y-a.y,norm=Math.hypot(dx,dy)||1;
        const nx=-dy/norm,ny=dx/norm;
        const offset=(c.x-a.x)*nx+(c.y-a.y)*ny;
        [0,.236,.382,.5,.618,.786,1,1.272,1.618].forEach(level=>{
          const p1={x:a.x+nx*offset*level,y:a.y+ny*offset*level};
          const p2={x:b.x+nx*offset*level,y:b.y+ny*offset*level};
          testLine(p1,p2,10);
        });
      }
      if(drawing.type==='parallel'&&a&&b&&c){
        const dx=b.x-a.x,dy=b.y-a.y,norm=Math.hypot(dx,dy)||1,nx=-dy/norm,ny=dx/norm;
        const offset=(c.x-a.x)*nx+(c.y-a.y)*ny;
        const p1={x:a.x+nx*offset,y:a.y+ny*offset},p2={x:b.x+nx*offset,y:b.y+ny*offset};
        testLine(p1,p2,10);
      }
      if(['rectangle','ellipse','circle','triangle','rotatedRectangle','gannBox','gannSquare'].includes(drawing.type)&&a&&b){
        const box=bounds(a,b);
        const inside=point.x>=box.x-8&&point.x<=box.x+box.width+8&&
          point.y>=box.y-8&&point.y<=box.y+box.height+8;
        if(inside)consider(drawing,0,null);
        if(drawing.type==='rectangle'||drawing.type==='gannBox'||drawing.type==='gannSquare'){
          testLine({x:box.x,y:box.y},{x:box.x+box.width,y:box.y},10);
          testLine({x:box.x+box.width,y:box.y},{x:box.x+box.width,y:box.y+box.height},10);
          testLine({x:box.x+box.width,y:box.y+box.height},{x:box.x,y:box.y+box.height},10);
          testLine({x:box.x,y:box.y+box.height},{x:box.x,y:box.y},10);
        }
        if(drawing.type==='ellipse'&&box.width>0&&box.height>0){
          const nx=(point.x-(box.x+box.width/2))/(box.width/2);
          const ny=(point.y-(box.y+box.height/2))/(box.height/2);
          const radial=Math.abs(Math.sqrt(nx*nx+ny*ny)-1)*Math.min(box.width,box.height)/2;
          consider(drawing,radial,null);
        }
        if(drawing.type==='circle'){
          const radial=Math.abs(distance(point,a)-distance(a,b));
          consider(drawing,radial,null);
        }
      }
      // Anchored VWAP is a curved derived line, so test its actual plotted values.
      if(drawing.type==='anchoredvwap'&&a&&ctx?.bars?.length){
        const rows=ctx.bars.filter(bar=>bar.time>=anchors[0].time);
        let volume=0,total=0,previous=null;
        for(const bar of rows){
          const v=Math.max(1,Number(bar.tick_volume||bar.volume||1));
          total+=((bar.high+bar.low+bar.close)/3)*v;volume+=v;
          const current=pointOf({time:bar.time,price:total/volume});
          if(previous&&current)testLine(previous,current,10);
          previous=current;
        }
      }
    }
    return best;
  }
  function undo() {
    if(!history.length){uiStatus('No drawing action to undo.');return;}
    redoHistory.push(clone(drawings));
    drawings=history.pop();selectedId=null;persist();render();notifyDrawingState();uiStatus('Last drawing action undone.',true);
  }
  function redo() {
    if(!redoHistory.length){uiStatus('No drawing action to redo.');return;}
    history.push(clone(drawings));
    drawings=redoHistory.pop();selectedId=null;persist();render();notifyDrawingState();uiStatus('Drawing action restored.',true);
  }
  function removeSelected() {
    if(!selectedId){uiStatus('Select a drawing first.');return;}
    snapshot();drawings=drawings.filter(item=>item.id!==selectedId);selectedId=null;persist();render();notifyDrawingState();uiStatus('Selected drawing removed.',true);
  }
  function removeAll() {
    if(!drawings.length)return;
    if(typeof window.confirm==='function'&&!window.confirm('Remove all drawings from this symbol and timeframe?'))return;
    snapshot();drawings=[];selectedId=null;draft=null;persist();render();notifyDrawingState();uiStatus('All drawings removed from this symbol and timeframe.',true);
  }
  function toggleLock() {
    lockedAll=!lockedAll;
    $('drawLockAll')?.classList.toggle('active',lockedAll);
    notifyDrawingState();
    uiStatus(lockedAll?'All drawings locked.':'All drawings unlocked.',true);
  }
  function setHidden(value) {
    hiddenAll=value;
    $('drawHideAll')?.classList.toggle('active',hiddenAll);
    render();notifyDrawingState();
    uiStatus(hiddenAll?'All drawings hidden (not deleted).':'Drawings visible.',true);
  }
  function updateStyle() {
    const drawing=drawings.find(item=>item.id===selectedId);
    if(!drawing){uiStatus('Select a drawing to apply the style.');return;}
    snapshot();
    drawing.color=$('drawingColor')?.value||drawing.color;
    drawing.width=Number($('drawingWidth')?.value||drawing.width);
    drawing.dash=$('drawingDash')?.checked===true;
    persist();render();notifyDrawingState();uiStatus('Selected drawing style updated.',true);
  }
  function duplicateSelected() {
    const drawing=drawings.find(item=>item.id===selectedId);
    if(!drawing){uiStatus('Select a drawing to duplicate.');return;}
    snapshot();
    const copy=clone(drawing);copy.id=makeId();copy.anchors=copy.anchors.map(anchor=>({time:anchor.time+(ctx?.bars?.length?ctx.bars[ctx.bars.length-1].time-ctx.bars[Math.max(0,ctx.bars.length-2)].time:60),price:anchor.price}));
    drawings.push(copy);selectedId=copy.id;persist();render();notifyDrawingState();uiStatus('Drawing duplicated.',true);
  }
  function populateSelect() {
    const select=$('drawingToolSelect');if(!select)return;
    select.textContent='';
    TOOL_GROUPS.forEach(([group,tools])=>{
      const optgroup=document.createElement('optgroup');optgroup.label=group;
      tools.forEach(([id,name])=>{
        const option=document.createElement('option');option.value=id;option.textContent=name;optgroup.appendChild(option);
      });
      select.appendChild(optgroup);
    });
    select.value=activeTool;
  }
  function initOverlay() {
    chartRoot=$('tvChart');
    const wrap=$('chartWrap');
    if(!chartRoot||!wrap)return;
    wrap.style.position='relative';
    chartRoot.style.position='relative';
    svg=document.createElementNS(SVG,'svg');
    svg.id='drawingSvgOverlay';
    svg.setAttribute('aria-label','Chart drawings layer');
    svg.style.position='absolute';svg.style.left='0';svg.style.top='0';svg.style.width='100%';svg.style.height='100%';
    svg.style.overflow='visible';svg.style.pointerEvents='none';svg.style.zIndex='8';
    wrap.appendChild(svg);
    chartRoot.addEventListener('pointerdown',onPointerDown,true);
    chartRoot.addEventListener('pointermove',onPointerMove,true);
    chartRoot.addEventListener('pointerup',onPointerUp,true);
    chartRoot.addEventListener('pointercancel',onPointerUp,true);
    chartRoot.addEventListener('dblclick',onDoubleClick,true);
    chartRoot.addEventListener('contextmenu',event=>{
      event.preventDefault();
      if(activeTool!=='select'){
        if(draft&&draft.anchors.length>=2)commitDraft();
        return;
      }
      const point=pointFromEvent(event);
      const hit=point&&hitTest(point);
      if(hit){
        selectedId=hit.drawing.id;
        render();notifyDrawingState();
        document.dispatchEvent(new CustomEvent('twoberich:drawingcontext', {
          detail:{id:selectedId,x:event.clientX,y:event.clientY}
        }));
      }else if(selectedId){
        selectedId=null;render();notifyDrawingState();
      }
    });
    $('drawingToolSelect')?.addEventListener('change',event=>activateTool(event.target.value));
    document.querySelectorAll('[data-drawing-tool]').forEach(button=>button.addEventListener('click',()=>activateTool(button.dataset.drawingTool)));
    $('drawingColor')?.addEventListener('change',updateStyle);
    $('drawingWidth')?.addEventListener('change',updateStyle);
    $('drawingDash')?.addEventListener('change',updateStyle);
    $('drawingText')?.addEventListener('change',()=>{if(selectedId){const item=drawings.find(d=>d.id===selectedId);if(item){snapshot();item.text=$('drawingText').value;persist();render();}}});
    $('drawUndo')?.addEventListener('click',undo);
    $('drawRedo')?.addEventListener('click',redo);
    $('drawDeleteSelected')?.addEventListener('click',removeSelected);
    $('drawDuplicate')?.addEventListener('click',duplicateSelected);
    $('drawClearAll')?.addEventListener('click',removeAll);
    $('drawLockAll')?.addEventListener('click',toggleLock);
    $('drawHideAll')?.addEventListener('click',()=>setHidden(!hiddenAll));
    $('drawMagnet')?.addEventListener('change',event=>{magnet=event.target.value;uiStatus('Magnet: '+magnet+'.',true);});
    $('drawStay')?.addEventListener('change',event=>{stayDrawing=event.target.checked;});
    window.addEventListener('keydown',event=>{
      const tag=event.target?.tagName;
      if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA')return;
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){
        event.preventDefault();
        if(event.shiftKey)redo();else undo();
      }
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='y'){event.preventDefault();redo();}
      if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();removeSelected();}
      if(event.key==='Escape'){draft=null;drag=null;activateTool('select');}
    });
    populateSelect();
    activateTool('select');
  }

  function onChartContext(context) {
    if(!context || !context.bars || !context.bars.length)return;
    ctx=context;
    const nextKey=keyFor(context);
    if(nextKey!==currentKey)loadForKey(nextKey);
    render();
  }
  function init() {
    initOverlay();
    if(window.TWBChart && typeof window.TWBChart.registerDrawingRenderer==='function')window.TWBChart.registerDrawingRenderer(onChartContext);
    window.addEventListener('resize',render);
  }

  function getSelectedDrawing() {
    const item=drawings.find(d=>d.id===selectedId);
    return item?clone(item):null;
  }
  function selectDrawing(id) {
    if(id && !drawings.some(d=>d.id===id))return false;
    selectedId=id||null;render();notifyDrawingState();return true;
  }
  function updateDrawing(id,patch) {
    const item=drawings.find(d=>d.id===id);
    if(!item||!patch||typeof patch!=='object')return false;
    snapshot();
    const allowed=['name','text','color','width','dash','lineStyle','opacity','fill','fillColor','hidden','locked'];
    allowed.forEach(key=>{if(Object.prototype.hasOwnProperty.call(patch,key))item[key]=patch[key];});
    if(Array.isArray(patch.anchors)){
      const anchors=patch.anchors.slice(0,5).map(p=>({time:Math.round(Number(p.time)),price:Number(p.price)}));
      if(anchors.length===item.anchors.length && anchors.every(p=>Number.isFinite(p.time)&&Number.isFinite(p.price)))item.anchors=anchors;
    }
    persist();render();notifyDrawingState();return true;
  }
  function deleteDrawing(id) {
    const target=id||selectedId;
    if(!target||!drawings.some(d=>d.id===target))return false;
    snapshot();drawings=drawings.filter(d=>d.id!==target);
    if(selectedId===target)selectedId=null;
    persist();render();notifyDrawingState();uiStatus('Drawing deleted.',true);return true;
  }
  function duplicateDrawing(id) {
    const source=drawings.find(d=>d.id===(id||selectedId));
    if(!source)return false;
    snapshot();
    const copy=clone(source);copy.id=makeId();
    const step=ctx?.bars?.length>1?ctx.bars[ctx.bars.length-1].time-ctx.bars[ctx.bars.length-2].time:60;
    copy.anchors=copy.anchors.map(anchor=>({time:anchor.time+step,price:anchor.price}));
    drawings.push(copy);selectedId=copy.id;persist();render();notifyDrawingState();return true;
  }
  function toggleDrawingFlag(id,flag) {
    const item=drawings.find(d=>d.id===id);
    if(!item||!['hidden','locked'].includes(flag))return false;
    snapshot();item[flag]=!item[flag];persist();render();notifyDrawingState();return item[flag];
  }
  function reorderDrawing(id,direction) {
    const index=drawings.findIndex(d=>d.id===id);
    const next=index+(direction==='back'? -1:1);
    if(index<0||next<0||next>=drawings.length)return false;
    snapshot();const [item]=drawings.splice(index,1);drawings.splice(next,0,item);
    persist();render();notifyDrawingState();return true;
  }
  window.TWBDrawingTools = {
    activate:activateTool,
    getDrawings:()=>clone(drawings),
    getSelected:getSelectedDrawing,
    select:selectDrawing,
    update:updateDrawing,
    delete:deleteDrawing,
    duplicate:duplicateDrawing,
    toggleFlag:toggleDrawingFlag,
    reorder:reorderDrawing,
    removeAll,
    undo,
    redo,
    getTools:()=>TOOL_GROUPS.map(([group,tools])=>({group,tools:tools.map(([id,name])=>({id,name}))}))
  };
  document.addEventListener('DOMContentLoaded',init);
})();
