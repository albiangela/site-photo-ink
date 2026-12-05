const $ = id => document.getElementById(id);
const meta = {
  points: {name:'Stippling', tip:'Thousands of little dots. One completely new picture.', icon:'<g fill="currentColor" stroke="none"><circle cx="5" cy="7" r="1"/><circle cx="11" cy="4" r="1"/><circle cx="18" cy="6" r="1"/><circle cx="7" cy="13" r="1"/><circle cx="14" cy="10" r="1"/><circle cx="20" cy="14" r="1"/><circle cx="4" cy="19" r="1"/><circle cx="12" cy="19" r="1"/><circle cx="17" cy="20" r="1"/></g>'},
  voronoi: {name:'Voronoi stippling', tip:'Relax dots into even, tone-guided spacing. More steps refine the pattern.', icon:'<path d="m2 8 7-5 8 2 5 7-5 9-9-1-6-6ZM9 3l2 9-3 8m3-8 11 0"/><g fill="currentColor" stroke="none"><circle cx="6" cy="11" r="1.2"/><circle cx="15" cy="8" r="1.2"/><circle cx="15" cy="17" r="1.2"/></g>'},
  topo: {name:'Contours', tip:'Follow the light with nested, topographic lines.', icon:'<path d="M3 15C0 7 11 1 17 4s6 10 2 15S6 24 3 15Z"/><path d="M7 14c-2-5 5-9 9-6s3 7 0 10-7 1-9-4Z"/><path d="M11 13c-1-2 2-4 4-2s0 5-2 4-2-1-2-2Z"/>'},
  ridges: {name:'Ridgelines', tip:'Stack simple lines into a landscape of light and shadow.', icon:'<path d="M2 19h4l5-8 4 5 3-2 4 5M2 14h4l5-8 4 5 3-2 4 5M2 9h4l5-8 4 5 3-2 4 5"/>'},
  terrain3d: {name:'3D terrain', tip:'Turn tones into an angled landscape or a miniature city.', icon:'<path d="m2 16 10 6 10-6-10-6ZM5 16V9l4-2v11M9 10l5-3v12M14 7V2l4 2v14M18 9l4 2v5"/>'},
  hatch: {name:'Hatching', tip:'Build shadows with layers of fine, crossing strokes.', icon:'<path d="m2 8 6-6M2 15 13-13M3 21 18-18M10 22 12-12M17 22l5-5M4 3l17 17M2 8l14 14M10 2l12 12"/>'},
  circles: {name:'Circle halftone', tip:'Small circles grow and overlap to reveal your image.', icon:'<circle cx="6" cy="6" r="4"/><circle cx="17" cy="6" r="3"/><circle cx="6" cy="17" r="3"/><circle cx="17" cy="17" r="5"/>'},
  channels: {name:'Outlines', tip:'Trace the edges, silhouettes, and textures of your subject.', icon:'<path d="M3 21c-3-7 4-6 2-11S14 1 18 4s-1 6 2 9 2 10-5 9-7-7-8-3M8 16c-3-6 7-11 7-6s4 7 1 8-5-5-8-2Z"/>'},
  scribble: {name:'Scribble', tip:'A loose tangle of looping lines, guided by your photo.', icon:'<path d="M2 18c6-18 17-17 13-7S1 23 5 13s18-7 13 3S7 22 10 11s15-7 11 4"/>'},
};
let definitions, values = {}, presets = {}, method = 'points';
const extras = {
  points:{property:'auto'}, voronoi:{property:'auto'}, circles:{property:'darkness',grid:'staggered'}, scribble:{property:'darkness'},
  terrain3d:{style:'landscape',property:'brightness',hidden_lines:true}, ridges:{invert:'auto'},
};
const tracing = {feature:'auto',layout:'auto',direction:'auto'};
const palette = ['#94a3b8','#0f766e','#d97706','#7c3aed'];
const visible = [true,true,true,true];
let pointSize = .45, penSize = .3;
let worker, ready = false, busy = false, exporting = false, pending = false;
let sequence = 0, revision = 0, renderedRevision = -1, active, lastResult;
let imageBuffer, sourceVersion = 0, sentSourceVersion = -1, sourceName = 'photo';
let sourceURL, resultURL, pinnedURL, renderTimer, toastTimer, currentView = 'drawing';

