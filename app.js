import {APP_CONFIG} from "./config.js";
import {repository} from "./repository.js";

const $=id=>document.getElementById(id);
const PAGE_SIZE=10;
const ROSTER_CACHE_TTL=8000;
const LIVE_SYNC_INTERVAL_MS=120000;
const rosterCache=new Map();
const formatDate=value=>value?new Intl.DateTimeFormat("es-AR",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(value)):"Fecha a confirmar";
let activeRoom=null,currentProfile=null,toastTimer=null,timerInterval=null,liveSyncInterval=null,liveSyncBusy=false,roomSavePending=false,adminFormDirty=false,lastObservedPhase="none",roomIsRegistered=false;
let communityLinks={whatsappUrl:"",telegramUrl:"",youtubeUrl:""};
let communityLinksDirty=false;
let earningDrafts=new Map();
let earningAnnouncementItems=new Map();
let earningAnnouncementStatus={total:0,pending:0,sending:0,sent:0,failed:0,items:[]};
let earningsPollTimer=null;
let earningsSubmitPending=false;
let roomRosterState={roomId:null,items:[],total:0,nextCursor:null,loading:false,loadFailed:false};
let roomRosterObserver=null;
let adminRosterState={roomId:null,items:[],total:0,nextCursor:null,loading:false};

