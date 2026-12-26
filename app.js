'use strict';
const $=id=>document.getElementById(id), screen=$('screen'), brush=screen.getContext('2d');
const zoomInput=$('liveZoom'), zoomValue=$('liveZoomValue');
let zoomInCaptureSupported=typeof HTMLCanvasElement.prototype.captureStream==='function';
let zoomCurrent=1,lastZoomFrame=0,nativeZoomSession=null;
const zoomTarget=()=>zoomInCaptureSupported&&zoomInput?Number(zoomInput.value)||1:1;
const readNativeZoom=t=>{const z=t?.getSettings?.().zoom;return Number.isFinite(z)&&z>0?z:null};
function refreshZoom(){
 if(!zoomInput)return;
 const value=(zoomInCaptureSupported?zoomTarget():nativeZoomSession?.actual??1).toFixed(2);
 zoomInput.setAttribute('aria-valuetext',value+' times');zoomValue.value=value+'×';
}
function setupZoom(track){
 if(!zoomInput)return;
 const cap=track?.getCapabilities?.()?.zoom, actual=readNativeZoom(track);
 const minimum=actual!==null&&Number.isFinite(cap?.min)&&Number.isFinite(cap?.max)&&cap.min<1&&cap.max>=1?Math.max(.5,Math.ceil(cap.min*100)/100):1;
 nativeZoomSession={track,actual:actual??1,minimum,pending:false};
 const desired=Number(zoomInput.value)||1;
 zoomInput.min=String(minimum);zoomInput.value=String(Math.max(minimum,desired));
 refreshZoom();updateNativeZoom();
}
function updateNativeZoom(){
 const session=nativeZoomSession;
 if(!session||!zoomInput||!zoomInCaptureSupported||session.minimum>=1||session.pending)return;
 const wanted=clamp(zoomTarget(),session.minimum,1);
 if(Math.abs(wanted-session.actual)<.005)return;
 session.pending=true;const before=session.actual;
 Promise.resolve().then(()=>session.track.applyConstraints({advanced:[{zoom:wanted}]})).then(()=>{
   if(nativeZoomSession!==session)return;
   const actual=readNativeZoom(session.track);if(actual===null)throw Error('Camera zoom setting unavailable');
   session.actual=actual;
   if(Math.abs(wanted-actual)>.025&&zoomTarget()<1&&Math.abs(wanted-zoomTarget())<.01){
     if(Math.abs(actual-before)<.005&&actual>=.995)throw Error('Wider camera view unavailable');
     zoomInput.value=String(clamp(actual,session.minimum,1));refreshZoom();
   }
 }).catch(()=>{
   if(nativeZoomSession!==session)return;
   session.minimum=1;zoomInput.min='1';if(zoomTarget()<1)zoomInput.value='1';refreshZoom();
 }).finally(()=>{
   if(nativeZoomSession!==session)return;
   session.pending=false;
   if(Math.abs(before-session.actual)>.002)updateNativeZoom();
 });
}
function zoomCrop(){
 if(!zoomInCaptureSupported)return 1;
 const native=nativeZoomSession?.actual??1, target=zoomTarget();
 return Math.max(1,target/(nativeZoomSession?.pending&&target>=1?Math.max(1,native):native));
}
const makeVideo=()=>{const v=document.createElement('video');v.playsInline=true;v.setAttribute('playsinline','');v.preload='auto';return v};
const state={then:null,now:null,live:null,viewImported:false,rec:null,tab:'align',busy:false,tick:0,at:0,out:null,graph:null,marks:{Then:null,Now:null}};
const num=(id,fallback=0)=>Number.isFinite($(id).valueAsNumber)?$(id).valueAsNumber:fallback;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)), say=s=>$('status').textContent=s;
const mediaURL=f=>URL.createObjectURL(f);
const oldVideo=()=>state.then?.kind==='video';
const modern=()=>state.viewImported&&state.now?state.now.el:state.live?.el||state.now?.el;
const nowTime=()=>clamp(num('nowStart'),0,Math.max(0,(state.now?.el.duration||0)-.5));
const thenTime=()=>clamp(num('thenStart'),0,Math.max(0,(state.then?.el.duration||0)-.5));
const stack=()=>$('layout').value==='stack';
function length(){let t=Math.min(30,Math.max(.5,num('length',6)),(state.now?.el.duration||0)-nowTime());if(oldVideo())t=Math.min(t,state.then.el.duration-thenTime());return Math.max(0,t);}
const noteText=()=>$('note').value.trim();
const noteLength=()=>noteText()?Math.max(4,Math.ceil(noteText().split(/\s+/).length/3)+1):0;
const total=()=>length()+noteLength();
function fadeTiming(){const span=Math.max(0,length()),fade=Math.min(span,Math.max(.25,num('fade',2)));const hold=state.then?.kind==='photo'?clamp(num('hold',2),0,Math.min(10,Math.max(0,span-fade))):0;return {hold,fade};}
function waitMedia(el,ev,act,ms=10000){return new Promise((resolve,reject)=>{
 let timeout; const clean=()=>{clearTimeout(timeout);el.removeEventListener(ev,ok);el.removeEventListener('error',bad)};
 const ok=()=>{clean();resolve()};const bad=()=>{clean();reject(new Error('The browser could not read this media. Try a JPEG photo or an MP4 clip.'));};
 el.addEventListener(ev,ok,{once:true});el.addEventListener('error',bad,{once:true});timeout=setTimeout(bad,ms);try{act()}catch(e){clean();reject(e)}
})}
async function seek(v,time){if(!v||!Number.isFinite(time))return;const at=clamp(time,0,Math.max(0,v.duration-.015));if(Math.abs(v.currentTime-at)<.032&&v.readyState>=2)return;await waitMedia(v,'seeked',()=>v.currentTime=at,3500)}
async function asset(src,kind,name,blob){
 const el=kind==='photo'?new Image():makeVideo();if(kind==='video')el.muted=true;
 if(kind==='photo')await waitMedia(el,'load',()=>el.src=src);
 else{
  el.setAttribute('aria-hidden','true');el.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.append(el);
  try{
   await waitMedia(el,'loadedmetadata',()=>{el.src=src;el.load()},15000);
   if(el.readyState<2)await waitMedia(el,'loadeddata',()=>{
    if(Number.isFinite(el.duration)&&el.duration>.06)el.currentTime=.03;
    el.play().catch(()=>{});
   },10000);
   el.pause();
  }catch(e){el.pause();el.removeAttribute('src');el.load();el.remove();throw e}
 }
 if(kind==='video'&&!Number.isFinite(el.duration)) {
   // Some locally recorded WebM files omit a duration until the media is scanned.
   await waitMedia(el,'durationchange',()=>el.currentTime=1e10,4000).catch(()=>{});
   if(!Number.isFinite(el.duration)){el.pause();el.removeAttribute('src');el.load();el.remove();throw Error('This clip has no readable duration. Try exporting it as an MP4 and importing again.');}
   await seek(el,0);
 }
 return {el,kind,name,src,blob};
}
function detach(a){if(!a)return;if(a.kind==='video'){a.el.pause();a.el.removeAttribute('src');a.el.load();a.el.remove()}if(a.src.startsWith('blob:')) URL.revokeObjectURL(a.src)}
function clearGraph(){if(state.graph){state.graph.ctx.close().catch(()=>{});state.graph=null}}
function clearResult(){if(state.out){$('output').pause();$('output').removeAttribute('src');$('output').load();URL.revokeObjectURL(state.out.url);state.out=null}$('result').hidden=true}
function resetTune(){for(const [id,v] of Object.entries({shiftX:0,shiftY:0,scale:100,turn:0}))$(id).value=v}
function replace(kind,a){closeMatch(true);if(kind==='now')clearGraph();detach(state[kind]);state[kind]=a;clearResult();resetTune();state.at=0;$(kind+'Start').value=0;sync()}
async function loadFile(kind,file){if(!file||state.busy||state.rec)return;const url=mediaURL(file);try{
 setBusy(true);stopPreview();say('Opening '+(kind==='then'?'Then reference':'Now clip')+'…');const picture=file.type.startsWith('image/')||/\.(jpe?g|png|webp|heic|gif|avif)$/i.test(file.name);
 if(kind==='now'&&picture)throw Error('Choose a video for Now.');
 const a=await asset(url,picture?'photo':'video',file.name,file);if(kind==='now')state.viewImported=true;replace(kind,a);say(kind==='then'?(state.live?'Reference loaded. The camera is ready.':'Reference loaded. Start the camera or import a new clip.'):'Now clip loaded. Align it, then open Finish & save.');
 }catch(e){URL.revokeObjectURL(url);say(e.message)}finally{setBusy(false);recoverCamera()}
}
function dimensions(el){return el?[el.videoWidth||el.naturalWidth||0,el.videoHeight||el.naturalHeight||0]:[0,0]}
function frameSize(isStack=false){const [w,h]=dimensions(state.then?.el||modern());const ratio=clamp(w/h||16/9,.33,3);const limit=isStack?520:960;let width=Math.min(960,limit*ratio),height=width/ratio;return [Math.max(2,Math.round(width/2)*2),Math.max(2,Math.round(height/2)*2)]}
function drawAsset(ctx,el,w,h,adjust=false,tune=adjust){const [iw,ih]=dimensions(el);if(!iw||!ih||(el.tagName==='VIDEO'&&el.readyState<2))return;
 ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
 const fit=(adjust?Math.max:Math.min)(w/iw,h/ih)*(tune?num('scale',100)/100:1)*(el===state.live?.el?zoomCurrent:1);
 ctx.translate(w/2+(tune?w*num('shiftX')/100:0),h/2+(tune?h*num('shiftY')/100:0));
 if(tune)ctx.rotate(num('turn')*Math.PI/180);
 ctx.drawImage(el,-iw*fit/2,-ih*fit/2,iw*fit,ih*fit);ctx.restore();
}
function caption(ctx,id,w,h,alpha=1){const val=$(id).value.trim();if(!val||alpha<=0)return;ctx.save();ctx.globalAlpha=alpha;const p=w*.028;ctx.font='600 '+Math.max(12,w*.034)+'px system-ui';ctx.textAlign='right';ctx.textBaseline='middle';const tw=Math.min(w-4*p,ctx.measureText(val).width);
 ctx.fillStyle='#171512e8';ctx.fillRect(w-2*p-tw,p,tw+p,p*1.95);ctx.fillStyle='#fff2de';ctx.fillText(val,w-p*1.5,p*1.98,w-4*p);ctx.restore();
}
function paperCard(ctx,w,h,text){
 const pad=Math.max(7,Math.round(Math.min(w,h)*.065)),width=w-2*pad,height=h-2*pad;
 ctx.save();const g=ctx.createLinearGradient(pad,pad,w-pad,h-pad);g.addColorStop(0,'#f7ecda');g.addColorStop(.55,'#f0e3cc');g.addColorStop(1,'#e8d7b8');
 ctx.fillStyle=g;ctx.fillRect(pad,pad,width,height);ctx.strokeStyle='#ae9170';ctx.lineWidth=Math.max(1,pad*.09);ctx.strokeRect(pad+2,pad+2,width-4,height-4);
 const margin=Math.max(10,width*.09),max=width-2*margin;let font=Math.round(Math.min(width/19,height/6)),lines=[];
 const wrap=()=>{
   lines=[];const fits=x=>ctx.measureText(x).width<=max;
   for(const para of text.split(/\n/)){let cur='';for(const word of para.trim().split(/\s+/)){
     if(!word)continue;
     if(fits(cur?cur+' '+word:word)){cur=cur?cur+' '+word:word;continue}
     if(cur){lines.push(cur);cur=''}
     if(fits(word)){cur=word;continue}
     for(const ch of word){if(cur&&!fits(cur+ch)){lines.push(cur);cur=''}cur+=ch}
   }lines.push(cur);}
 };
 for(;font>=5;font--){ctx.font=font+'px "Courier New", monospace';wrap();if(lines.length*font*1.42<height*.74)break}
 ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle='#30251b';const step=font*1.42;
 lines.forEach((line,i)=>ctx.fillText(line,pad+margin,pad+height/2+(i-(lines.length-1)/2)*step,max));
 ctx.restore()
}
function composite(c,ctx,t,editing){const stacked=!editing&&stack()&&state.then&&state.now;const [w,h]=frameSize(!!stacked);
 const gap=stacked?Math.max(4,Math.round(w*.012/2)*2):0;const full=stacked?2*h+gap:h;
 if(c.width!==w||c.height!==full){c.width=w;c.height=full}ctx.fillStyle='#11100e';ctx.fillRect(0,0,w,full);
 if(!editing&&noteLength()&&t>=length()){paperCard(ctx,w,full,noteText());return}
 const a=state.then?.el,b=editing?modern():state.now?.el;
 if(editing){if(!b){drawAsset(ctx,a,w,h);return}drawAsset(ctx,b,w,h,true,!state.live);ctx.globalAlpha=num('opacity',40)/100;drawAsset(ctx,a,w,h);ctx.globalAlpha=1;return;}
 if(stacked){drawAsset(ctx,a,w,h);caption(ctx,'thenCaption',w,h);ctx.save();ctx.translate(0,h+gap);drawAsset(ctx,b,w,h,true);caption(ctx,'nowCaption',w,h);ctx.restore();return}
 drawAsset(ctx,a,w,h);if(!b){caption(ctx,'thenCaption',w,h);return}
 const timing=fadeTiming(),mix=timing.fade?clamp((t-timing.hold)/timing.fade,0,1):0;
 // Paint a full Now layer, including its black backing, so reframing never leaks the old image after the fade.
 ctx.save();ctx.globalAlpha=a?mix:1;ctx.fillStyle='#11100e';ctx.fillRect(0,0,w,h);ctx.restore();
 ctx.globalAlpha=a?mix:1;drawAsset(ctx,b,w,h,true);ctx.globalAlpha=1;
 // Compose the full layer once rather than accumulating translucency across transitions.
 if(a&&mix<1){if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}layerCtx.fillStyle='#11100e';layerCtx.fillRect(0,0,w,h);drawAsset(layerCtx,b,w,h,true);ctx.fillStyle='#11100e';ctx.fillRect(0,0,w,h);drawAsset(ctx,a,w,h);ctx.globalAlpha=mix;ctx.drawImage(layer,0,0);ctx.globalAlpha=1}
 caption(ctx,'thenCaption',w,h,1-mix);caption(ctx,'nowCaption',w,h,mix);
}
const layer=document.createElement('canvas'),layerCtx=layer.getContext('2d');
function sync(){
 const t=state.then,n=state.now,l=state.live;
 $('thenName').textContent=t?.name||'Nothing loaded';$('nowName').textContent=l&&!state.viewImported?'Live preview':n?.name||'Nothing recorded or imported';
 $('referenceTools').hidden=!oldVideo();$('thenStartLabel').hidden=!oldVideo();$('fadeLabel').hidden=stack();$('holdLabel').hidden=stack()||t?.kind!=='photo';$('matchPanel').hidden=!stack()||!oldVideo()||!n;
 $('cameraStatus').textContent=state.rec?'Recording':l?'Camera on':starting?'Opening camera…':'Camera off';$('camera').disabled=starting||!!l||state.busy||!!state.rec;$('stopCamera').hidden=!l;$('stopCamera').disabled=!!state.rec||state.busy;
 if(zoomInput)zoomInput.disabled=!l||state.busy||!zoomInCaptureSupported;
 $('record').disabled=!l||state.busy;$('record').classList.toggle('active',!!state.rec);$('record').lastElementChild.textContent=state.rec?'Stop recording':'Record video';
 for(const id of ['loadThen','loadNow','sample','finishTab','alignTab','mic','refPlay'])$(id).disabled=state.busy||!!state.rec;
 $('clean').disabled=!n||state.busy;$('play').disabled=!t||!n||state.busy||length()<.3;$('export').disabled=$('play').disabled;
 $('empty').hidden=!!(t||n||l);$('opacityText').value=num('opacity',40)+'%';
 $('refTime').max=oldVideo()?Math.max(0,t.el.duration-.02):0;$('refText').value=(oldVideo()?t.el.currentTime:0).toFixed(1)+' s';
 if(oldVideo()&&document.activeElement!==$('refTime'))$('refTime').value=t.el.currentTime;
 $('refPlay').textContent=oldVideo()&&!t.el.paused?'Pause old clip':'Play old clip';
 $('scrub').max=t&&n?total():0;$('scrub').value=state.at;$('reviewTime').value=state.at.toFixed(1)+' s';
 const timing=fadeTiming();
 const info=t&&n?'Comparison: '+length().toFixed(1)+' seconds of footage'+(noteLength()?' + '+noteLength()+'-second end note':'')+'.'+(!stack()&&t.kind==='photo'&&timing.hold>0?' Photo holds for '+timing.hold.toFixed(2).replace(/\.?0+$/,'')+' s.':''):'Load both a Then reference and a Now clip to make a comparison.';
 if($('duration').textContent!==info)$('duration').textContent=info;
}
function setBusy(yes){state.busy=yes;for(const id of ['layout','sound','thenStart','nowStart','length','fade','thenCaption','nowCaption','hold','note','scrub','markThen','markNow','clearMarks'])$(id).disabled=yes;sync();updateMarks()}
function stopPreview(){state.tick=0;state.now?.el.pause();if(oldVideo())state.then.el.pause();$('play').textContent='Play preview';if(state.graph)state.graph.monitor.gain.value=0;sync()}
function stopLive(){if(!state.live)return;const {stream,el}=state.live;state.live=null;nativeZoomSession=null;zoomCurrent=1;stream.getTracks().forEach(t=>t.stop());el.srcObject=null;el.remove();sync()}
async function tab(t){if(state.busy||state.rec)return;stopPreview();if(t==='finish')stopLive();else closeMatch();state.tab=t;state.at=0;
 for(const id of ['align','finish']){$(id).hidden=id!==t;$(id+'Tab').setAttribute('aria-pressed',String(id===t))}
 $('viewLabel').textContent=t==='align'?'Alignment viewer':'Comparison preview';sync();
 if(t==='finish')try{await seekBoth(0)}catch(e){say(e.message)}
 else if(cameraWanted&&!state.live)camera().catch(()=>{});
}
function pickMime(){const strings=['video/mp4;codecs=avc1.42001f,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'];return strings.find(x=>MediaRecorder.isTypeSupported?.(x))||''}
function recorder(stream,opts={}){const mime=pickMime();try{return new MediaRecorder(stream,{...opts,...(mime?{mimeType:mime}:{})})}catch{return new MediaRecorder(stream,opts)}}
function collect(rec){const bins=[];return new Promise((ok,no)=>{rec.ondataavailable=e=>{if(e.data?.size)bins.push(e.data)};rec.onerror=e=>no(e.error||Error('Recording did not complete.'));rec.onstop=()=>{const type=rec.mimeType||bins[0]?.type||'video/webm';const out=new Blob(bins,{type:type.split(';')[0]});out.size?ok(out):no(Error('The recording was empty. Try again.'))}})}
let starting=false, cameraWanted=true, resumeFromCache=false;
const videoSettings={facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}};
async function camera(){
 if(starting||state.live||state.tab!=='align'||document.hidden)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){cameraWanted=false;say('To record, open this page directly in Safari or Chrome. You can also import a clip.');return}
 cameraWanted=true;starting=true;sync();let stream,el;const sound=$('mic').checked;
 try{
   try{stream=await navigator.mediaDevices.getUserMedia({video:videoSettings,audio:sound})}
   catch(e){if(!sound||!['NotAllowedError','NotFoundError','NotReadableError','OverconstrainedError'].includes(e.name))throw e;stream=await navigator.mediaDevices.getUserMedia({video:videoSettings,audio:false})}
   if(!cameraWanted||state.tab!=='align'){stream.getTracks().forEach(t=>t.stop());return}
   el=makeVideo();el.muted=true;el.autoplay=true;el.setAttribute('aria-hidden','true');el.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
   document.body.append(el);
   await waitMedia(el,'loadeddata',()=>{el.srcObject=stream;el.play().catch(()=>{})});
   if(!cameraWanted||state.tab!=='align'){stream.getTracks().forEach(t=>t.stop());el.srcObject=null;el.remove();return}
   state.live={stream,el};setupZoom(stream.getVideoTracks()[0]);
   for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(state.live?.stream===stream)recoverCamera()});
   await el.play().catch(()=>{});
   if(sound&&!stream.getAudioTracks().length){$('mic').checked=false;if(!state.busy)say('Camera ready. Microphone unavailable, so this clip will be silent.')}
   else if(!state.busy)say('Camera ready. Line up your shot, then tap the red button.');
 }catch(e){stream?.getTracks().forEach(t=>t.stop());if(el){el.srcObject=null;el.remove()}cameraWanted=false;if(!state.busy)say('Camera didn’t open. Tap Start camera to try again, or check this site’s camera permission in Safari.')}
 finally{starting=false;sync()}
}
function recoverCamera(){
 if(!cameraWanted||document.hidden||state.busy||state.rec||state.tab!=='align'||!state.live)return;
 const {stream,el}=state.live;
 if(!stream.getVideoTracks().some(t=>t.readyState==='live')){stopLive();camera().catch(()=>{})}
 else if(el.paused)el.play().catch(()=>{say('Tap the viewfinder to resume the camera.')});
}
// Use a separate clean canvas: the historical overlay and viewfinder guides never reach the new clip.
function makeZoomCapture(el){
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(2,el.videoWidth&~1);canvas.height=Math.max(2,el.videoHeight&~1);
 const ctx=canvas.getContext('2d',{alpha:false});
 const paint=()=>{if(el.readyState<2)return;const w=el.videoWidth/zoomCurrent,h=el.videoHeight/zoomCurrent;ctx.drawImage(el,(el.videoWidth-w)/2,(el.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height)};
 paint();
 const track=canvas.captureStream(30).getVideoTracks()[0];if(!track)throw Error('Zoom recording is not available in this browser.');
 let raf=0;const draw=()=>{paint();raf=requestAnimationFrame(draw)};raf=requestAnimationFrame(draw);
 return {track,cleanup(){cancelAnimationFrame(raf);track.stop();canvas.width=canvas.height=2;}};
}
if(zoomInput)zoomInput.addEventListener('input',()=>{refreshZoom();updateNativeZoom()});
function record(){
 if(state.rec){if(state.rec.state==='recording')state.rec.stop();return}
 if(!state.live||state.busy)return;
 const stream=state.live.stream;
 if(!stream.getVideoTracks().some(t=>t.readyState==='live')){recoverCamera();say('Reconnecting the camera. Tap Record again when the preview returns.');return}
 let zoomCapture;
 try{
   const audio=$('mic').checked?stream.getAudioTracks().filter(t=>t.readyState==='live'):[];
   let rec;
   if(zoomInput&&zoomInCaptureSupported){
    try{zoomCapture=makeZoomCapture(state.live.el);rec=recorder(new MediaStream([zoomCapture.track,...audio]));rec.start()}
    catch(e){zoomCapture?.cleanup();zoomCapture=null;zoomInCaptureSupported=false;zoomCurrent=1;zoomInput.value=String(nativeZoomSession?.actual??1);refreshZoom();rec=null;}
   }
   if(!rec){
    const raw=new MediaStream([...stream.getVideoTracks(),...audio]);
    try{rec=recorder(raw);rec.start()}
    catch(e){rec=new MediaRecorder(raw);rec.start()}
   }
   const data=collect(rec);state.viewImported=false;state.rec=rec;
   const max=setTimeout(()=>{if(rec.state==='recording')rec.stop()},30000);sync();say(zoomInput&&!zoomInCaptureSupported?'Recording the camera view. Zoom isn’t available in this browser.':'Recording the clean camera feed. Tap Stop when ready.');
   data.then(async blob=>{clearTimeout(max);zoomCapture?.cleanup();zoomCapture=null;const url=mediaURL(blob);try{const a=await asset(url,'video','Recorded Now clip',blob);replace('now',a);say('Recording ready. Open Finish & save to make your comparison.')}catch(e){URL.revokeObjectURL(url);say(e.message)}})
   .catch(e=>say(e.message)).finally(()=>{clearTimeout(max);zoomCapture?.cleanup();state.rec=null;sync();recoverCamera()});
 }catch(e){zoomCapture?.cleanup();state.rec=null;sync();say('Couldn’t start recording. '+(e.message||'Try again.'))}
}
function graph(use){const v=state.now.el;if(!use){v.muted=true;if(state.graph){state.graph.monitor.gain.value=0;state.graph.send.gain.value=0;}return null}
 if(!state.graph){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Audio mixing unavailable. Turn off Use Now sound to export.');
 const ctx=new C(),source=ctx.createMediaElementSource(v),monitor=ctx.createGain(),send=ctx.createGain(),dest=ctx.createMediaStreamDestination();
 source.connect(monitor);monitor.connect(ctx.destination);source.connect(send);send.connect(dest);state.graph={ctx,monitor,send,dest}}
 v.muted=false;state.graph.ctx.resume().catch(()=>{});return state.graph;
}
function pauseMatch(){for(const id of ['matchThen','matchNow'])$(id).pause()}
function updateMarks(){
 for(const k of ['Then','Now'])$('mark'+k+'Text').textContent=state.marks[k]==null?'Not marked':state.marks[k].toFixed(2)+' s marked';
 $('syncMoments').disabled=state.busy||state.marks.Then==null||state.marks.Now==null;
}
function closeMatch(reset=false){pauseMatch();$('matchPanel').open=false;if(reset){for(const id of ['matchThen','matchNow']){const v=$(id);if(v.hasAttribute('src')){v.removeAttribute('src');v.load()}}state.marks={Then:null,Now:null};updateMarks()}}
function syncStarts(a,b){const head=Math.min(2,a,b);return [a-head,b-head]}
$('matchPanel').ontoggle=()=>{
 if(!$('matchPanel').open){pauseMatch();return}
 stopPreview();
 for(const [k,asset] of [['Then',state.then],['Now',state.now]]){const v=$('match'+k);if(asset?.kind==='video'&&v.getAttribute('src')!==asset.src)v.src=asset.src;}
};
for(const k of ['Then','Now']){$('mark'+k).onclick=()=>{const v=$('match'+k);if(v.readyState<2){say('Wait for this clip to load, then mark the frame.');return}v.pause();
 const at=v.currentTime;if(v.duration-at<.55){say('Choose a frame with at least half a second of footage after it.');return}
 state.marks[k]=at;updateMarks();say(k+' frame marked.');};
 $('match'+k).onplay=()=>{$('match'+(k==='Then'?'Now':'Then')).pause();};
}
$('clearMarks').onclick=()=>{state.marks={Then:null,Now:null};updateMarks();say('Marks cleared. Current start times haven’t changed.')};
$('syncMoments').onclick=async()=>{if($('syncMoments').disabled)return;stopPreview();closeMatch();clearResult();
 const [a,b]=syncStarts(state.marks.Then,state.marks.Now);
 $('thenStart').value=a.toFixed(3);$('nowStart').value=b.toFixed(3);
 const lead=Math.min(2,state.marks.Then,state.marks.Now);
 if(num('length',6)<lead+.5)$('length').value=lead+.5;
 state.at=lead;try{await seekBoth(lead);say('Frames synced. The preview is parked at your matching moment.');}catch(e){say(e.message)}sync();};
async function seekBoth(t){t=Math.min(t,length());await Promise.all([seek(state.now?.el,nowTime()+t),oldVideo()?seek(state.then.el,thenTime()+t):null])}
async function play(){if(state.tick){stopPreview();return}const n=state.now?.el;if(!n||!state.then)return;
 try{closeMatch();const g=graph($('sound').checked);if(g){g.monitor.gain.value=1;g.send.gain.value=0}
 if(state.at>=total()-.04)state.at=0;await seekBoth(state.at);if(state.at<length())await Promise.all([n.play(),oldVideo()?state.then.el.play():null]);
 state.tick=performance.now()-1000*state.at;$('play').textContent='Pause preview';}catch(e){stopPreview();say(e.message)}}
async function exportVideo(){if(!state.then||!state.now||state.busy)return;if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){say('Comparison video export is not supported in this browser. Try Safari or Chrome.');return}
 stopPreview();closeMatch();clearResult();setBusy(true);let source,rec,raf,max,hiddenEvent;const n=state.now.el;const duration=total(),clipDuration=length();const cv=document.createElement('canvas'),ctx=cv.getContext('2d');
 try{
 const g=graph($('sound').checked);if(g){await g.ctx.resume();g.monitor.gain.value=0;g.send.gain.value=1}
 await seekBoth(0);composite(cv,ctx,0,false);source=cv.captureStream(30);
 const audio=g?.dest.stream.getAudioTracks()||[];const stream=new MediaStream([...source.getVideoTracks(),...audio]);rec=recorder(stream,{videoBitsPerSecond:5000000});
 const data=collect(rec);data.catch(()=>{});say('Making the video. Keep this tab open until it’s ready.');
 let begin=0,backgrounded=false,onCard=false;
 hiddenEvent=()=>{if(document.hidden){backgrounded=true;if(rec.state==='recording')rec.stop()}};
 document.addEventListener('visibilitychange',hiddenEvent);rec.start(300);
 const draw=()=>{const dt=Math.min(duration,(performance.now()-begin)/1000);if(!onCard&&dt>=clipDuration){onCard=true;n.pause();if(oldVideo())state.then.el.pause();if(g)g.send.gain.value=0}composite(cv,ctx,dt,false);if(dt>=duration){if(rec.state==='recording')rec.stop();return}raf=requestAnimationFrame(draw)};
 await Promise.all([n.play(),oldVideo()?state.then.el.play():null]);begin=performance.now();raf=requestAnimationFrame(draw);max=setTimeout(()=>{if(rec.state==='recording')rec.stop()},1000*(duration+1));
 const blob=await data;if(backgrounded)throw Error('Export paused when the tab closed. Keep the app visible and try again.');
 const url=mediaURL(blob);state.out={blob,url};$('output').src=url;$('download').href=url;$('download').download='Then-and-Now.'+ext(blob);$('result').hidden=false;say('Your comparison is ready to preview or save.');$('result').scrollIntoView({block:'nearest'});
 }catch(e){say(e.message||'Could not export this video.')}finally{cancelAnimationFrame(raf);clearTimeout(max);if(hiddenEvent)document.removeEventListener('visibilitychange',hiddenEvent);if(rec?.state==='recording')rec.stop();source?.getTracks().forEach(t=>t.stop());stopPreview();if(state.graph)state.graph.send.gain.value=0;state.at=0;setBusy(false)}
}
const ext=b=>b.type.includes('mp4')?'mp4':b.type.includes('quicktime')?'mov':'webm';
function shareVideo(blob,base,name){if(!blob)return;const filename=name||base+'.'+ext(blob);const f=new File([blob],filename,{type:blob.type});const payload={files:[f]};
 if(navigator.canShare?.(payload)){navigator.share(payload).catch(e=>{if(e.name!=='AbortError')download(blob,filename)});return}
 download(blob,filename);
}
function download(blob,name){const a=document.createElement('a');const url=mediaURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);say('Download requested. Check your browser’s Downloads if it doesn’t open Photos.')}
async function sample(stacked=false){
 if(state.busy||state.rec)return;if((state.then||state.now)&&!confirm('Replace the current photo and video with the sample? Save any new footage you want to keep first.'))return;
 setBusy(true);stopPreview();try{const response=await fetch('sample-now.mp4');if(!response.ok)throw Error('The sample clip could not be loaded.');const blob=await response.blob();const u=mediaURL(blob);
 let ab;try{ab=await Promise.all([asset(stacked?'sample-then.mp4':'sample-then.jpg',stacked?'video':'photo',stacked?'Sample · archival-style video':'Sample · archival-style still'),asset(u,'video','Sample · moving waterfall',blob)])}catch(e){URL.revokeObjectURL(u);throw e}
 state.viewImported=true;replace('then',ab[0]);replace('now',ab[1]);$('layout').value=stacked?'stack':'fade';$('length').value=6;$('fade').value=2;$('hold').value=2;$('note').value='';$('notePanel').open=false;$('thenCaption').value='';$('nowCaption').value='';setBusy(false);await tab('align');say(stacked?'Two sample clips loaded. Open Finish & save to watch them together.':'Sample ready. Adjust the overlay, or open Finish & save to see the fade.');
 }catch(e){say(e.message)}finally{setBusy(false)}
}
$('sample').onclick=()=>$('sampleDialog').showModal();$('samplePhoto').onclick=()=>{$('sampleDialog').close();sample(false)};$('sampleStack').onclick=()=>{$('sampleDialog').close();sample(true)};$('loadThen').onclick=()=>$('thenFile').click();$('loadNow').onclick=()=>$('nowFile').click();
for(const k of ['then','now'])$(k+'File').onchange=e=>{loadFile(k,e.target.files[0]);e.target.value=''};
$('alignTab').onclick=()=>tab('align');$('finishTab').onclick=()=>tab('finish');$('camera').onclick=camera;$('stopCamera').onclick=()=>{cameraWanted=false;stopLive();say('Camera off.')};$('record').onclick=record;
$('mic').onchange=async()=>{if(!state.live)return;const enabled=$('mic').checked, tracks=state.live.stream.getAudioTracks().filter(t=>t.readyState==='live');if(tracks.length){tracks.forEach(t=>{t.enabled=enabled});return}if(!enabled)return;const live=state.live;setBusy(true);try{const sound=await navigator.mediaDevices.getUserMedia({audio:true});for(const t of sound.getAudioTracks()){if(state.live===live)live.stream.addTrack(t);else t.stop()}}catch(e){$('mic').checked=false;say('Microphone not available. The camera is still ready.')}finally{setBusy(false)}};
$('refPlay').onclick=()=>{if(!oldVideo())return;const v=state.then.el;if(v.paused)v.play().catch(e=>say(e.message));else v.pause();sync()};
$('refTime').oninput=()=>{if(oldVideo()){state.then.el.pause();state.then.el.currentTime=num('refTime');}};
$('reset').onclick=resetTune;$('play').onclick=play;$('export').onclick=exportVideo;$('share').onclick=()=>shareVideo(state.out?.blob,'Then-and-Now');
$('clean').onclick=()=>shareVideo(state.now?.blob,'Now-video',state.now?.blob?.name);
$('scrub').oninput=()=>{const t=num('scrub');stopPreview();state.at=t;seekBoth(t).catch(()=>{});sync()};
for(const id of ['layout','thenStart','nowStart','length','fade','hold','thenCaption','nowCaption','sound','note'])$(id).onchange=()=>{stopPreview();if(id==='layout')closeMatch();clearResult();state.at=0;seekBoth(0).catch(()=>{});sync()};
$('note').oninput=()=>{if(state.tick)stopPreview();clearResult();state.at=Math.min(state.at,total());sync()};
screen.addEventListener('click',recoverCamera);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(cameraWanted&&!state.live&&!state.busy&&state.tab==='align')camera().catch(()=>{});else recoverCamera()}});
addEventListener('pagehide',()=>{resumeFromCache=cameraWanted;cameraWanted=false;if(state.rec?.state==='recording')state.rec.stop();stopLive()});
addEventListener('pageshow',e=>{if(e.persisted&&resumeFromCache&&state.tab==='align'){cameraWanted=true;camera().catch(()=>{})}});

let lastPaint=0,lastSync=0;function loop(ms){
 const z=zoomCrop();zoomCurrent+=(z-zoomCurrent)*(1-Math.exp(-Math.min(100,ms-lastZoomFrame)/54));if(Math.abs(z-zoomCurrent)<.0005||matchMedia('(prefers-reduced-motion: reduce)').matches)zoomCurrent=z;lastZoomFrame=ms;
 if(state.tick){const dt=Math.max(0,(ms-state.tick)/1000);state.at=clamp(dt,0,total());if(dt>=length()){state.now.el.pause();if(oldVideo())state.then.el.pause();if(state.graph)state.graph.monitor.gain.value=0}if(dt>=total()-.015){state.at=total();stopPreview()}}
 if(ms-lastPaint>30){lastPaint=ms;composite(screen,brush,state.at,state.tab==='align')}
 if(ms-lastSync>150){lastSync=ms;sync()}
 requestAnimationFrame(loop);
}sync();requestAnimationFrame(loop);if(!document.hidden)camera().catch(()=>{});
