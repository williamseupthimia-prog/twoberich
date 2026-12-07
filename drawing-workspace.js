/* TWOBERICH drawing workspace: left tool rail, selected-object toolbar and object tree. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = () => window.TWBDrawingTools;
  let currentState = {drawings:[], selectedId:null};
  let activeGroup = null;
  let menu = null;
  const icons = {
    'Cursor tools':'↖','Trend tools':'╱','Fibonacci & Gann':'φ',
    'Geometric shapes':'◇','Annotations':'T','Patterns & cycles':'∿',
    'Forecast & measurement':'↔'
  };
  const shortNames = new Map();

  function el(tag, className, text) {
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function button(text, action, title, cls='') {
    const node=el('button','draw-ui-btn '+cls,text);
    node.type='button';node.title=title||text;
    node.addEventListener('click',action);
    return node;
  }
  function label(text, input) {
    const node=el('label','draw-field-label',text);
    node.appendChild(input);
    return node;
  }
  function input(type,value,attrs={}) {
    const node=document.createElement('input');
    node.type=type;node.value=value??'';
    Object.entries(attrs).forEach(([key,val])=>node.setAttribute(key,String(val)));
    return node;
  }
  function select(options,value) {
    const node=document.createElement('select');
    options.forEach(([v,t])=>{const option=el('option','',t);option.value=v;node.appendChild(option)});
    node.value=value;
    return node;
  }
  function toolName(id) {
    return shortNames.get(id)||id;
  }
  function hideMenu() {
    if(menu){menu.remove();menu=null;}
  }
  function openMenu(id,x,y) {
    hideMenu();
    const drawing=currentState.drawings.find(item=>item.id===id);
    if(!drawing)return;
    const root=el('div','drawing-context-menu');
    root.style.left=Math.max(8,Math.min(window.innerWidth-210,x))+'px';
    root.style.top=Math.max(8,Math.min(window.innerHeight-300,y))+'px';
    const actions=[
      ['Edit settings',()=>openInspector(id)],
      ['Duplicate',()=>api()?.duplicate(id)],
      [drawing.locked?'Unlock':'Lock',()=>api()?.toggleFlag(id,'locked')],
      [drawing.hidden?'Show':'Hide',()=>api()?.toggleFlag(id,'hidden')],
      ['Bring forward',()=>api()?.reorder(id,'forward')],
      ['Send backward',()=>api()?.reorder(id,'back')],
      ['Delete',()=>api()?.delete(id),'danger']
    ];
    actions.forEach(([name,fn,cls])=>{
      const b=button(name,()=>{hideMenu();fn()},name,cls==='danger'?'danger':'');
      root.appendChild(b);
    });
    document.body.appendChild(root);menu=root;
    const close=e=>{if(menu&&!menu.contains(e.target)){hideMenu();document.removeEventListener('pointerdown',close,true)}};
    setTimeout(()=>document.addEventListener('pointerdown',close,true),0);
  }
  function openInspector(id) {
    if(api())api().select(id);
    const panel=$('drawingInspector');
    if(panel){panel.classList.add('open');panel.scrollIntoView({block:'nearest',behavior:'smooth'});}
  }
  function buildRail() {
    const rail=$('drawingCategoryRail'),flyout=$('drawingToolFlyout');
    if(!rail||!flyout||!api())return;
    rail.textContent='';flyout.textContent='';
    const groups=api().getTools();
    groups.forEach(group=>{
      const b=button(icons[group.group]||'•',()=>{
        activeGroup=activeGroup===group.group?null:group.group;
        renderFlyout();
      },group.group,'draw-category-btn');
      b.dataset.group=group.group;
      rail.appendChild(b);
    });
    renderFlyout();
  }
  function renderFlyout() {
    const flyout=$('drawingToolFlyout'),rail=$('drawingCategoryRail');
    if(!flyout||!rail)return;
    flyout.textContent='';
    rail.querySelectorAll('[data-group]').forEach(b=>b.classList.toggle('active',b.dataset.group===activeGroup));
    if(!activeGroup){flyout.hidden=true;return}
    flyout.hidden=false;
    const group=api().getTools().find(x=>x.group===activeGroup);
    if(!group)return;
    const head=el('div','draw-flyout-title',activeGroup);
    flyout.appendChild(head);
    group.tools.forEach(tool=>{
      const b=button(tool.name,()=>{
        api().activate(tool.id);
        document.querySelectorAll('[data-drawing-tool]').forEach(x=>x.classList.toggle('active',x.dataset.drawingTool===tool.id));
        renderFlyout();
      },tool.name,'draw-tool-choice');
      b.classList.toggle('active',activeStateTool()===tool.id);
      flyout.appendChild(b);
    });
  }
  function activeStateTool() { return currentState.activeTool||'select'; }
  function renderObjectTree() {
    const root=$('drawObjectTree'),filter=String($('drawingObjectSearch')?.value||'').trim().toLowerCase();
    if(!root)return;
    root.textContent='';
    const items=currentState.drawings.filter(item=>{
      const name=(item.name||toolName(item.type)+' '+String(item.id).slice(-4)).toLowerCase();
      return !filter||name.includes(filter)||item.type.toLowerCase().includes(filter);
    });
    if(!items.length){
      root.appendChild(el('div','draw-object-empty',currentState.drawings.length?'No drawings match this search.':'No drawings on this chart yet. Select a tool on the left and draw on the chart.'));
      return;
    }
    items.slice().reverse().forEach(item=>{
      const row=el('div','draw-object-row'+(item.id===currentState.selectedId?' selected':'')+(item.hidden?' is-hidden':''));
      row.dataset.objectId=item.id;
      const type=el('span','draw-object-type',symbolFor(item.type));
      const name=el('button','draw-object-name',item.name||toolName(item.type));
      name.type='button';name.addEventListener('click',()=>api()?.select(item.id));
      name.addEventListener('dblclick',()=>openInspector(item.id));
      const visibility=button(item.hidden?'◌':'◉',()=>api()?.toggleFlag(item.id,'hidden'),item.hidden?'Show drawing':'Hide drawing','draw-icon-action');
      const lock=button(item.locked?'🔒':'⌑',()=>api()?.toggleFlag(item.id,'locked'),item.locked?'Unlock drawing':'Lock drawing','draw-icon-action');
      const remove=button('×',()=>api()?.delete(item.id),'Delete drawing','draw-icon-action danger');
      row.append(type,name,visibility,lock,remove);
      root.appendChild(row);
    });
  }
  function symbolFor(type) {
    const map={trendline:'╱',ray:'↗',extended:'⟷',hline:'━',hray:'⇢',vline:'┃',fibRetracement:'φ',fibExtension:'φ',fibChannel:'φ',rectangle:'▱',ellipse:'◯',circle:'○',brush:'✎',highlighter:'▰',text:'T',note:'▤',callout:'▱',arrowUp:'↑',arrowDown:'↓',measure:'↔',longPosition:'↗',shortPosition:'↘',pitchfork:'⅄',parallel:'∥'};
    return map[type]||'◇';
  }
  function renderSelectedToolbar() {
    const wrap=$('selectedDrawingToolbar');
    const item=currentState.drawings.find(x=>x.id===currentState.selectedId);
    if(!wrap)return;
    wrap.hidden=!item;
    if(!item)return;
    $('selectedDrawingName').textContent=item.name||toolName(item.type);
    const color=$('selectedDrawingColor');if(color)color.value=item.color||'#f6bd60';
    const width=$('selectedDrawingWidth');if(width)width.value=item.width||2;
    const dash=$('selectedDrawingDash');if(dash)dash.checked=!!item.dash;
    const fill=$('selectedDrawingFill');if(fill)fill.checked=item.fill!==false;
    const locked=$('selectedDrawingLock');if(locked)locked.textContent=item.locked?'Unlock':'Lock';
    const hidden=$('selectedDrawingHide');if(hidden)hidden.textContent=item.hidden?'Show':'Hide';
    const text=$('selectedDrawingText');if(text)text.value=item.text||'';
  }
  function renderInspector() {
    const root=$('drawingInspector');
    const item=currentState.drawings.find(x=>x.id===currentState.selectedId);
    if(!root)return;
    root.textContent='';
    if(!item){root.classList.remove('open');root.appendChild(el('div','draw-object-empty','Select a drawing to view and edit its properties.'));return;}
    root.classList.add('open');
    root.appendChild(el('div','draw-inspector-heading','Object properties'));
    const name=input('text',item.name||toolName(item.type),{maxlength:80,'aria-label':'Object name'});
    const text=input('text',item.text||'',{maxlength:160,'aria-label':'Drawing label text'});
    const color=input('color',item.color||'#f6bd60',{'aria-label':'Object colour'});
    const width=input('number',item.width||2,{min:1,max:6,step:1,'aria-label':'Line width'});
    const dash=select([['solid','Solid'],['dashed','Dashed']],item.dash?'dashed':'solid');
    const fill=input('checkbox','',{ 'aria-label':'Fill shape'});fill.checked=item.fill!==false;
    const fillColor=input('color',item.fillColor||'#f6bd60',{'aria-label':'Fill colour'});
    const fields=el('div','draw-inspector-fields');
    fields.append(
      label('Name',name),label('Text / label',text),label('Line colour',color),
      label('Width',width),label('Line style',dash),label('Fill',fill),label('Fill colour',fillColor)
    );
    root.appendChild(fields);
    const anchors=el('div','draw-anchor-editor');
    anchors.appendChild(el('div','draw-inspector-subheading','Anchor coordinates'));
    item.anchors.forEach((point,index)=>{
      const row=el('div','draw-anchor-row');
      row.appendChild(el('span','draw-anchor-index',String.fromCharCode(65+index)));
      const t=input('number',point.time,{step:1,'aria-label':'Anchor '+(index+1)+' Unix time'});
      const p=input('number',point.price,{step:'any','aria-label':'Anchor '+(index+1)+' price'});
      row.append(label('Time',t),label('Price',p));
      anchors.appendChild(row);
    });
    root.appendChild(anchors);
    const save=button('Save changes',()=>{
      const patch={
        name:name.value.trim()||toolName(item.type),
        text:text.value,color:color.value,width:Math.max(1,Math.min(6,Number(width.value)||2)),
        dash:dash.value==='dashed',fill:fill.checked,fillColor:fillColor.value,
        anchors:[...anchors.querySelectorAll('.draw-anchor-row')].map(row=>({
          time:Number(row.querySelector('input[type=number]')?.value),
          price:Number(row.querySelectorAll('input[type=number]')[1]?.value)
        }))
      };
      if(api()?.update(item.id,patch))uiStatus('Drawing properties saved.');
    },'Save all object properties','primary-btn');
    root.appendChild(save);
    root.appendChild(button('Delete this drawing',()=>api()?.delete(item.id),'Delete this drawing','danger draw-full-btn'));
  }
  function uiStatus(message) {
    const node=$('drawingStatus');
    if(node){node.textContent=message;node.dataset.good='1';}
  }
  function renderState(event) {
    currentState=event.detail||currentState;
    renderObjectTree();renderSelectedToolbar();renderInspector();renderFlyout();
  }
  function patchSelected(patch) {
    if(currentState.selectedId)api()?.update(currentState.selectedId,patch);
  }
  function bindToolbar() {
    $('selectedDrawingColor')?.addEventListener('change',e=>patchSelected({color:e.target.value}));
    $('selectedDrawingWidth')?.addEventListener('change',e=>patchSelected({width:Math.max(1,Math.min(6,Number(e.target.value)||2))}));
    $('selectedDrawingDash')?.addEventListener('change',e=>patchSelected({dash:e.target.checked}));
    $('selectedDrawingFill')?.addEventListener('change',e=>patchSelected({fill:e.target.checked}));
    $('selectedDrawingText')?.addEventListener('change',e=>patchSelected({text:e.target.value}));
    $('selectedDrawingLock')?.addEventListener('click',()=>{
      if(currentState.selectedId)api()?.toggleFlag(currentState.selectedId,'locked');
    });
    $('selectedDrawingHide')?.addEventListener('click',()=>{
      if(currentState.selectedId)api()?.toggleFlag(currentState.selectedId,'hidden');
    });
    $('selectedDrawingDuplicate')?.addEventListener('click',()=>api()?.duplicate(currentState.selectedId));
    $('selectedDrawingDelete')?.addEventListener('click',()=>api()?.delete(currentState.selectedId));
    $('selectedDrawingSettings')?.addEventListener('click',()=>openInspector(currentState.selectedId));
    $('drawingObjectSearch')?.addEventListener('input',renderObjectTree);
    $('drawingObjectTree')?.addEventListener('click',event=>{
      const row=event.target.closest('[data-object-id]');
      if(row && !event.target.closest('button'))api()?.select(row.dataset.objectId);
    });
    $('drawUndo')?.addEventListener('click',()=>api()?.undo());
    $('drawDeleteSelected')?.addEventListener('click',()=>api()?.delete(currentState.selectedId));
    $('drawDuplicate')?.addEventListener('click',()=>api()?.duplicate(currentState.selectedId));
    $('drawClearAll')?.addEventListener('click',()=>api()?.removeAll());
    $('drawLockAll')?.addEventListener('click',()=>document.getElementById('drawLockAll')?.classList.toggle('active'));
    $('drawHideAll')?.addEventListener('click',()=>document.getElementById('drawHideAll')?.classList.toggle('active'));
  }
  function init() {
    if(!api())return;
    buildRail();bindToolbar();
    document.addEventListener('twoberich:drawingstate',renderState);
    document.addEventListener('twoberich:drawingcontext',event=>{
      openMenu(event.detail.id,event.detail.x,event.detail.y);
    });
    document.addEventListener('twoberich:drawingedit',event=>{
      openInspector(event.detail.id);
    });
    document.addEventListener('click',event=>{
      if(menu&&!menu.contains(event.target)&&!event.target.closest('#chartWrap'))hideMenu();
    });
    renderState({detail:{drawings:api().getDrawings(),selectedId:null,activeTool:'select'}});
    api().activate('select');
  }
  document.addEventListener('DOMContentLoaded',init);
})();