function phoneDigits(value){return String(value||"").replace(/\D/g,"");}
function usableNickname(value){return typeof value==="string"&&value.length>0;}
function validateProfile(profile){
  const value={
    nickname:typeof profile?.nickname==="string"?profile.nickname:"",
    playerId:String(profile?.playerId??"").trim(),
    whatsapp:phoneDigits(profile?.whatsapp),
    mpAlias:String(profile?.mpAlias??"").trim(),
    shareContact:profile?.shareContact===true
  };
  const missing=[];
  if(!usableNickname(value.nickname))missing.push("nickname");
  if(!value.playerId)missing.push("ID");
  if(!/^\d{10}$/.test(value.whatsapp))missing.push("WhatsApp");
  if(!value.mpAlias)missing.push("alias de Mercado Pago");
  if(!value.shareContact)missing.push("autorización para mostrar tus datos");
  return {value,valid:missing.length===0,missing};
}
function readProfileForm(){
  return {
    nickname:$("nickname").value,
    playerId:$("player-id").value,
    whatsapp:$("whatsapp-number").value,
    mpAlias:$("mp-alias").value,
    shareContact:$("share-contact").checked
  };
}
function sameProfile(a,b){
  const left=validateProfile(a),right=validateProfile(b);
  if(!left.valid||!right.valid)return false;
  return left.value.nickname===right.value.nickname&&
    left.value.playerId===right.value.playerId&&
    left.value.whatsapp===right.value.whatsapp&&
    left.value.mpAlias===right.value.mpAlias&&
    left.value.shareContact===right.value.shareContact;
}
function toDateTimeLocal(value){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return "";
  const pad=part=>String(part).padStart(2,"0");
  return date.getFullYear()+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate())+
    "T"+pad(date.getHours())+":"+pad(date.getMinutes());
}
function roomPhase(room){
  if(!room)return "none";
  if(room.phase==="processing_payments")return "processing_payments";
  return new Date(room.startAt).getTime()<=Date.now()?"playing":"published";
}
function registrationIsOpen(room){
  return !!room&&roomPhase(room)==="published";
}
function renderRegistrationAction(){
  const button=$("register-room");
  if(!button||!activeRoom||button.dataset.loading==="true")return;
  const phase=roomPhase(activeRoom);
  const isOpen=registrationIsOpen(activeRoom);
  const total=Number(activeRoom.registeredCount??roomRosterState.total??0);
  const full=total>=APP_CONFIG.maxPlayersPerRoom;
  const profileReady=validateProfile(currentProfile).valid;
  let label="PAGAR $1.400";
  if(roomIsRegistered)label="YA ESTÁS INSCRIPTO";
  else if(phase==="playing")label="SALA EN JUEGO";
  else if(phase==="processing_payments")label="SALA FINALIZADA";
  else if(full)label="SALA COMPLETA";
  else if(isOpen&&!profileReady)label="COMPLETAR MIS DATOS";
  button.disabled=phase!=="published"||!isOpen||roomIsRegistered||full;
  button.textContent=label;
  if(!button.disabled)button.innerHTML=label+' <span>→</span>';
  const note=$("registration-status-note");
  if(note){
    const credentialsPublished=roomIsRegistered&&activeRoom.credentialsPublished===true&&
      Boolean(activeRoom.gameRoomId)&&Boolean(activeRoom.gameRoomPassword);
    if(roomIsRegistered&&credentialsPublished){
      note.textContent="Tu lugar está confirmado. Ya podés copiar el ID y la contraseña desde esta misma pantalla.";
    }else if(roomIsRegistered&&phase==="processing_payments"){
      note.textContent="Tu lugar quedó registrado. La jornada finalizó y las credenciales no están disponibles.";
    }else if(roomIsRegistered&&phase==="playing"){
      note.textContent="Tu lugar está confirmado. La sala ya comenzó; si todavía no ves las credenciales, contactá a administración.";
    }else if(roomIsRegistered){
      note.textContent="Tu lugar está confirmado. Administración publicará acá el ID y la contraseña cuando la sala esté creada dentro de Free Fire. Solo los jugadores inscriptos pueden verlos.";
    }else if(phase==="playing")note.textContent="La sala ya comenzó.";
    else if(phase==="processing_payments")note.textContent="La jornada finalizó.";
     else if(full)note.textContent="La sala completó sus 48 lugares.";
    else note.textContent="Inscripciones abiertas. Tu lugar se confirma cuando Mercado Pago acredita el pago.";
  }
}
function formatRoomTimer(startAt){
  const target=new Date(startAt).getTime(),now=Date.now();
  if(!Number.isFinite(target))return "HORARIO SIN DEFINIR";
  const seconds=Math.floor(Math.abs(target-now)/1000);
  const hours=String(Math.floor(seconds/3600)).padStart(2,"0");
  const minutes=String(Math.floor(seconds%3600/60)).padStart(2,"0");
  const secs=String(seconds%60).padStart(2,"0");
  return (target>now?"FALTAN ":"JUGANDO +")+hours+":"+minutes+":"+secs;
}
function renderRoomTimers(){
  const phase=roomPhase(activeRoom);
  const value=!activeRoom?"MUY PRONTO: SALAS":phase==="processing_payments"?"PROCESANDO PAGOS":formatRoomTimer(activeRoom.startAt);
  if($("home-timer"))$("home-timer").textContent=value;
  if($("room-timer"))$("room-timer").textContent=value;
  if($("home-status"))$("home-status").textContent=phase==="playing"?"JUGANDO":phase==="processing_payments"?"PROCESANDO PAGOS":activeRoom?(registrationIsOpen(activeRoom)?"INSCRIPCIONES ABIERTAS":"INSCRIPCIONES CERRADAS"):"MUY PRONTO: SALAS";
  renderRegistrationAction();
}
function startLocalTimer(){
  if(timerInterval)clearInterval(timerInterval);
  lastObservedPhase=roomPhase(activeRoom);
  renderRoomTimers();
  timerInterval=setInterval(()=>{
    renderRoomTimers();
    const phase=roomPhase(activeRoom);
    if(phase!==lastObservedPhase){
      lastObservedPhase=phase;
      if(document.getElementById("view-room")?.classList.contains("active")&&$("register-room")?.dataset.loading!=="true")refreshRoom().catch(error=>{console.error(error);toast("No se pudo actualizar el estado de la sala.");});
      if(document.getElementById("view-home")?.classList.contains("active"))refreshHome().catch(error=>console.warn("No se pudo actualizar el inicio:",error));
      if(document.getElementById("view-admin")?.classList.contains("active"))refreshAdmin().catch(error=>{console.error(error);toast("No se pudo actualizar administración.");});
    }
  },1000);
}
function startLiveSync(){
  if(liveSyncInterval)clearInterval(liveSyncInterval);
  liveSyncInterval=setInterval(syncVisibleView,LIVE_SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")syncVisibleView();
  });
  window.addEventListener("online",syncVisibleView);
}
async function syncVisibleView(){
  if(liveSyncBusy||document.visibilityState!=="visible"||!navigator.onLine)return;
  const view=document.querySelector(".view.active")?.id;
  if(view==="view-profile"||view==="view-login"||!view)return;
  if(view==="view-admin"&&(adminFormDirty||communityLinksDirty||roomSavePending))return;
  if(view==="view-room"&&$("register-room")?.dataset.loading==="true")return;
  liveSyncBusy=true;
  try{
    if(view==="view-home")await refreshHome();
    else if(view==="view-room")await refreshRoom();
    else if(view==="view-admin")await refreshAdmin();
  }catch(error){
    // Background synchronization fails quietly; the next cycle retries.
    console.warn("No se pudo sincronizar la vista activa:",error);
  }finally{
    liveSyncBusy=false;
  }
}
function updateWelcome(){
  const now=new Date(),hour=now.getHours();
  const greeting=hour>=6&&hour<12?"BUENOS DÍAS":hour>=12&&hour<20?"BUENAS TARDES":"BUENAS NOCHES";
  const title=$("welcome-title"),date=$("today-date");
  if(title)title.textContent=greeting;
  if(date)date.textContent="HOY, "+new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"long"}).format(now).toLocaleUpperCase("es-AR");
}
function toast(message,duration=2700){
  const el=$("toast");
  if(!el)return;
  el.textContent=message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove("show"),duration);
}
async function copyText(value){
  const text=String(value??"");
  if(!text)throw new Error("No hay contenido para copiar.");
  if(navigator.clipboard?.writeText){
    try{
      await navigator.clipboard.writeText(text);
      return;
    }catch(error){
      // Fallback for browsers that block clipboard access in embedded contexts.
    }
  }
  const field=document.createElement("textarea");
  field.value=text;
  field.setAttribute("readonly","");
  field.style.position="fixed";
  field.style.opacity="0";
  field.style.top="-1000px";
  document.body.appendChild(field);
  field.select();
  const copied=document.execCommand("copy");
  field.remove();
  if(!copied)throw new Error("El navegador no permitió copiar el contenido.");
}
function go(view){
  document.querySelectorAll(".view").forEach(el=>el.classList.remove("active"));
  $("view-"+view)?.classList.add("active");
  window.scrollTo({top:0,behavior:"smooth"});
  if(view==="room")refreshRoom().catch(error=>{console.error(error);toast("No se pudo cargar la sala.");});
  if(view==="admin")refreshAdmin().catch(error=>{console.error(error);toast("No se pudo cargar administración.");});
}
function esc(value){
  return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function nickname(value){return "<strong dir=\"auto\">"+esc(value)+"</strong>";}
function playerWhatsapp(value){
  const digits=phoneDigits(value);
  return digits.length===10?"https://wa.me/549"+digits:"";
}
function checkedCommunityUrl(value,kind){
  const raw=String(value??"").trim();
  if(!raw)return "";
  if(raw.length>300)return null;
  try{
    const url=new URL(raw);
    const host=url.hostname.toLowerCase();
    if(url.protocol!=="https:"||url.username||url.password)return null;
    const allowed=kind==="whatsapp"
      ?host==="wa.me"||host==="whatsapp.com"||host.endsWith(".whatsapp.com")
      :kind==="telegram"
        ?host==="t.me"||host==="telegram.me"||host==="telegram.org"||host.endsWith(".telegram.org")
        :host==="youtu.be"||host==="youtube.com"||host.endsWith(".youtube.com");
    return allowed?url.href:null;
  }catch{return null;}
}
function readCommunityLinksForm(){
  const normalized={
    whatsappUrl:checkedCommunityUrl($("community-whatsapp-url").value,"whatsapp"),
    telegramUrl:checkedCommunityUrl($("community-telegram-url").value,"telegram"),
    youtubeUrl:checkedCommunityUrl($("community-youtube-url").value,"youtube")
  };
  return Object.values(normalized).some(value=>value===null)?null:normalized;
}
function renderCommunityLinks(source){
  const links={
    whatsappUrl:checkedCommunityUrl(source?.whatsappUrl,"whatsapp")||"",
    telegramUrl:checkedCommunityUrl(source?.telegramUrl,"telegram")||"",
    youtubeUrl:checkedCommunityUrl(source?.youtubeUrl,"youtube")||""
  };
  communityLinks=links;
  const entries=[
    ["community-whatsapp",links.whatsappUrl],
    ["community-telegram",links.telegramUrl],
    ["community-youtube",links.youtubeUrl]
  ];
  let visible=0;
  for(const [id,url] of entries){
    const anchor=$(id);
    if(!anchor)continue;
    anchor.hidden=!url;
    anchor.href=url||"#";
    if(url)visible++;
  }
  const panel=$("community-links");
  if(panel)panel.hidden=visible===0;
  const telegramLink=$("telegram-open");
  if(telegramLink){
    telegramLink.hidden=!links.telegramUrl;
    telegramLink.href=links.telegramUrl||"#";
  }
}
async function rosterPage(roomId,cursor){
  const key=roomId+"|"+String(cursor??"0");
  const cached=rosterCache.get(key);
  if(cached&&Date.now()-cached.savedAt<ROSTER_CACHE_TTL)return cached.page;
  const result=await repository.getRoomRosterPage(roomId,{limit:PAGE_SIZE,cursor:cursor??null});
  const page={
    items:Array.isArray(result?.items)?result.items:[],
    total:Number.isFinite(Number(result?.total))?Number(result.total):0,
    nextCursor:result?.nextCursor??null
  };
  rosterCache.set(key,{page,savedAt:Date.now()});
  while(rosterCache.size>30)rosterCache.delete(rosterCache.keys().next().value);
  return page;
}
async function adminRosterPage(roomId,cursor,limit=PAGE_SIZE){
  const method=typeof repository.getAdminRoomRosterPage==="function"
    ?repository.getAdminRoomRosterPage.bind(repository)
    :repository.getRoomRosterPage.bind(repository);
  const result=await method(roomId,{limit,cursor:cursor??null});
  return {
    items:Array.isArray(result?.items)?result.items:[],
    total:Number.isFinite(Number(result?.total))?Number(result.total):0,
    nextCursor:result?.nextCursor??null
  };
}
function clearRosterCache(roomId){
  const prefix=roomId+"|";
  for(const key of rosterCache.keys())if(key.startsWith(prefix))rosterCache.delete(key);
}
function observeRoomRosterSentinel(){
  if(!("IntersectionObserver" in window))return;
  if(!roomRosterObserver){
    roomRosterObserver=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){
        loadRoomRoster(false);
      }
    },{root:null,rootMargin:"220px 0px",threshold:0});
  }
  roomRosterObserver.disconnect();
  const sentinel=$("room-roster")?.querySelector("[data-roster-sentinel]");
  if(sentinel)roomRosterObserver.observe(sentinel);
}
async function refreshHome(){
  activeRoom=await repository.getActiveRoom();
  try{renderCommunityLinks(await repository.getCommunityLinks());}
  catch(error){console.warn("No se pudieron cargar los enlaces de comunidad:",error);renderCommunityLinks({});}
  const total=activeRoom?Number(activeRoom.registeredCount??0):0;
  const phase=roomPhase(activeRoom);
  const noRoom=!activeRoom;
  const buttonLabel=noRoom?"MUY PRONTO: SALAS":"VER SALAS Y JUGADORES";
  $("home-status").textContent=noRoom?"MUY PRONTO: SALAS":phase==="playing"?"JUGANDO":phase==="processing_payments"?"PROCESANDO PAGOS":"SALA PUBLICADA";
  $("home-date").textContent=activeRoom?formatDate(activeRoom.startAt):"Sin fecha programada";
  $("home-count").textContent=activeRoom?total+" / "+APP_CONFIG.maxPlayersPerRoom:"— / "+APP_CONFIG.maxPlayersPerRoom;
  $("open-room").innerHTML=buttonLabel+" <span>↗</span>";
  $("preview-open").innerHTML=buttonLabel+" <span>↗</span>";
  $("open-room").classList.toggle("no-room-link",noRoom);
  $("preview-open").classList.toggle("no-room-link",noRoom);
  renderRoomTimers();
}
function renderRoomRoster(){
  const state=roomRosterState;
  $("roster-count").textContent=state.total+" / "+APP_CONFIG.maxPlayersPerRoom;
  $("room-count").textContent=String(state.total);
  const rows=state.items.length?state.items.map(p=>{
    const wa=playerWhatsapp(p.whatsapp);
    return "<div class=\"roster-row\"><span class=\"seat-number\">"+String(p.seatNumber||0).padStart(2,"0")+"</span><span class=\"roster-name\">"+nickname(p.nickname)+"<small>ID "+esc(p.playerId)+"</small></span>"+
      (wa?"<a class=\"roster-wa\" href=\""+wa+"\" target=\"_blank\" rel=\"noopener\">WHATSAPP ↗</a>":"<span class=\"roster-no-wa\">SIN WHATSAPP</span>")+"</div>";
  }).join(""):"<p class=\"empty\">"+esc(state.emptyMessage||"Todavía no hay lugares reservados.")+"</p>";
  const loading=state.loading
    ?"<div class=\"roster-loading\" role=\"status\"><span class=\"roster-loading-spinner\"></span><strong>CARGANDO 10 LUGARES...</strong></div>"
    :"";
  const sentinel=state.nextCursor&&!state.loading&&!state.loadFailed
    ?"<div class=\"roster-sentinel\" data-roster-sentinel aria-hidden=\"true\"></div>"
    :"";
  $("room-roster").innerHTML=rows+loading+sentinel;

  const autoLoadAvailable="IntersectionObserver" in window;
  const moreButton=$("load-more-room");
  moreButton.hidden=!state.nextCursor||(autoLoadAvailable&&!state.loadFailed);
  moreButton.disabled=state.loading;
  moreButton.textContent=state.loading?"CARGANDO...":state.loadFailed?"REINTENTAR CARGA":"CARGAR 10 LUGARES ↓";
  observeRoomRosterSentinel();
}
async function loadRoomRoster(reset){
  if(!activeRoom)return;
  if(reset)roomRosterState={roomId:activeRoom.id,items:[],total:0,nextCursor:null,loading:false,loadFailed:false};
  const state=roomRosterState;
  if(state.loading||(!reset&&!state.nextCursor))return;
  const cursor=reset?null:state.nextCursor;
  state.loading=true;
  state.loadFailed=false;
  renderRoomRoster();
  try{
    const page=await rosterPage(state.roomId,cursor);
    if(roomRosterState!==state)return;
    const nextItems=reset?page.items:state.items.concat(page.items);
    const unique=new Map();
    for(const player of nextItems)unique.set(Number(player.seatNumber),player);
    state.items=[...unique.values()].sort((left,right)=>Number(left.seatNumber)-Number(right.seatNumber));
    state.total=page.total;
    state.nextCursor=state.items.length<state.total?String(state.items.length):null;
  }catch(error){
    console.error(error);
    if(roomRosterState===state){
      state.loadFailed=true;
      toast("No se pudieron cargar más lugares. Podés reintentar.");
    }
  }finally{
    state.loading=false;
    if(roomRosterState===state)renderRoomRoster();
  }
}
function renderAdminRoster(){
  const state=adminRosterState;
  const recordingEarnings=Boolean(activeRoom)&&roomPhase(activeRoom)==="processing_payments";
  $("admin-player-count").textContent=state.total+" / "+APP_CONFIG.maxPlayersPerRoom;
  $("admin-roster").innerHTML=state.items.length?state.items.map(p=>{
    const wa=playerWhatsapp(p.whatsapp);
    const draft=earningDrafts.get(p.playerId)||{selected:false,amount:""};
    const sent=earningAnnouncementItems.get(p.playerId)||null;
    const earningDisabled=sent?"disabled":"";
    const earningState=sent
      ?"<span class=\"earning-state earning-state-"+esc(sent.status)+"\">"+(
        sent.status==="sent"?"ENVIADO A TELEGRAM":
        sent.status==="sending"?"ENVIANDO...":
        sent.status==="pending"?"EN COLA":
        "ERROR DE ENVÍO"
      )+"</span>"
      :"";
    const earningControls=recordingEarnings
      ?"<div class=\"earning-controls\">"+
        "<label class=\"earning-select-label\"><input type=\"checkbox\" data-earning-select=\""+esc(p.playerId)+"\" "+(draft.selected?"checked ":"")+earningDisabled+"> INCLUIR RESULTADO</label>"+
        "<label class=\"earning-amount-label\">IMPORTE ARS<input type=\"number\" min=\"1000\" max=\"100000000\" step=\"1\" inputmode=\"numeric\" placeholder=\"Mínimo $1.000\" data-earning-amount=\""+esc(p.playerId)+"\" value=\""+esc(draft.amount)+"\" "+earningDisabled+"></label>"+
        earningState+
      "</div>"
      :"";
    return "<article class=\"admin-player\"><div class=\"admin-player-main\"><strong><span class=\"seat-number-inline\">"+String(p.seatNumber||0).padStart(2,"0")+"</span> "+esc(p.nickname)+"</strong><span>ID "+esc(p.playerId)+"</span></div>"+
      "<div class=\"admin-player-details\"><span>WhatsApp: "+(wa?"<a href=\""+wa+"\" target=\"_blank\" rel=\"noopener\">"+esc(p.whatsapp)+"</a>":"No cargado")+"</span><span>Alias: <b>"+esc(p.mpAlias||"No cargado")+"</b></span></div>"+
      "<button class=\"copy-alias\" type=\"button\" data-copy-alias=\""+esc(p.mpAlias||"")+"\" "+(p.mpAlias?"":"disabled")+">COPIAR ALIAS</button>"+
      earningControls+"</article>";
  }).join(""):"<p class=\"empty\">Todavía no hay jugadores en la sala activa.</p>";
  $("load-more-admin").hidden=!state.nextCursor;
  $("load-more-admin").disabled=state.loading;
  $("load-more-admin").textContent=state.loading?"CARGANDO...":"CARGAR MÁS ↓";
  updateEarningTools();
}
async function loadAdminRoster(reset){
  if(!activeRoom){adminRosterState={roomId:null,items:[],total:0,nextCursor:null,loading:false};renderAdminRoster();return;}
  if(reset)adminRosterState={roomId:activeRoom.id,items:[],total:0,nextCursor:null,loading:false};
  const state=adminRosterState;
  if(state.loading||(!reset&&!state.nextCursor))return;
  const cursor=reset?null:state.nextCursor;
  state.loading=true;
  renderAdminRoster();
  try{
    const page=await adminRosterPage(state.roomId,cursor);
    if(adminRosterState!==state)return;
    state.items=reset?page.items:state.items.concat(page.items);
    state.total=page.total;
    state.nextCursor=page.nextCursor;
  }catch(error){
    console.error(error);
    toast("No se pudieron cargar los jugadores.");
  }finally{
    state.loading=false;
    if(adminRosterState===state)renderAdminRoster();
  }
}
async function refreshRoom(){
  const previousRoster=roomRosterState;
  const previousRoomUpdatedAt=activeRoom?.updatedAt??null;
  const snapshot=await repository.getRoomSnapshot();
  try{renderCommunityLinks(await repository.getCommunityLinks());}
  catch(error){console.warn("No se pudieron cargar los enlaces de comunidad:",error);renderCommunityLinks({});}
  activeRoom=snapshot?.room??null;
  currentProfile=snapshot?.profile??null;
  if(!activeRoom){
    $("room-view-title").innerHTML="MUY PRONTO: <em>SALAS</em>";
    $("room-subtitle").textContent="Estamos preparando las próximas salas.";
    $("room-state").textContent="MUY PRONTO";
    $("room-layout").hidden=true;
    $("room-empty-state").hidden=false;
    roomIsRegistered=false;
    roomRosterState={roomId:null,items:[],total:0,nextCursor:null,loading:false,loadFailed:false};
    if(roomRosterObserver)roomRosterObserver.disconnect();
    $("credentials-warning").hidden=true;
    $("room-credentials").hidden=true;
    $("credentials-pending").hidden=true;
    $("credentials-policy-note").hidden=true;
    renderRoomTimers();
    return;
  }
  const phase=roomPhase(activeRoom);
  $("room-view-title").innerHTML=phase==="playing"?"SALA <em>EN JUEGO</em>":phase==="processing_payments"?"SALA <em>FINALIZADA</em>":"SALA <em>ACTIVA</em>";
  $("room-layout").hidden=false;
  $("room-empty-state").hidden=true;
  $("room-state").textContent=phase==="playing"?"JUGANDO":phase==="processing_payments"?"PROCESANDO PAGOS":"PUBLICADA";
  $("room-date").textContent=formatDate(activeRoom.startAt);
  $("room-subtitle").textContent="Reservas confirmadas por Mercado Pago. No representa quién ya está conectado dentro de Free Fire.";
  const youtubeId=/^[A-Za-z0-9_-]{11}$/.test(activeRoom.youtubeVideoId||"")?activeRoom.youtubeVideoId:"";
  const youtubePanel=$("youtube-live");
  const youtubeFrame=$("youtube-player");
  const youtubeLink=$("youtube-open");
  youtubePanel.hidden=!youtubeId;
  youtubeFrame.src=youtubeId?"https://www.youtube-nocookie.com/embed/"+youtubeId:"about:blank";
  youtubeLink.href=youtubeId?"https://www.youtube.com/watch?v="+youtubeId:"#";
  renderRoomTimers();
  const validation=validateProfile(currentProfile);
  const isRegistered=validation.valid&&snapshot?.isRegistered===true;
  roomIsRegistered=isRegistered;
  const first=snapshot?.roster??{items:[],total:Number(activeRoom.registeredCount??0),nextCursor:null};
  activeRoom.registeredCount=Number(first.total??activeRoom.registeredCount??0);
  const credentialsPublished = isRegistered &&
    phase !== "processing_payments" &&
    activeRoom.credentialsPublished === true &&
    Boolean(activeRoom.gameRoomId) &&
    Boolean(activeRoom.gameRoomPassword);
  $("room-credentials").hidden=!credentialsPublished;
  $("credentials-pending").hidden=!isRegistered||credentialsPublished||phase==="processing_payments";
  $("credentials-policy-note").hidden=isRegistered;
  $("game-room-id").textContent=credentialsPublished?activeRoom.gameRoomId:"—";
  $("game-room-password").textContent=credentialsPublished?activeRoom.gameRoomPassword:"—";
  $("credentials-warning").hidden=!credentialsPublished;
  if(isRegistered&&!credentialsPublished&&phase!=="processing_payments"){
    $("credentials-pending-message").textContent=phase==="playing"
      ?"Tu lugar sigue confirmado, pero la partida ya comenzó y las credenciales todavía no aparecen. Contactá a administración para resolverlo. No vuelvas a pagar."
      :"Tu pago fue confirmado y tu lugar está reservado. La sala todavía tiene que crearse dentro de Free Fire. Cuando administración publique el ID y la contraseña, aparecerán automáticamente acá. No vuelvas a pagar. Solo los jugadores inscriptos pueden verlos.";
  }
  renderRegistrationAction();
  const mergedBySeat=new Map();
  for(const player of (first.items||[])){
    mergedBySeat.set(Number(player.seatNumber),player);
  }
  const sameRoom=previousRoster.roomId===activeRoom.id;
  const rosterChanged=sameRoom&&Boolean(previousRoomUpdatedAt)&&
    previousRoomUpdatedAt!==activeRoom.updatedAt;
  if(rosterChanged)clearRosterCache(activeRoom.id);
  if(isRegistered&&sameRoom&&!rosterChanged){
    for(const player of previousRoster.items){
      const seat=Number(player.seatNumber);
      if(!mergedBySeat.has(seat))mergedBySeat.set(seat,player);
    }
  }
  const mergedItems=[...mergedBySeat.values()].sort((left,right)=>Number(left.seatNumber)-Number(right.seatNumber));
  roomRosterState={
    roomId:activeRoom.id,
    items:isRegistered?mergedItems:[],
    total:first.total,
    nextCursor:isRegistered&&mergedItems.length<first.total?String(mergedItems.length):null,
    loading:false,
    loadFailed:isRegistered&&sameRoom?previousRoster.loadFailed===true:false,
    emptyMessage:isRegistered
      ?"Todavía no hay otros jugadores con lugar reservado."
      :"El listado de reservas confirmadas está disponible para jugadores inscriptos."
  };
  renderRoomRoster();
}
function updateEarningTools(){
  const panel=$("earnings-tools");
  if(!panel)return;
  const visible=Boolean(activeRoom)&&roomPhase(activeRoom)==="processing_payments";
  panel.hidden=!visible;
  if(!visible)return;
  const status=$("earnings-status");
  const send=$("send-earnings");
  const retry=$("retry-earnings");
  const data=earningAnnouncementStatus;
  if(send)send.disabled=earningsSubmitPending||data.pending>0||data.sending>0;
  if(retry){
    retry.hidden=data.failed===0;
    retry.disabled=earningsSubmitPending;
  }
  if(status){
    if(data.total===0){
      status.textContent="Cargá un importe por jugador y marcá quiénes querés publicar. El mínimo por resultado es $1.000 ARS.";
    }else{
      status.textContent="Telegram: "+data.sent+" enviados · "+(data.pending+data.sending)+" pendientes · "+data.failed+" con error.";
    }
  }
}
async function refreshEarningAnnouncementStatus(scheduleNextPoll=false){
  if(!activeRoom||roomPhase(activeRoom)!=="processing_payments"||
     typeof repository.getEarningAnnouncementStatus!=="function")return;
  try{
    const data=await repository.getEarningAnnouncementStatus();
    earningAnnouncementStatus={
      total:Number(data?.total??0),
      pending:Number(data?.pending??0),
      sending:Number(data?.sending??0),
      sent:Number(data?.sent??0),
      failed:Number(data?.failed??0),
      items:Array.isArray(data?.items)?data.items:[]
    };
    earningAnnouncementItems=new Map(earningAnnouncementStatus.items.map(item=>[item.playerId,item]));
    renderAdminRoster();
    updateEarningTools();
    if(earningsPollTimer){clearTimeout(earningsPollTimer);earningsPollTimer=null;}
    if(scheduleNextPoll&&(earningAnnouncementStatus.pending>0||earningAnnouncementStatus.sending>0)){
      earningsPollTimer=setTimeout(()=>refreshEarningAnnouncementStatus(true),5000);
    }
  }catch(error){
    console.error("No se pudo consultar el estado de Telegram:",error);
    const status=$("earnings-status");
    if(status)status.textContent="No se pudo consultar el estado de los envíos. No vuelvas a enviar todavía: actualizá el panel para verificar.";
    if(scheduleNextPoll){
      if(earningsPollTimer)clearTimeout(earningsPollTimer);
      earningsPollTimer=setTimeout(()=>refreshEarningAnnouncementStatus(true),10000);
    }
  }
}
async function submitEarningAnnouncements(){
  if(earningsSubmitPending||!activeRoom||roomPhase(activeRoom)!=="processing_payments")return;
  const selected=adminRosterState.items.filter(player=>{
    const draft=earningDrafts.get(player.playerId);
    return draft?.selected===true;
  });
  if(!selected.length){
    toast("Marcá al menos un jugador con resultado para publicar.");
    return;
  }
  const items=[];
  for(const player of selected){
    const draft=earningDrafts.get(player.playerId);
    const amount=Number(draft?.amount);
    if(!Number.isSafeInteger(amount)||amount<1000||amount>100000000){
      toast("Cada jugador seleccionado debe tener un importe entero de al menos $1.000 ARS.");
      return;
    }
    items.push({freeFireId:player.playerId,amountArs:amount});
  }
  const button=$("send-earnings");
  earningsSubmitPending=true;
  updateEarningTools();
  if(button)button.textContent="ENCOLANDO RESULTADOS...";
  try{
    const result=await repository.queueEarningAnnouncements(items);
    earningDrafts.clear();
    adminFormDirty=false;
    const queued=Number(result?.queuedCount??0);
    const already=Number(result?.alreadyQueuedCount??0);
    toast(queued>0
      ?queued+" resultado(s) encolados para Telegram. Se enviarán uno por uno."
      :"Los jugadores seleccionados ya estaban en la cola; no se duplicaron mensajes.",6500);
    await refreshEarningAnnouncementStatus(true);
    if(already>0){
      const status=$("earnings-status");
      if(status)status.textContent+=" "+already+" ya estaban en cola o habían sido enviados.";
    }
  }catch(error){
    console.error("No se pudieron encolar los resultados:",error);
    toast(error.message||"No se pudieron enviar los resultados a Telegram.");
  }finally{
    earningsSubmitPending=false;
    if(button)button.textContent="ENVIAR RESULTADOS A TELEGRAM";
    updateEarningTools();
    renderAdminRoster();
  }
}
async function retryEarningAnnouncements(){
  if(earningsSubmitPending)return;
  const button=$("retry-earnings");
  earningsSubmitPending=true;
  updateEarningTools();
  if(button)button.textContent="REINTENTANDO...";
  try{
    const result=await repository.retryEarningAnnouncements();
    toast(Number(result?.retryCount??0)>0
      ?"Se reintentará el envío de los resultados fallidos."
      :"No hay mensajes fallidos para reintentar.",5000);
    await refreshEarningAnnouncementStatus(true);
  }catch(error){
    console.error("No se pudieron reintentar los envíos:",error);
    toast(error.message||"No se pudieron reintentar los envíos.");
  }finally{
    earningsSubmitPending=false;
    if(button)button.textContent="REINTENTAR ENVÍOS FALLIDOS";
    updateEarningTools();
  }
}