function svgIcon(markup) { return `<svg viewBox="0 0 24 24" aria-hidden="true">${markup}</svg>`; }
function status(message, spinning=false, error=false) {
  $('status-message').textContent = message;
  $('status-spinner').hidden = !spinning;
  $('engine-status').classList.toggle('error', error);
}
function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => {$('toast').hidden = true;}, 3500);
}
function setDownloads(enabled) {
  for (const button of document.querySelectorAll('.download')) button.disabled = !enabled;
  $('pin').disabled = !enabled;
}
function badge(text, processing=false) {
  $('canvas-badge').textContent = text;
  $('canvas-badge').classList.toggle('busy', processing);
}
function updateRenderButton() {
  $('render').disabled = !ready || busy || exporting || !imageBuffer;
  $('render').textContent = !ready ? 'Preparing studio…' : !imageBuffer ? 'Choose a photo first' : busy ? 'Drawing…' : exporting ? 'Preparing download…' : 'Update drawing';
}
function markDirty() {
  revision++; setDownloads(false);
  if (!imageBuffer) {
    badge('Choose a photo');
    if (ready) status('Choose a photo to begin. Everything runs on your device.');
    return;
  }
  badge('Settings changed');
  if (!busy && ready) status('Settings changed. Update the drawing to download.');
  if ($('auto-update').checked) scheduleRender();
}
function scheduleRender() {
  pending = true; clearTimeout(renderTimer);
  renderTimer = setTimeout(runRender, 250);
}
function snapshot() {
  return {
    method, source_name:sourceName, working_size:Number($('resolution').value),
    parameters:{...values[method], ...extras[method], downsample:Number($('downsample').value)},
    adjustments:{brightness:Number($('brightness').value),contrast:Number($('contrast').value),invert:$('invert').checked},
    tracing:{...tracing},
    colors:{mode:$('color-mode').value,source:$('layer-source').value,threshold:Number($('layer-cutoff').value),
      n_layers:Number($('layer-count').value),colors:[...palette],visible:[...visible],ink:$('ink-color').value},
    page:{paper:$('paper').value,orientation:$('orientation').value,margin:Number($('margin').value),stroke_mm:Number($('stroke').value)},
  };
}
function runRender() {
  clearTimeout(renderTimer);
  if (!imageBuffer) { pending = false; return; }
  if (!ready || busy || exporting) { pending = true; return; }
  pending = false; busy = true;
  active = {id:++sequence,revision,settings:snapshot()};
  const message = {type:'render',id:active.id,settings:active.settings};
  const transfer = [];
  if (sentSourceVersion !== sourceVersion) {
    message.image = imageBuffer.slice(0); transfer.push(message.image);
    sentSourceVersion = sourceVersion;
  }
  setDownloads(false); updateRenderButton(); badge('Drawing…', true);
  status('Making your drawing, right here in your browser…', true);
  worker.postMessage(message, transfer);
}
function showResult(result) {
  lastResult = result; renderedRevision = active.revision;
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = URL.createObjectURL(new Blob([result.svg], {type:'image/svg+xml'}));
  $('drawing-image').src = resultURL;
  $('drawing-image').alt = `${meta[active.settings.method].name} drawing of ${active.settings.source_name}`;
  setView(currentView);
  $('paper-preview').style.aspectRatio = `${result.width_mm}/${result.height_mm}`;
  const dots = ['points','voronoi'].includes(active.settings.method);
  $('drawing-stats').textContent = `${result.marks.toLocaleString()} ${dots ? 'dots' : 'strokes'} · ${active.settings.page.paper.toUpperCase()} · ${active.settings.page.stroke_mm.toFixed(2)} mm ${dots ? 'dots' : 'pen'}`;
  $('canvas-label').textContent = `${meta[active.settings.method].name.toUpperCase()} / ${active.settings.source_name.toUpperCase()}`;
  $('layer-legend').replaceChildren();
  for (const layer of result.layers) {
    const item = document.createElement('span'), swatch = document.createElement('i');
    swatch.style.background = layer.color;
    item.append(swatch, document.createTextNode(`${layer.name} · ${layer.count.toLocaleString()}`));
    $('layer-legend').append(item);
  }
  badge(result.marks ? 'Your drawing' : 'No marks');
  status(result.marks ? `Ready in ${result.seconds.toFixed(1)}s · ${result.working_dimensions.join(' × ')} working pixels · Your photo stays on this device.` : 'No marks at these settings. Enable a color layer, lower the cutoff, or try a different image property.');
  setDownloads(result.marks > 0);
}
function startEngine() {
  if (worker) worker.terminate();
  ready = false; busy = false; exporting = false; sentSourceVersion = -1;
  $('retry').hidden = true; setDownloads(false); updateRenderButton();
  worker = new Worker('./engine.js');
  worker.onerror = () => engineFailed('The drawing tools could not start. Check your connection and retry.');
  worker.onmessage = ({data}) => {
    if (data.type === 'loading') status(data.message, true);
    if (data.type === 'ready') {
      ready = true; updateRenderButton();
      status(imageBuffer ? 'Drawing tools ready. Everything runs on your device.' : 'Drawing tools ready. Choose a photo to begin.');
      if (imageBuffer) runRender();
    }
    if (data.type === 'fatal') engineFailed(data.message);
    if (data.type === 'result' && data.id === active?.id) {
      busy = false;
      if (active.revision === revision) showResult(data.result);
      else { badge('Previous drawing'); status('Settings changed. Updating the preview…'); }
      updateRenderButton();
      if (pending && $('auto-update').checked) runRender();
      else if (active.revision !== revision) status('Settings changed. Click Update drawing when you are ready.');
    }
    if (data.type === 'error') {
      busy = false; exporting = false; pending = false;
      badge('Needs an update'); status(data.message || 'Could not make that drawing. Try less detail.', false, true);
      setDownloads(false); updateRenderButton();
    }
    if (data.type === 'exported') {
      exporting = false;
      const binary = atob(data.content), bytes = new Uint8Array(binary.length);
      for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      download(new Blob([bytes], {type:data.kind === 'png' ? 'image/png' : 'application/zip'}), `${downloadStem()}.${data.kind}`);
      updateRenderButton();
      if (renderedRevision === revision) {setDownloads(true); status('Your files are ready. Keep experimenting.');}
      if (pending && $('auto-update').checked) runRender();
    }
  };
}
function engineFailed(message) {
  ready = false; busy = false; exporting = false;
  status(message, false, true); $('retry').hidden = false;
  badge('Tools unavailable'); updateRenderButton(); setDownloads(false);
}
function downloadStem() {
  return `${(lastResult?.settings.source_name || 'photo').replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]+/gi,'-').slice(0,80)}-${lastResult?.settings.method || method}`;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function exportFile(kind) {
  if (!lastResult || renderedRevision !== revision || busy || exporting) return;
  if (kind === 'svg') { download(new Blob([lastResult.svg], {type:'image/svg+xml'}), downloadStem()+'.svg'); return; }
  exporting = true; setDownloads(false); updateRenderButton();
  status(kind === 'zip' ? 'Preparing SVG, PNG, settings, and color layers…' : 'Preparing your high-resolution PNG…', true);
  worker.postMessage({type:'export',kind,id:++sequence});
}
function formatNumber(value, step) {
  return Number.isInteger(step) ? String(value) : Number(value).toFixed(step < .1 ? 2 : 1);
}
function makeSelect(labelText, key, options, value, callback) {
  const label = document.createElement('label'); label.className = 'field';
  label.append(document.createTextNode(labelText));
  const select = document.createElement('select'); select.id = 'option-'+key;
  for (const [name,val] of options) {const option = document.createElement('option'); option.textContent=name;option.value=String(val);select.append(option);}
  select.value=String(value);
  select.addEventListener('change',()=>callback(select.value));
  label.append(select); $('special-controls').append(label);
}
function specialControls() {
  $('special-controls').replaceChildren();
  const properties = [['Darkness','darkness'],['Brightness','brightness'],['Edge strength','edges'],['Color saturation','saturation']];
  if (['points','voronoi','circles','scribble','terrain3d'].includes(method)) {
    const label = {points:'Dots from',voronoi:'Dots from',circles:'Size from',scribble:'Shade from',terrain3d:'Height from'}[method];
    makeSelect(label,'property',['points','voronoi'].includes(method) ? [['Automatic','auto'],...properties] : properties,extras[method].property,value=>{extras[method].property=value;markDirty();});
  }
  if (method === 'circles') makeSelect('Circle grid','grid',[['Staggered','staggered'],['Square','square']],extras.circles.grid,value=>{extras.circles.grid=value;markDirty();});
  if (method === 'terrain3d') {
    makeSelect('3D style','style',[['Landscape','landscape'],['City skyline','city']],extras.terrain3d.style,value=>{extras.terrain3d.style=value;renderParameters();markDirty();});
    const label=document.createElement('label');label.className='check-row';
    const check=document.createElement('input');check.type='checkbox';check.id='hide-lines';check.checked=extras.terrain3d.hidden_lines;
    check.addEventListener('change',()=>{extras.terrain3d.hidden_lines=check.checked;markDirty();});
    label.append(check,document.createTextNode('Hide lines behind surfaces'));$('special-controls').append(label);
  }
  if (['channels','ridges'].includes(method)) {
    makeSelect('Trace','feature',[['Automatic','auto'],['Bright subject','bright'],['Dark subject','dark'],['Turquoise / blue','turquoise']],tracing.feature,value=>{tracing.feature=value;markDirty();});
    makeSelect('Image layout','layout',[['Automatic','auto'],['Subject','subject'],['Texture','texture']],tracing.layout,value=>{tracing.layout=value;markDirty();});
    if (method === 'channels') makeSelect('Texture direction','direction',[['Automatic','auto'],['None','none'],['Vertical','vertical'],['Horizontal','horizontal']],tracing.direction,value=>{tracing.direction=value;markDirty();});
    if (method === 'ridges') makeSelect('Relief type','invert',[['Automatic','auto'],['Peaks','false'],['Valleys','true']],extras.ridges.invert,value=>{extras.ridges.invert=value==='auto'?'auto':value==='true';markDirty();});
  }
}
function renderParameters() {
  $('parameters').replaceChildren();
  for (const [name,spec] of Object.entries(definitions[method].params)) {
    if (name==='street_gap' && extras.terrain3d.style!=='city') continue;
    const [title,,low,high,step=1] = spec;
    const label=document.createElement('label');label.className='slider-field';
    const row=document.createElement('span');row.append(document.createTextNode(title));
    const output=document.createElement('output');output.textContent=formatNumber(values[method][name],step);row.append(output);
    const input=document.createElement('input');input.type='range';input.min=low;input.max=high;input.step=step;input.value=values[method][name];input.id='param-'+name;
    input.addEventListener('input',()=>{output.textContent=formatNumber(input.value,step);});
    input.addEventListener('change',()=>{values[method][name]=Number(input.value);presets[method]='Custom';updatePreset();markDirty();});
    label.append(row,input);$('parameters').append(label);
  }
}
function updatePreset() {
  $('preset-label').textContent=presets[method];
  for (const button of document.querySelectorAll('[data-preset]')) {
    const selected=button.dataset.preset===presets[method];button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));
  }
}
function switchMethod(key) {
  method=key;
  for (const card of document.querySelectorAll('.method-card')) {const selected=card.dataset.method===key;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));}
  $('method-description').textContent=meta[key].tip;
  $('stroke').value=['points','voronoi'].includes(method)?pointSize:penSize;
  $('stroke-label').firstChild.textContent=['points','voronoi'].includes(method)?'Dot size':'Pen width';
  $('stroke-out').textContent=Number($('stroke').value).toFixed(2)+' mm';
  specialControls();renderParameters();updatePreset();markDirty();
}
function renderColorControls() {
  const mode=$('color-mode').value;
  $('color-mode-label').textContent={single:'Single ink',subject:'Two colors',bands:$('layer-count').value+' colors'}[mode];
  $('single-ink-row').hidden=mode!=='single';$('multi-color-controls').hidden=mode==='single';
  $('layer-count-row').hidden=mode!=='bands';$('layer-cutoff-row').hidden=mode!=='subject';
  $('layer-palette').replaceChildren();
  const names=mode==='subject'?['Background','Subject']:Array.from({length:Number($('layer-count').value)},(_,i)=>'Tone '+(i+1));
  names.forEach((name,index)=>{
    const row=document.createElement('div');row.className='color-row';
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=visible[index];check.setAttribute('aria-label','Show '+name);
    check.addEventListener('change',()=>{visible[index]=check.checked;markDirty();});label.append(check,document.createTextNode(name));
    const color=document.createElement('input');color.type='color';color.value=palette[index];color.setAttribute('aria-label',name+' color');
    color.addEventListener('change',()=>{palette[index]=color.value;markDirty();});row.append(label,color);$('layer-palette').append(row);
  });
}
async function setImage(file, name) {
  if (file.size>20*1024*1024) throw new Error('Please choose a photo smaller than 20 MB.');
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Please choose a JPG, PNG, or WebP photo.');
  const url=URL.createObjectURL(file), image=new Image();
  try {
    image.src=url;await image.decode();
    if (image.naturalWidth<2 || image.naturalHeight<2) throw new Error('Choose a photo at least 2 × 2 pixels.');
    if (image.naturalWidth*image.naturalHeight>50000000) throw new Error('Please resize photos larger than 50 megapixels first.');
    const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.round(image.naturalWidth*scale));canvas.height=Math.max(2,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw new Error('This image could not be decoded. Please try another photo.');
    imageBuffer=await blob.arrayBuffer();sourceVersion++;sourceName=name;
    if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(blob);
    $('source-thumb').src=sourceURL;$('source-thumb').alt='Source photo: '+name;$('photo-image').src=sourceURL;$('photo-image').alt='Original photo: '+name;
    $('source-thumb').hidden=false;setView(currentView);
    $('source-name').textContent=name+' · '+image.naturalWidth+' × '+image.naturalHeight;
    $('zoom').value='1';setZoom();markDirty();updateRenderButton();
    if(ready && !$('auto-update').checked) status('Photo loaded. Click Update drawing when you are ready.');
  } finally {URL.revokeObjectURL(url);}
}
function setZoom() {
  $('page-wrap').style.width=(Number($('zoom').value)*100)+'%';
  if($('zoom').value==='1') {$('preview-stage').scrollLeft=0;$('preview-stage').scrollTop=0;}
}
function setView(view) {
  currentView=view;$('drawing-image').hidden=view!=='drawing'||!resultURL;$('photo-image').hidden=view!=='photo'||!sourceURL;
  $('empty-preview').hidden=Boolean(view==='drawing'?resultURL:sourceURL);
  $('empty-preview').textContent=imageBuffer?'Update the drawing to see your preview.':'Choose a photo to begin.';
  for(const [id,key] of [['drawing-tab','drawing'],['photo-tab','photo']]){$(id).classList.toggle('selected',view===key);$(id).setAttribute('aria-pressed',String(view===key));}
}
function setupEvents() {
  $('render').addEventListener('click',runRender);$('retry').addEventListener('click',startEngine);
  $('auto-update').addEventListener('change',()=>{if($('auto-update').checked && renderedRevision!==revision)scheduleRender();});
  $('photo-input').addEventListener('change',async event=>{const file=event.target.files?.[0];if(file){try{await setImage(file,file.name);}catch(error){status(error.message,false,true);}}event.target.value='';});
  const upload=$('upload-zone');
  for(const name of ['dragenter','dragover'])upload.addEventListener(name,event=>{event.preventDefault();upload.classList.add('dragging');});
  for(const name of ['dragleave','drop'])upload.addEventListener(name,event=>{event.preventDefault();upload.classList.remove('dragging');});
  upload.addEventListener('drop',async event=>{const file=event.dataTransfer.files[0];if(file){try{await setImage(file,file.name);}catch(error){status(error.message,false,true);}}});
  for(const button of document.querySelectorAll('[data-preset]'))button.addEventListener('click',()=>{
    const name=button.dataset.preset;values[method]=Object.fromEntries(Object.entries(definitions[method].params).map(([key,spec])=>[key,spec[1]]));
    Object.assign(values[method],definitions[method].presets[name]||{});presets[method]=name;renderParameters();updatePreset();markDirty();
  });
  for(const id of ['color-mode','layer-count'])$(id).addEventListener('change',()=>{renderColorControls();markDirty();});
  for(const id of ['layer-source','ink-color','resolution','downsample','invert','paper','orientation'])$(id).addEventListener('change',()=>{$('paper-label').textContent=$('paper').value.toUpperCase();markDirty();});
  for(const id of ['brightness','contrast','margin','stroke','layer-cutoff']){
    const display=()=>{$(id+'-out').textContent=(id==='margin'?$(id).value:Number($(id).value).toFixed(2))+(['margin','stroke'].includes(id)?' mm':'');};
    $(id).addEventListener('input',display);$(id).addEventListener('change',()=>{display();if(id==='stroke'){if(['points','voronoi'].includes(method))pointSize=Number($(id).value);else penSize=Number($(id).value);}markDirty();});
  }
  $('zoom').addEventListener('change',setZoom);$('fit').addEventListener('click',()=>{$('zoom').value='1';setZoom();});
  $('drawing-tab').addEventListener('click',()=>setView('drawing'));$('photo-tab').addEventListener('click',()=>setView('photo'));
  for(const [id,kind] of [['download-svg','svg'],['download-png','png'],['download-all','zip']])$(id).addEventListener('click',()=>exportFile(kind));
  $('pin').addEventListener('click',()=>{
    if(!lastResult)return;if(pinnedURL)URL.revokeObjectURL(pinnedURL);
    pinnedURL=URL.createObjectURL(new Blob([lastResult.svg],{type:'image/svg+xml'}));$('pinned-image').src=pinnedURL;
    $('pinned-label').textContent=meta[lastResult.settings.method].name+' · '+lastResult.marks.toLocaleString()+' marks';$('comparison').hidden=false;toast('Drawing pinned below for comparison.');
  });
  $('clear-pin').addEventListener('click',()=>{$('comparison').hidden=true;if(pinnedURL)URL.revokeObjectURL(pinnedURL);pinnedURL=null;});
  $('help-open').addEventListener('click',()=>$('help-dialog').showModal());
  for(const id of ['help-close','help-done'])$(id).addEventListener('click',()=>$('help-dialog').close());
  $('help-dialog').addEventListener('click',event=>{if(event.target===$('help-dialog')){const rect=$('help-dialog').getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)$('help-dialog').close();}});
  $('share').addEventListener('click',async()=>{
    const url=location.origin+location.pathname;
    try {if(navigator.share){await navigator.share({title:'Photo / Ink',text:'Turn your photos into drawings.',url});}else{await navigator.clipboard.writeText(url);toast('Studio link copied. Share it with someone creative.');}}
    catch(error){if(error.name!=='AbortError')toast('Share this address: '+url);}
  });
}
async function boot() {
  try {
    const response=await fetch('./methods.json');if(!response.ok)throw new Error('The drawing styles could not load. Please refresh.');definitions=await response.json();
    for(const [key,definition] of Object.entries(definitions)){values[key]=Object.fromEntries(Object.entries(definition.params).map(([name,spec])=>[name,spec[1]]));presets[key]='Balanced';}
    Object.assign(values.points,definitions.points.presets.Detailed);presets.points='Detailed';
    for(const [key,entry] of Object.entries(meta)){
      const button=document.createElement('button');button.className='method-card';button.dataset.method=key;button.innerHTML=svgIcon(entry.icon);button.append(document.createTextNode(entry.name));
      button.addEventListener('click',()=>switchMethod(key));$('method-grid').append(button);
    }
    setupEvents();renderColorControls();switchMethod('points');setView('drawing');startEngine();
  } catch(error){status(error.message,false,true);$('render').textContent='Please refresh';}
}
boot();