async function refreshAdmin(){
  const snapshot=await repository.getAdminSnapshot();
  let configuredLinks={whatsappUrl:"",telegramUrl:"",youtubeUrl:""};
  try{configuredLinks=await repository.getCommunityLinks();renderCommunityLinks(configuredLinks);}
  catch(error){console.warn("No se pudieron cargar los enlaces configurados:",error);}
  if(!communityLinksDirty){
    $("community-whatsapp-url").value=configuredLinks.whatsappUrl||"";
    $("community-telegram-url").value=configuredLinks.telegramUrl||"";
    $("community-youtube-url").value=configuredLinks.youtubeUrl||"";
    $("community-links-status").textContent="";
  }
  const active=snapshot?.room?{...snapshot.room,status:"active"}:null;
  activeRoom=active;
  $("admin-room-title").textContent=active?"EDITAR SALA ACTIVA":"CREAR SALA";
  $("save-room").innerHTML=(active?"GUARDAR CAMBIOS":"PUBLICAR SALA")+" <span>→</span>";
  const phase=roomPhase(active);
  $("finish-room").hidden=!active||phase!=="playing";
  $("processing-state").hidden=!active||phase!=="processing_payments";
  $("close-room").hidden=!active||phase!=="processing_payments";
  $("save-room").disabled=!!active&&phase!=="published";
  $("admin-credentials-panel").hidden=!active||phase==="processing_payments";
  if(active){
    $("start-at").value=toDateTimeLocal(active.startAt);
    $("admin-game-room-id").value=active.gameRoomId||"";
    $("admin-game-room-password").value=active.gameRoomPassword||"";
    $("admin-credentials-status").textContent=active.credentialsPublished
      ?"Credenciales publicadas. Solo los jugadores con inscripción confirmada pueden verlas."
      :"Inscripciones abiertas desde la publicación. Cuando crees la sala dentro de Free Fire, cargá acá el ID y la contraseña.";
    $("publish-credentials").innerHTML=(active.credentialsPublished?"ACTUALIZAR CREDENCIALES":"PUBLICAR PARA LOS INSCRIPTOS")+" <span>→</span>";
    $("youtube-live-url").value=active.youtubeVideoId
      ?"https://www.youtube.com/watch?v="+active.youtubeVideoId
      :"";
  }else{
    $("room-form").reset();
    $("credentials-form").reset();
    $("admin-credentials-status").textContent="Primero programá la fecha y hora de la sala.";
  }
  const roster=snapshot?.roster??{items:[],total:0,nextCursor:null};
  if(adminRosterState.roomId!==active?.id){
    earningDrafts.clear();
    earningAnnouncementItems.clear();
    earningAnnouncementStatus={total:0,pending:0,sending:0,sent:0,failed:0,items:[]};
  }
  adminRosterState={
    roomId:active?.id??null,
    items:Array.isArray(roster.items)?roster.items:[],
    total:Number(roster.total??0),
    nextCursor:roster.nextCursor??null,
    loading:false
  };
  if(active&&phase==="processing_payments"&&adminRosterState.nextCursor){
    try{
      const page=await adminRosterPage(active.id,adminRosterState.nextCursor,48);
      adminRosterState.items=adminRosterState.items.concat(page.items);
      adminRosterState.nextCursor=page.nextCursor;
    }catch(error){
      console.error("No se pudo cargar el roster completo para liquidación:",error);
      toast("No se pudo cargar toda la lista de jugadores. Reintentá actualizar administración.");
    }
  }
  renderAdminRoster();
  if(active&&phase==="processing_payments"){
    await refreshEarningAnnouncementStatus();
  }else{
    if(earningsPollTimer){clearTimeout(earningsPollTimer);earningsPollTimer=null;}
    earningAnnouncementStatus={total:0,pending:0,sending:0,sent:0,failed:0,items:[]};
    earningAnnouncementItems.clear();
    updateEarningTools();
  }
  if(active&&phase==="playing")$("admin-room-title").textContent="SALA EN JUEGO";
  if(active&&phase==="processing_payments")$("admin-room-title").textContent="SALA FINALIZADA";
}
document.querySelectorAll("[data-home]").forEach(button=>button.addEventListener("click",()=>{
  go("home");
  refreshHome().catch(error=>{
    console.error("No se pudieron actualizar los datos del inicio:",error);
    toast("Inicio abierto. No se pudieron actualizar los datos; revisá tu conexión.");
  });
}));
document.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>go(button.dataset.view)));
$("open-room").addEventListener("click",()=>go("room"));
$("preview-open").addEventListener("click",()=>go("room"));
$("load-more-room").addEventListener("click",()=>loadRoomRoster(false));
$("load-more-admin").addEventListener("click",()=>loadAdminRoster(false));

$("toggle-player-pin")?.addEventListener("click",()=>{
  const field=$("player-pin");
  const button=$("toggle-player-pin");
  const show=field.type==="password";
  field.type=show?"text":"password";
  button.setAttribute("aria-pressed",String(show));
  button.setAttribute("aria-label",show?"Ocultar clave personal":"Mostrar clave personal");
  button.textContent=show?"🙈":"👁";
});

$("player-login")?.addEventListener("click",async()=>{
  const id=$("player-id").value.trim();
  const pin=$("player-pin").value.trim();
  const button=$("player-login");
  const pinLength=Array.from(pin).length;
  const validPin=(pinLength===6&&/^\d{6}$/.test(pin))||(pinLength>=8&&pinLength<=64);
  if(!id||!validPin){
    toast("Ingresá tu ID y tu clave. Las claves nuevas tienen entre 8 y 64 caracteres.");
    return;
  }
  button.disabled=true;
  const original=button.textContent;
  button.textContent="INGRESANDO...";
  try{
    const profile=await repository.loginPlayer(id,pin);
    currentProfile=profile;
    $("nickname").value=profile.nickname||"";
    $("player-id").value=profile.playerId||id;
    $("whatsapp-number").value=profile.whatsapp||"";
    $("mp-alias").value=profile.mpAlias||"";
    $("share-contact").checked=profile.shareContact===true;
    $("player-pin").value="";
    $("profile-status").textContent="Sesión iniciada. Tus datos están guardados en el servidor.";
    toast("¡Ingresaste correctamente!");
    await refreshHome();
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudo iniciar sesión.");
  }finally{
    button.disabled=false;
    button.textContent=original;
  }
});

$("profile-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const profile=readProfileForm();
  const validation=validateProfile(profile);
  if(!validation.valid){
    toast("Completá todos los datos para continuar.");
    return;
  }
  if(Array.from(profile.nickname).length>80){
    toast("El nickname supera los 80 caracteres.");
    return;
  }
  const button=$("save-profile");
  button.disabled=true;
  try{
    currentProfile=await repository.saveProfile(validation.value,$("player-pin").value.trim());
    $("player-pin").value="";
    rosterCache.clear();
    $("profile-status").textContent="Datos guardados.";
    toast("¡Datos guardados! Ya podés anotarte.");
    await refreshHome();
    go("home");
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudieron guardar los datos.");
  }finally{
    button.disabled=false;
  }
});

$("register-room").addEventListener("click",async()=>{
  const button=$("register-room");
  if(button.disabled||button.dataset.loading==="true")return;
  const originalHtml=button.innerHTML;
  const originalDisabled=button.disabled;
  let navigated=false;
  let refreshed=false;
  button.disabled=true;
  button.dataset.loading="true";
  button.classList.add("is-loading");
  button.innerHTML='<span class="button-spinner" aria-hidden="true"></span> PREPARANDO PAGO...';
  try{
    const savedProfile=await repository.getProfile();
    const savedValidation=validateProfile(savedProfile);
    const formProfile=readProfileForm();
    if(!savedValidation.valid||!sameProfile(formProfile,savedProfile)){
      currentProfile=savedProfile;
      toast("Completá y guardá todos tus datos antes de inscribirte.");
      go("profile");
      return;
    }
    currentProfile=savedProfile;
    activeRoom=await repository.getActiveRoom();
    if(!activeRoom){
      toast("No hay una sala activa.");
      await refreshRoom();
      refreshed=true;
      return;
    }
    const result=await repository.createCheckoutForRoom(activeRoom.id);
    if(result.alreadyRegistered){
      clearRosterCache(activeRoom.id);
      toast("Ya estás inscripto. Tu pago está confirmado.");
      await refreshRoom();
      await refreshHome();
      refreshed=true;
      return;
    }
    if(!result.checkoutUrl||!result.paymentId){
      throw new Error("Mercado Pago no devolvió el enlace de pago.");
    }
    try{localStorage.setItem("sa.pending.payment.id",result.paymentId);}catch{}
    button.innerHTML='<span class="button-spinner" aria-hidden="true"></span> ABRIENDO MERCADO PAGO...';
    toast("Conectando con Mercado Pago...");
    navigated=true;
    window.location.assign(result.checkoutUrl);
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudo completar la inscripción.");
    await refreshRoom().then(()=>{refreshed=true;}).catch(()=>{});
  }finally{
    button.classList.remove("is-loading");
    delete button.dataset.loading;
    if(!navigated&&!refreshed){
      button.disabled=originalDisabled;
      button.innerHTML=originalHtml;
    }
  }
});

$("login-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const pin=$("admin-pin").value;
  $("login-error").textContent="";
  try{
    if(repository.mode==="api"){
      await repository.loginAdmin(pin);
    }else if(pin!==APP_CONFIG.demoAdminPin){
      throw new Error("Clave incorrecta.");
    }
    $("admin-pin").value="";
    go("admin");
  }catch(error){
    $("login-error").textContent=error.message||"No se pudo iniciar sesión.";
  }
});

$("room-form").addEventListener("input",()=>{adminFormDirty=true;});
$("room-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(roomSavePending)return;
  const startAt=$("start-at").value;
  const youtubeLiveUrl=$("youtube-live-url").value.trim();
  if(!startAt||!Number.isFinite(new Date(startAt).getTime())||new Date(startAt).getTime()<=Date.now()){
    toast("Elegí una fecha y hora futuras.");
    return;
  }
  // datetime-local entrega hora local sin zona; normalizar a ISO UTC antes de enviarla al Worker.
  const startAtDate=new Date(startAt);
  const input={startAt:startAtDate.toISOString(),youtubeLiveUrl};
  const button=$("save-room");
  roomSavePending=true;
  button.disabled=true;
  try{
    const rooms=await repository.listRooms();
    const active=rooms.find(r=>r.status==="active");
    if(active)await repository.updateRoom(active.id,input);
    else await repository.createRoom(input);
    adminFormDirty=false;
    await refreshHome();
    await refreshAdmin();
    toast(active?"Cambios guardados.":"Sala publicada. Inscripciones abiertas.");
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudo publicar la sala.");
  }finally{
    roomSavePending=false;
    button.disabled=false;
  }
});

$("community-links-form").addEventListener("input",()=>{communityLinksDirty=true;});
$("community-links-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(roomSavePending)return;
  const links=readCommunityLinksForm();
  if(!links){
    $("community-links-status").textContent="Usá enlaces HTTPS válidos de WhatsApp, Telegram y YouTube.";
    toast("Revisá los enlaces. Cada uno debe pertenecer a su plataforma.");
    return;
  }
  const button=$("save-community-links");
  roomSavePending=true;
  button.disabled=true;
  button.textContent="GUARDANDO ENLACES...";
  $("community-links-status").textContent="";
  try{
    const saved=await repository.saveCommunityLinks(links);
    renderCommunityLinks(saved);
    communityLinksDirty=false;
    $("community-links-status").textContent="Enlaces guardados. Ya aparecen en el inicio.";
    toast("Enlaces de comunidad actualizados.");
  }catch(error){
    console.error(error);
    $("community-links-status").textContent=error.message||"No se pudieron guardar los enlaces.";
    toast(error.message||"No se pudieron guardar los enlaces.");
  }finally{
    roomSavePending=false;
    button.disabled=false;
    button.innerHTML="GUARDAR ENLACES <span>→</span>";
  }
});

$("credentials-form").addEventListener("input",()=>{adminFormDirty=true;});
$("credentials-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(roomSavePending)return;
  if(!activeRoom){
    toast("Primero programá una sala.");
    return;
  }
  const gameRoomId=$("admin-game-room-id").value.trim();
  const gameRoomPassword=$("admin-game-room-password").value.trim();
  if(!gameRoomId||gameRoomId.length>40||!gameRoomPassword||gameRoomPassword.length>40){
    toast("Ingresá el ID y la contraseña de Free Fire (máximo 40 caracteres cada uno).");
    return;
  }
  const button=$("publish-credentials");
  roomSavePending=true;
  button.disabled=true;
  button.textContent="PUBLICANDO CREDENCIALES...";
  try{
    await repository.publishRoomCredentials(gameRoomId,gameRoomPassword);
    adminFormDirty=false;
    await refreshAdmin();
    toast("Credenciales publicadas. Solo los jugadores inscriptos pueden verlas.");
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudieron publicar las credenciales.");
  }finally{
    roomSavePending=false;
    button.disabled=false;
  }
});

$("room-credentials").addEventListener("click",async event=>{
  const button=event.target.closest("[data-copy-credential]");
  if(!button||button.disabled||!roomIsRegistered||!activeRoom?.credentialsPublished)return;
  const value=button.dataset.copyCredential==="id"
    ?activeRoom.gameRoomId
    :activeRoom.gameRoomPassword;
  try{
    await copyText(value);
    toast(button.dataset.copyCredential==="id"?"ID de sala copiado.":"Contraseña copiada.");
  }catch(error){
    console.error(error);
    toast("No se pudo copiar. Mantené presionado el dato para seleccionarlo.");
  }
});

$("admin-roster").addEventListener("click",async event=>{
  const button=event.target.closest("[data-copy-alias]");
  if(!button||button.disabled)return;
  try{
    await navigator.clipboard.writeText(button.dataset.copyAlias);
    toast("Alias copiado.");
  }catch{
    toast("No se pudo copiar. Seleccioná el alias manualmente.");
  }
});

function updateEarningDraftFromInput(event){
  const select=event.target.closest("[data-earning-select]");
  const amount=event.target.closest("[data-earning-amount]");
  if(!select&&!amount)return;
  const playerId=(select||amount).dataset.earningSelect||(select||amount).dataset.earningAmount;
  const draft=earningDrafts.get(playerId)||{selected:false,amount:""};
  if(select)draft.selected=select.checked;
  if(amount)draft.amount=amount.value;
  earningDrafts.set(playerId,draft);
  adminFormDirty=true;
}
$("admin-roster").addEventListener("change",updateEarningDraftFromInput);
$("admin-roster").addEventListener("input",updateEarningDraftFromInput);
$("send-earnings")?.addEventListener("click",submitEarningAnnouncements);
$("retry-earnings")?.addEventListener("click",retryEarningAnnouncements);

$("finish-room").addEventListener("click",async()=>{
  if(!activeRoom||roomPhase(activeRoom)!=="playing")return;
  const button=$("finish-room");button.disabled=true;
  try{
    activeRoom=await repository.updateRoom(activeRoom.id,{phase:"processing_payments",finishedAt:new Date().toISOString()});
    await refreshHome();await refreshAdmin();toast("Sala finalizada. Pagos en proceso manual.");
  }catch(error){console.error(error);toast(error.message||"No se pudo finalizar la sala.");}
  finally{button.disabled=false;}
});
$("close-room").addEventListener("click",async()=>{
  if(!activeRoom)return;
  const button=$("close-room");
  if(!confirm("¿Cerrar la sala activa?"))return;
  button.disabled=true;
  try{
    if(roomPhase(activeRoom)!=="processing_payments")throw new Error("Primero finalizá la sala.");
    await repository.closeRoom(activeRoom.id);
    await refreshHome();
    await refreshAdmin();
    toast("Sala cerrada.");
  }catch(error){
    console.error(error);
    toast(error.message||"No se pudo cerrar la sala.");
  }finally{
    button.disabled=false;
  }
});

async function handlePaymentReturn(){
  const params=new URLSearchParams(window.location.search);
  const returnState=params.get("mp_payment");
  let paymentId=params.get("sa_payment_intent");
  if(!paymentId){
    try{paymentId=localStorage.getItem("sa.pending.payment.id");}catch{}
  }
  if(!paymentId)return;
  if(paymentId)go("room");
  try{
    const result=await repository.getPaymentStatus(paymentId);
    if(result.status==="approved"){
      try{localStorage.removeItem("sa.pending.payment.id");}catch{}
      toast("¡Pago aprobado! Tu lugar quedó confirmado.",6500);
      clearRosterCache(activeRoom?.id);
      await refreshHome();
      await refreshRoom();
    }else if(result.status==="pending"){
      if(returnState==="failure"){
        toast("El pago no se completó. ¿Te vas a perder la sala?",6500);
      }else if(returnState==="success"){
        toast("Mercado Pago volvió a la aplicación, pero todavía no confirmó el pago. Tu lugar está reservado temporalmente, pero aún no está confirmado. No inicies otro pago mientras verificamos.",9500);
      }else{
        toast("Mercado Pago todavía no confirmó el pago. Tu lugar está reservado temporalmente, pero la inscripción aún no está confirmada. No inicies otro pago por otro medio mientras verificamos.",9000);
      }
    }else if(result.status==="rejected"||result.status==="cancelled"||result.status==="expired"){
      try{localStorage.removeItem("sa.pending.payment.id");}catch{}
      if(returnState==="failure"){
        toast("El pago no se completó. ¿Te vas a perder la sala?",6500);
      }else{
        toast("El pago no se completó y la reserva temporal terminó. No tenés un lugar confirmado. Podés volver a intentar si todavía quedan lugares disponibles.",9000);
      }
    }else{
      toast("Todavía no pudimos confirmar tu inscripción. No tenés un lugar confirmado hasta que Mercado Pago acredite el pago.",8500);
    }
  }catch(error){
    console.error(error);
    if(returnState==="failure"){
      toast("No pudimos verificar el pago. Tu lugar aún no está confirmado.",6500);
    }else{
      toast("Volviste de Mercado Pago, pero todavía no pudimos verificar el pago. Tu lugar no está confirmado hasta que aparezca como aprobado y acreditado.",9500);
    }
  }finally{
    const cleanUrl=new URL(window.location.href);
    cleanUrl.searchParams.delete("mp_payment");
    cleanUrl.searchParams.delete("payment_id");
    cleanUrl.searchParams.delete("sa_payment_intent");
    window.history.replaceState({},document.title,cleanUrl.toString());
  }
}

async function boot(){
  currentProfile=await repository.getProfile();
  if(currentProfile){
    $("nickname").value=currentProfile.nickname||"";
    $("player-id").value=currentProfile.playerId||"";
    $("whatsapp-number").value=currentProfile.whatsapp||"";
    $("mp-alias").value=currentProfile.mpAlias||"";
    $("share-contact").checked=!!currentProfile.shareContact;
  }
  await refreshHome();
  await handlePaymentReturn();
  updateWelcome();
  setInterval(updateWelcome,60000);
  startLocalTimer();
  startLiveSync();
}
boot().catch(error=>{console.error(error);toast("No se pudieron cargar los datos.");});
