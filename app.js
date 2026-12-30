import {APP_CONFIG} from "./config.js";
import {repository} from "./repository.js";

const $=id=>document.getElementById(id);
const PROFILE_KEY="sa.local.profile.v1";
const LIVE_SYNC_INTERVAL_MS=120000;
let rooms=[];
let adminRooms=[];
let adminProfiles=[];
let toastTimer=null;
let syncTimer=null;
let adminBusy=false;

function esc(value){
  return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function digits(value){return String(value??"").replace(/\D/g,"");}
function readLocalProfile(){
  try{
    const value=JSON.parse(localStorage.getItem(PROFILE_KEY)||"null");
    if(!value||typeof value!=="object")return null;
    return {
      nickname:String(value.nickname||"").trim(),
      freeFireId:String(value.freeFireId||"").trim(),
      whatsapp:digits(value.whatsapp),
      mpAlias:String(value.mpAlias||"").trim()
    };
  }catch{return null;}
}
function profileComplete(profile){
  return !!profile&&profile.nickname.length>0&&/^[0-9]{1,32}$/.test(profile.freeFireId)&&/^\d{10}$/.test(profile.whatsapp)&&profile.mpAlias.length>0;
}
function showToast(message,duration=3200){
  const node=$("toast");
  if(!node)return;
  node.textContent=message;
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>node.classList.remove("show"),duration);
}
function setView(name){
  document.querySelectorAll(".view").forEach(node=>node.classList.remove("active"));
  $("view-"+name)?.classList.add("active");
  window.scrollTo({top:0,behavior:"smooth"});
  if(name==="admin")refreshAdmin();
}
function localDate(value,withWeekday=true){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return "Fecha a confirmar";
  return new Intl.DateTimeFormat("es-AR",{
    weekday:withWeekday?"short":undefined,
    day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"
  }).format(date);
}
function dateTimeInput(value){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return "";
  const pad=n=>String(n).padStart(2,"0");
  return date.getFullYear()+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate())+"T"+pad(date.getHours())+":"+pad(date.getMinutes());
}
function greeting(){
  const now=new Date(),hour=now.getHours();
  $("welcome-title").textContent=hour>=6&&hour<12?"BUENOS DÍAS":hour>=12&&hour<20?"BUENAS TARDES":"BUENAS NOCHES";
  $("today-date").textContent="HOY, "+new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"long"}).format(now).toLocaleUpperCase("es-AR");
}
function roomStatus(room){
  if(room.phase==="processing_payments")return "PROCESANDO PAGOS";
  if(room.phase==="finished")return "FINALIZADA";
  if(room.phase==="playing")return "EN JUEGO";
  if(room.phase==="cancelled")return "CANCELADA";
  return new Date(room.startAt).getTime()<=Date.now()?"EN JUEGO":"INSCRIPCIONES ABIERTAS";
}
function countdown(room){
  if(room.phase==="processing_payments")return "PROCESANDO PAGOS";
  if(room.phase==="finished")return "SALA FINALIZADA";
  const remaining=new Date(room.startAt).getTime()-Date.now();
  if(!Number.isFinite(remaining))return "HORARIO A CONFIRMAR";
  if(remaining<=0)return "EN JUEGO";
  const seconds=Math.floor(remaining/1000);
  const days=Math.floor(seconds/86400);
  const hours=Math.floor(seconds%86400/3600);
  const minutes=Math.floor(seconds%3600/60);
  const secs=seconds%60;
  return days>0
    ?"FALTAN "+days+" D · "+String(hours).padStart(2,"0")+":"+String(minutes).padStart(2,"0")+":"+String(secs).padStart(2,"0")
    :"FALTAN "+String(hours).padStart(2,"0")+":"+String(minutes).padStart(2,"0")+":"+String(secs).padStart(2,"0");
}
function sortedRooms(input){
  const order={published:0,playing:1,processing_payments:2,finished:3,cancelled:4};
  return [...input].sort((a,b)=>{
    const aStatus=order[a.phase]??9,bStatus=order[b.phase]??9;
    return aStatus-bStatus||new Date(a.startAt)-new Date(b.startAt);
  });
}
function waUrl(room){
  const number=digits(APP_CONFIG.whatsappNumber||"");
  if(!/^\d{10,15}$/.test(number))return "";
  const profile=readLocalProfile();
  const profileText=profileComplete(profile)
    ?"\n\nMis datos:\nNickname: "+profile.nickname+"\nID Free Fire: "+profile.freeFireId+"\nWhatsApp: "+profile.whatsapp+"\nAlias Mercado Pago: "+profile.mpAlias
    :"";
  const code=String(room.id||"").slice(0,8).toUpperCase();
  const message="Hola, quiero inscribirme en esta sala de Salas Argentina.\nSala: "+room.name+"\nFecha: "+localDate(room.startAt)+"\nCódigo: "+code+profileText;
  return "https://wa.me/"+number+"?text="+encodeURIComponent(message);
}
function youtubeUrl(videoId){
  return /^[A-Za-z0-9_-]{11}$/.test(videoId||"")?"https://www.youtube.com/watch?v="+videoId:"";
}
function rosterHtml(players){
  if(!players?.length)return '<p class="empty public-roster-empty">Todavía no hay jugadores anotados. ¡Podés ser el primero!</p>';
  return players.map(player=>'<div class="public-player"><span class="seat-number">'+String(player.seatNumber||0).padStart(2,"0")+'</span><span class="public-player-name"><strong>'+esc(player.nickname)+'</strong><small>ID Free Fire: '+esc(player.freeFireId)+'</small></span></div>').join("");
}
function roomCard(room,index){
  const status=roomStatus(room);
  const published=room.phase==="published"&&new Date(room.startAt).getTime()>Date.now();
  const full=Number(room.registeredCount)>=48;
  const whatsapp=published&&!full?waUrl(room):"";
  const youtube=youtubeUrl(room.youtubeVideoId);
  const cardClass=index===0?"room-card room-card-primary":"room-card";
  const cta=whatsapp
    ?'<a class="primary-button room-whatsapp-button" href="'+esc(whatsapp)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>'
    :'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":room.phase==="finished"?"SALA FINALIZADA":room.phase==="playing"?"SALA EN JUEGO":room.phase==="processing_payments"?"PROCESANDO PAGOS":"INSCRIPCIONES CERRADAS")+'</button>';
  const live=youtube
    ?'<a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">🔴 MIRAR EN VIVO <span>↗</span></a>'
    :'<span class="room-live-placeholder">Directo aún no publicado</span>';
  const players=Array.isArray(room.players)?room.players:[];
  const registered=Number(room.registeredCount||0);
  const progress=Math.min(100,Math.max(0,registered/48*100));
  return `<article class="${cardClass}" data-room-id="${esc(room.id)}">
    <div class="room-card-top"><span class="room-phase room-phase-${esc(room.phase)}">${esc(status)}</span><span class="room-card-code">SALA ${esc(String(room.id).slice(0,8).toUpperCase())}</span></div>
    <div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>
    <div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3>${esc(room.name)}</h3><p class="room-date-label">${esc(localDate(room.startAt))}</p>
    <div class="room-countdown" data-room-timer="${esc(room.id)}">${esc(countdown(room))}</div>
    <div class="room-stats"><span><strong>${registered}</strong> / 48 INSCRIPTOS</span><span>INSCRIPCIÓN <strong>$${Number(room.entryFeeArs||0).toLocaleString("es-AR")}</strong></span><span>PREMIO/KILL <strong>$${Number(room.rewardPerKillArs||0).toLocaleString("es-AR")}</strong></span></div>
    <div class="room-player-progress"><span style="width:${progress}%"></span></div>
    <div class="room-card-actions">${cta}${live}</div></div></div>
    <section class="public-roster"><div class="public-roster-title"><h4>JUGADORES INSCRIPTOS</h4><span>${registered} / 48</span></div><div class="public-player-list">${rosterHtml(players)}</div></section>
  </article>`;
}
function renderHome(){
  greeting();
  const ordered=sortedRooms(rooms.filter(room=>room.phase!=="cancelled"));
  const primary=ordered[0]||null;
  $("system-status").textContent=navigator.onLine?"SISTEMA ACTIVO":"SIN CONEXIÓN";
  const root=$("public-rooms");
  if(!ordered.length){
    root.innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">✦</span><h2>MUY PRONTO SE VIENEN SALAS</h2><p>Estamos preparando las próximas partidas.</p><span class="empty-state-foot">VOLVÉ A REVISAR MÁS TARDE</span></article>';
  }else{
    root.innerHTML=ordered.map(roomCard).join("");
  }
  $("public-error").textContent="";
}
async function refreshRooms(){
  try{
    const result=await repository.getRooms();
    rooms=Array.isArray(result?.rooms)?result.rooms:[];
    renderHome();
  }catch(error){
    console.error("No se pudieron actualizar las salas:",error);
    $("public-error").textContent=rooms.length
      ?"No se pudo actualizar ahora. Mostramos la última información cargada."
      :"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
    if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
  }
}
function updateTimers(){
  const primary=sortedRooms(rooms.filter(room=>!["finished","cancelled"].includes(room.phase)))[0];
  if(primary){
    document.querySelectorAll("[data-room-timer]").forEach(node=>{
      const room=rooms.find(item=>item.id===node.dataset.roomTimer);
      if(room)node.textContent=countdown(room);
    });
  }
  greeting();
}
function showProfile(){
  const panel=$("profile-panel");
  panel.hidden=!panel.hidden;
  if(!panel.hidden){
    const profile=readLocalProfile()||{};
    $("local-nickname").value=profile.nickname||"";
    $("local-player-id").value=profile.freeFireId||"";
    $("local-whatsapp").value=profile.whatsapp||"";
    $("local-mp-alias").value=profile.mpAlias||"";
    panel.scrollIntoView({behavior:"smooth",block:"center"});
  }
}
function saveProfile(event){
  event.preventDefault();
  const profile={
    nickname:$("local-nickname").value.trim(),
    freeFireId:$("local-player-id").value.trim(),
    whatsapp:digits($("local-whatsapp").value),
    mpAlias:$("local-mp-alias").value.trim()
  };
  if(!profileComplete(profile)){
    $("profile-status").textContent="Completá los cuatro datos para armar automáticamente el mensaje de WhatsApp. También podés usar la app sin guardarlos.";
    return;
  }
  try{
    localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
    $("profile-status").textContent="Listo. Los datos quedaron guardados solamente en este dispositivo.";
    showToast("Datos guardados en este celular.");
  }catch(error){
    console.error(error);
    $("profile-status").textContent="Este navegador no permitió guardar los datos. Podés inscribirte igual por WhatsApp.";
  }
}
function renderAdminEntry(entry,room){
  const canEdit=room.phase==="processing_payments";
  const details='<div class="admin-entry-details"><span>WhatsApp: '+(entry.whatsapp?'<a href="https://wa.me/549'+esc(entry.whatsapp)+'" target="_blank" rel="noopener">'+esc(entry.whatsapp)+'</a>':"No cargado")+'</span><span>Alias MP: <b>'+esc(entry.mpAlias||"No cargado")+'</b></span><span>Inscripción: $'+Number(entry.entryFeeArs||0).toLocaleString("es-AR")+'</span></div>';
  const kills=canEdit
    ?'<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong><button class="load-more" type="submit">GUARDAR</button></form>'
    :'<div class="admin-kills-summary"><span>'+Number(entry.kills||0)+' KILLS</span><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong></div>';
  return '<article class="admin-manual-entry"><div class="admin-entry-heading"><span class="seat-number">'+String(entry.seatNumber).padStart(2,"0")+'</span><div><strong>'+esc(entry.nickname)+'</strong><small>ID Free Fire: '+esc(entry.freeFireId)+'</small></div></div>'+details+kills+'</article>';
}
function renderAdminRoom(room){
  const active=!["finished","cancelled"].includes(room.phase);
  const published=room.phase==="published"&&new Date(room.startAt).getTime()>Date.now();
  const processing=room.phase==="processing_payments";
  const players=(room.players||[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">Todavía no hay jugadores cargados.</p>';
  const knownProfiles=adminProfiles.filter(profile=>!(room.players||[]).some(entry=>entry.freeFireId===profile.freeFireId));
  const profilePicker=knownProfiles.length
    ?'<label class="legacy-profile-picker">USAR PERFIL YA GUARDADO<select data-profile-pick><option value="">Elegir jugador anterior...</option>'+knownProfiles.map(profile=>'<option value="'+esc(profile.freeFireId)+'">'+esc(profile.nickname)+' · '+esc(profile.freeFireId)+'</option>').join("")+'</select></label>'
    :"";
  const entryForm=published
    ?'<form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><h4>CARGAR INSCRIPTO</h4>'+profilePicker+'<div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form>'
    :"";
  const edit=published&&Number(room.registeredCount)===0
    ?'<details class="admin-edit-room"><summary>EDITAR DATOS DE ESTA SALA</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><label>DIRECTO YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+(room.youtubeVideoId?'https://www.youtube.com/watch?v='+esc(room.youtubeVideoId):'')+'"></label><button class="load-more" type="submit">GUARDAR CAMBIOS</button></form></details>'
    :"";
  let actions="";
  if(published){
    actions='<p class="admin-room-help">Las inscripciones están abiertas. Cargá al jugador cuando confirmes el pago por WhatsApp.</p><button class="load-more" type="button" data-room-phase="playing" data-room-id="'+esc(room.id)+'" disabled>LA SALA PASA A JUEGO AL LLEGAR EL HORARIO</button>';
  }else if(room.phase==="playing"){
    actions='<button class="primary-button wide" type="button" data-room-phase="processing_payments" data-room-id="'+esc(room.id)+'">TERMINÓ LA PARTIDA · PROCESAR PAGOS <span>→</span></button>';
  }else if(processing){
    actions='<button class="primary-button wide" type="button" data-room-phase="finished" data-room-id="'+esc(room.id)+'">FINALIZAR Y GUARDAR EN HISTORIAL <span>✓</span></button>';
  }
  const youtube=youtubeUrl(room.youtubeVideoId);
  return '<article class="admin-room-card '+(active?'':'admin-room-history')+'" data-admin-room="'+esc(room.id)+'">'+
    '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 inscriptos</p></div><span class="room-card-code">'+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
    '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+Number(room.entryFeeArs||0).toLocaleString("es-AR")+'</b></span><span>POR KILL <b>$'+Number(room.rewardPerKillArs||0).toLocaleString("es-AR")+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+Number(room.totalPayoutArs||0).toLocaleString("es-AR")+'</b></span></div>'+
    (youtube?'<a class="youtube-open" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR DIRECTO DE ESTA SALA ↗</a>':'')+
    entryForm+edit+'<div class="admin-entries"><div class="public-roster-title"><h4>JUGADORES Y RESULTADOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+players+'</div>'+actions+'</article>';
}
function renderAdmin(){
  const root=$("admin-rooms");
  if(!adminRooms.length){
    root.innerHTML='<p class="empty">Todavía no hay salas. Creá la primera desde el panel.</p>';
    return;
  }
  root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(){
  if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
  adminBusy=true;
  try{
    const result=await repository.getAdminRooms();
    adminRooms=Array.isArray(result?.rooms)?result.rooms:[];
    adminProfiles=Array.isArray(result?.profiles)?result.profiles:[];
    renderAdmin();
    $("admin-status").textContent="";
  }catch(error){
    console.error("No se pudieron cargar las salas de administración:",error);
    $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
    if(error?.status===401){repository.logoutAdmin();setView("login");}
  }finally{
    adminBusy=false;
  }
}
async function createRoom(event){
  event.preventDefault();
  const button=$("save-room");
  if(button.disabled)return;
  const startAt=$("start-at").value;
  const startDate=new Date(startAt);
  if(!Number.isFinite(startDate.getTime())||startDate.getTime()<=Date.now()){
    $("room-form-status").textContent="Elegí una fecha y hora futuras.";
    return;
  }
  const input={
    name:$("room-name").value.trim(),
    startAt:startDate.toISOString(),
    youtubeUrl:$("youtube-live-url").value.trim(),
    entryFeeArs:Number($("entry-fee").value),
    rewardPerKillArs:Number($("kill-reward").value)
  };
  if(!input.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
  button.disabled=true;
  button.textContent="PUBLICANDO...";
  try{
    await repository.createRoom(input);
    $("room-form").reset();
    $("entry-fee").value="1300";
    $("kill-reward").value="1000";
    $("room-form-status").textContent="Sala publicada. Las inscripciones están abiertas.";
    showToast("Sala publicada correctamente.");
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    $("room-form-status").textContent=error.message||"No se pudo publicar la sala.";
  }finally{
    button.disabled=false;
    button.innerHTML='PUBLICAR SALA <span>→</span>';
  }
}
async function adminAction(button,work,successMessage){
  if(button.disabled)return;
  button.disabled=true;
  const original=button.textContent;
  button.textContent="GUARDANDO...";
  try{
    await work();
    showToast(successMessage);
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);
  }finally{
    button.disabled=false;
    button.textContent=original;
  }
}
function bindAdminRoomEvents(){
  const root=$("admin-rooms");
  root.addEventListener("submit",async event=>{
    const addForm=event.target.closest("[data-add-player]");
    if(addForm){
      event.preventDefault();
      const data=new FormData(addForm);
      const button=addForm.querySelector('button[type="submit"]');
      const roomId=addForm.dataset.roomId;
      const player={
        nickname:String(data.get("nickname")||"").trim(),
        freeFireId:String(data.get("freeFireId")||"").trim(),
        whatsapp:digits(data.get("whatsapp")),
        mpAlias:String(data.get("mpAlias")||"").trim()
      };
      await adminAction(button,()=>repository.addPlayer(roomId,player),"Jugador agregado. Lugar asignado correctamente.");
      return;
    }
    const killsForm=event.target.closest("[data-update-kills]");
    if(killsForm){
      event.preventDefault();
      const button=killsForm.querySelector('button[type="submit"]');
      const kills=Number(killsForm.querySelector("[data-kills-input]").value);
      const roomId=killsForm.dataset.roomId,entryId=killsForm.dataset.entryId;
      await adminAction(button,()=>repository.updateKills(roomId,entryId,kills),"Kills y premio actualizados.");
      return;
    }
    const editForm=event.target.closest("[data-edit-room]");
    if(editForm){
      event.preventDefault();
      const data=new FormData(editForm);
      const start=new Date(String(data.get("startAt")||""));
      if(!Number.isFinite(start.getTime())||start.getTime()<=Date.now()){
        showToast("La fecha y hora deben ser futuras.");return;
      }
      const button=editForm.querySelector('button[type="submit"]');
      await adminAction(button,()=>repository.updateRoom(editForm.dataset.roomId,{
        name:String(data.get("name")||"").trim(),
        startAt:start.toISOString(),
        youtubeUrl:String(data.get("youtubeUrl")||"").trim()
      }),"Datos de la sala actualizados.");
    }
  });
  root.addEventListener("change",event=>{
    const picker=event.target.closest("[data-profile-pick]");
    if(!picker)return;
    const form=picker.closest("[data-add-player]");
    const profile=adminProfiles.find(item=>item.freeFireId===picker.value);
    if(!form||!profile)return;
    form.elements.namedItem("nickname").value=profile.nickname||"";
    form.elements.namedItem("freeFireId").value=profile.freeFireId||"";
    form.elements.namedItem("whatsapp").value=profile.whatsapp||"";
    form.elements.namedItem("mpAlias").value=profile.mpAlias||"";
  });
  root.addEventListener("click",event=>{
    const button=event.target.closest("[data-room-phase]");
    if(!button)return;
    const roomId=button.dataset.roomId,phase=button.dataset.roomPhase;
    if(phase==="finished"&&!window.confirm("¿Finalizar esta sala? Sus jugadores, kills y premios quedarán guardados en el historial."))return;
    adminAction(button,()=>repository.setRoomPhase(roomId,phase),
      phase==="processing_payments"?"Sala en procesamiento de pagos. Ya podés cargar las kills.":
      phase==="finished"?"Sala finalizada y guardada en el historial.":"Estado actualizado.");
  });
}
function startPeriodicSync(){
  if(syncTimer)clearInterval(syncTimer);
  syncTimer=setInterval(()=>{
    if(document.visibilityState!=="visible"||!navigator.onLine)return;
    if($("view-home").classList.contains("active"))refreshRooms();
    if($("view-admin").classList.contains("active"))refreshAdmin();
  },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
  document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{
    event.preventDefault();setView("home");refreshRooms();
  }));
  document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{
    const target=node.dataset.view;
    if(target==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");
    else setView(target);
  }));
  $("open-profile").addEventListener("click",showProfile);
  $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
  $("local-profile-form").addEventListener("submit",saveProfile);
  $("clear-profile").addEventListener("click",()=>{
    try{localStorage.removeItem(PROFILE_KEY);}catch{}
    $("local-profile-form").reset();
    $("profile-status").textContent="Se borraron los datos guardados en este dispositivo.";
    showToast("Datos locales borrados.");
  });
  $("room-form").addEventListener("submit",createRoom);
  $("login-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('button[type="submit"]');
    button.disabled=true;
    $("login-error").textContent="";
    try{
      await repository.loginAdmin($("admin-pin").value);
      $("admin-pin").value="";
      $("admin-logout").hidden=false;
      setView("admin");
      showToast("Acceso de administración correcto.");
    }catch(error){
      $("login-error").textContent=error.message||"No se pudo iniciar sesión.";
    }finally{button.disabled=false;}
  });
  $("admin-logout").addEventListener("click",()=>{
    repository.logoutAdmin();
    $("admin-logout").hidden=true;
    setView("home");
    showToast("Sesión de administración cerrada.");
  });
  $("refresh-admin").addEventListener("click",refreshAdmin);
  $("public-rooms").addEventListener("click",event=>{
    if(event.target.closest("#retry-rooms"))refreshRooms();
  });
  bindAdminRoomEvents();
}
async function boot(){
  bindUi();
  $("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
  greeting();
  await refreshRooms();
  updateTimers();
  setInterval(updateTimers,1000);
  startPeriodicSync();
}
boot().catch(error=>{
  console.error("Error al iniciar Salas Argentina:",error);
  showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);
});
+Number(room.entryFeeArs||0).toLocaleString("es-AR")+'</strong></span><span>PREMIO/KILL <strong>
    '<div class="room-player-progress"><span style="width:'+Math.min(100,Math.max(0,Number(room.registeredCount||0)/48*100))+'%"></span></div>'+
    '<div class="room-card-actions">'+cta+live+'</div></div></div>'+
    '<section class="public-roster"><div class="public-roster-title"><h4>JUGADORES INSCRIPTOS</h4><span>'+Number(room.registeredCount||0)+' / 48</span></div><div class="public-player-list">'+rosterHtml(players)+'</div></section>'+
    '</article>';
}
function renderHome(){
  greeting();
  const ordered=sortedRooms(rooms.filter(room=>!["finished","cancelled"].includes(room.phase)));
  const primary=ordered[0]||null;
  $("system-status").textContent=navigator.onLine?"SISTEMA ACTIVO":"SIN CONEXIÓN";
  const root=$("public-rooms");
  if(!ordered.length){
    root.innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">✦</span><h2>MUY PRONTO SE VIENEN SALAS</h2><p>Estamos preparando las próximas partidas.</p><span class="empty-state-foot">VOLVÉ A REVISAR MÁS TARDE</span></article>';
  }else{
    root.innerHTML=ordered.map(roomCard).join("");
  }
  $("public-error").textContent="";
}
async function refreshRooms(){
  try{
    const result=await repository.getRooms();
    rooms=Array.isArray(result?.rooms)?result.rooms:[];
    renderHome();
  }catch(error){
    console.error("No se pudieron actualizar las salas:",error);
    $("public-error").textContent=rooms.length
      ?"No se pudo actualizar ahora. Mostramos la última información cargada."
      :"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
    if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
  }
}
function updateTimers(){
  const primary=sortedRooms(rooms.filter(room=>!["finished","cancelled"].includes(room.phase)))[0];
  if(primary){
    document.querySelectorAll("[data-room-timer]").forEach(node=>{
      const room=rooms.find(item=>item.id===node.dataset.roomTimer);
      if(room)node.textContent=countdown(room);
    });
  }
  greeting();
}
function showProfile(){
  const panel=$("profile-panel");
  panel.hidden=!panel.hidden;
  if(!panel.hidden){
    const profile=readLocalProfile()||{};
    $("local-nickname").value=profile.nickname||"";
    $("local-player-id").value=profile.freeFireId||"";
    $("local-whatsapp").value=profile.whatsapp||"";
    $("local-mp-alias").value=profile.mpAlias||"";
    panel.scrollIntoView({behavior:"smooth",block:"center"});
  }
}
function saveProfile(event){
  event.preventDefault();
  const profile={
    nickname:$("local-nickname").value.trim(),
    freeFireId:$("local-player-id").value.trim(),
    whatsapp:digits($("local-whatsapp").value),
    mpAlias:$("local-mp-alias").value.trim()
  };
  if(!profileComplete(profile)){
    $("profile-status").textContent="Completá los cuatro datos para armar automáticamente el mensaje de WhatsApp. También podés usar la app sin guardarlos.";
    return;
  }
  try{
    localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
    $("profile-status").textContent="Listo. Los datos quedaron guardados solamente en este dispositivo.";
    showToast("Datos guardados en este celular.");
  }catch(error){
    console.error(error);
    $("profile-status").textContent="Este navegador no permitió guardar los datos. Podés inscribirte igual por WhatsApp.";
  }
}
function renderAdminEntry(entry,room){
  const canEdit=room.phase==="processing_payments";
  const details='<div class="admin-entry-details"><span>WhatsApp: '+(entry.whatsapp?'<a href="https://wa.me/549'+esc(entry.whatsapp)+'" target="_blank" rel="noopener">'+esc(entry.whatsapp)+'</a>':"No cargado")+'</span><span>Alias MP: <b>'+esc(entry.mpAlias||"No cargado")+'</b></span><span>Inscripción: $'+Number(entry.entryFeeArs||0).toLocaleString("es-AR")+'</span></div>';
  const kills=canEdit
    ?'<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong><button class="load-more" type="submit">GUARDAR</button></form>'
    :'<div class="admin-kills-summary"><span>'+Number(entry.kills||0)+' KILLS</span><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong></div>';
  return '<article class="admin-manual-entry"><div class="admin-entry-heading"><span class="seat-number">'+String(entry.seatNumber).padStart(2,"0")+'</span><div><strong>'+esc(entry.nickname)+'</strong><small>ID Free Fire: '+esc(entry.freeFireId)+'</small></div></div>'+details+kills+'</article>';
}
function renderAdminRoom(room){
  const active=!["finished","cancelled"].includes(room.phase);
  const published=room.phase==="published"&&new Date(room.startAt).getTime()>Date.now();
  const processing=room.phase==="processing_payments";
  const players=(room.players||[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">Todavía no hay jugadores cargados.</p>';
  const entryForm=published
    ?'<form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><h4>CARGAR INSCRIPTO</h4><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form>'
    :"";
  const edit=published&&Number(room.registeredCount)===0
    ?'<details class="admin-edit-room"><summary>EDITAR DATOS DE ESTA SALA</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><label>DIRECTO YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+(room.youtubeVideoId?'https://www.youtube.com/watch?v='+esc(room.youtubeVideoId):'')+'"></label><button class="load-more" type="submit">GUARDAR CAMBIOS</button></form></details>'
    :"";
  let actions="";
  if(published){
    actions='<p class="admin-room-help">Las inscripciones están abiertas. Cargá al jugador cuando confirmes el pago por WhatsApp.</p><button class="load-more" type="button" data-room-phase="playing" data-room-id="'+esc(room.id)+'" disabled>LA SALA PASA A JUEGO AL LLEGAR EL HORARIO</button>';
  }else if(room.phase==="playing"){
    actions='<button class="primary-button wide" type="button" data-room-phase="processing_payments" data-room-id="'+esc(room.id)+'">TERMINÓ LA PARTIDA · PROCESAR PAGOS <span>→</span></button>';
  }else if(processing){
    actions='<button class="primary-button wide" type="button" data-room-phase="finished" data-room-id="'+esc(room.id)+'">FINALIZAR Y GUARDAR EN HISTORIAL <span>✓</span></button>';
  }
  const youtube=youtubeUrl(room.youtubeVideoId);
  return '<article class="admin-room-card '+(active?'':'admin-room-history')+'" data-admin-room="'+esc(room.id)+'">'+
    '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 inscriptos</p></div><span class="room-card-code">'+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
    '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+Number(room.entryFeeArs||0).toLocaleString("es-AR")+'</b></span><span>POR KILL <b>$'+Number(room.rewardPerKillArs||0).toLocaleString("es-AR")+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+Number(room.totalPayoutArs||0).toLocaleString("es-AR")+'</b></span></div>'+
    (youtube?'<a class="youtube-open" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR DIRECTO DE ESTA SALA ↗</a>':'')+
    entryForm+edit+'<div class="admin-entries"><div class="public-roster-title"><h4>JUGADORES Y RESULTADOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+players+'</div>'+actions+'</article>';
}
function renderAdmin(){
  const root=$("admin-rooms");
  if(!adminRooms.length){
    root.innerHTML='<p class="empty">Todavía no hay salas. Creá la primera desde el panel.</p>';
    return;
  }
  root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(){
  if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
  adminBusy=true;
  try{
    const result=await repository.getAdminRooms();
    adminRooms=Array.isArray(result?.rooms)?result.rooms:[];
    renderAdmin();
    $("admin-status").textContent="";
  }catch(error){
    console.error("No se pudieron cargar las salas de administración:",error);
    $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
    if(error?.status===401){repository.logoutAdmin();setView("login");}
  }finally{
    adminBusy=false;
  }
}
async function createRoom(event){
  event.preventDefault();
  const button=$("save-room");
  if(button.disabled)return;
  const startAt=$("start-at").value;
  const startDate=new Date(startAt);
  if(!Number.isFinite(startDate.getTime())||startDate.getTime()<=Date.now()){
    $("room-form-status").textContent="Elegí una fecha y hora futuras.";
    return;
  }
  const input={
    name:$("room-name").value.trim(),
    startAt:startDate.toISOString(),
    youtubeUrl:$("youtube-live-url").value.trim(),
    entryFeeArs:Number($("entry-fee").value),
    rewardPerKillArs:Number($("kill-reward").value)
  };
  if(!input.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
  button.disabled=true;
  button.textContent="PUBLICANDO...";
  try{
    await repository.createRoom(input);
    $("room-form").reset();
    $("entry-fee").value="1300";
    $("kill-reward").value="1000";
    $("room-form-status").textContent="Sala publicada. Las inscripciones están abiertas.";
    showToast("Sala publicada correctamente.");
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    $("room-form-status").textContent=error.message||"No se pudo publicar la sala.";
  }finally{
    button.disabled=false;
    button.innerHTML='PUBLICAR SALA <span>→</span>';
  }
}
async function adminAction(button,work,successMessage){
  if(button.disabled)return;
  button.disabled=true;
  const original=button.textContent;
  button.textContent="GUARDANDO...";
  try{
    await work();
    showToast(successMessage);
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);
  }finally{
    button.disabled=false;
    button.textContent=original;
  }
}
function bindAdminRoomEvents(){
  const root=$("admin-rooms");
  root.addEventListener("submit",async event=>{
    const addForm=event.target.closest("[data-add-player]");
    if(addForm){
      event.preventDefault();
      const data=new FormData(addForm);
      const button=addForm.querySelector('button[type="submit"]');
      const roomId=addForm.dataset.roomId;
      const player={
        nickname:String(data.get("nickname")||"").trim(),
        freeFireId:String(data.get("freeFireId")||"").trim(),
        whatsapp:digits(data.get("whatsapp")),
        mpAlias:String(data.get("mpAlias")||"").trim()
      };
      await adminAction(button,()=>repository.addPlayer(roomId,player),"Jugador agregado. Lugar asignado correctamente.");
      return;
    }
    const killsForm=event.target.closest("[data-update-kills]");
    if(killsForm){
      event.preventDefault();
      const button=killsForm.querySelector('button[type="submit"]');
      const kills=Number(killsForm.querySelector("[data-kills-input]").value);
      const roomId=killsForm.dataset.roomId,entryId=killsForm.dataset.entryId;
      await adminAction(button,()=>repository.updateKills(roomId,entryId,kills),"Kills y premio actualizados.");
      return;
    }
    const editForm=event.target.closest("[data-edit-room]");
    if(editForm){
      event.preventDefault();
      const data=new FormData(editForm);
      const start=new Date(String(data.get("startAt")||""));
      if(!Number.isFinite(start.getTime())||start.getTime()<=Date.now()){
        showToast("La fecha y hora deben ser futuras.");return;
      }
      const button=editForm.querySelector('button[type="submit"]');
      await adminAction(button,()=>repository.updateRoom(editForm.dataset.roomId,{
        name:String(data.get("name")||"").trim(),
        startAt:start.toISOString(),
        youtubeUrl:String(data.get("youtubeUrl")||"").trim()
      }),"Datos de la sala actualizados.");
    }
  });
  root.addEventListener("click",event=>{
    const button=event.target.closest("[data-room-phase]");
    if(!button)return;
    const roomId=button.dataset.roomId,phase=button.dataset.roomPhase;
    if(phase==="finished"&&!window.confirm("¿Finalizar esta sala? Sus jugadores, kills y premios quedarán guardados en el historial."))return;
    adminAction(button,()=>repository.setRoomPhase(roomId,phase),
      phase==="processing_payments"?"Sala en procesamiento de pagos. Ya podés cargar las kills.":
      phase==="finished"?"Sala finalizada y guardada en el historial.":"Estado actualizado.");
  });
}
function startPeriodicSync(){
  if(syncTimer)clearInterval(syncTimer);
  syncTimer=setInterval(()=>{
    if(document.visibilityState!=="visible"||!navigator.onLine)return;
    if($("view-home").classList.contains("active"))refreshRooms();
    if($("view-admin").classList.contains("active"))refreshAdmin();
  },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
  document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{
    event.preventDefault();setView("home");refreshRooms();
  }));
  document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{
    const target=node.dataset.view;
    if(target==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");
    else setView(target);
  }));
  $("open-profile").addEventListener("click",showProfile);
  $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
  $("local-profile-form").addEventListener("submit",saveProfile);
  $("clear-profile").addEventListener("click",()=>{
    try{localStorage.removeItem(PROFILE_KEY);}catch{}
    $("local-profile-form").reset();
    $("profile-status").textContent="Se borraron los datos guardados en este dispositivo.";
    showToast("Datos locales borrados.");
  });
  $("room-form").addEventListener("submit",createRoom);
  $("login-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('button[type="submit"]');
    button.disabled=true;
    $("login-error").textContent="";
    try{
      await repository.loginAdmin($("admin-pin").value);
      $("admin-pin").value="";
      $("admin-logout").hidden=false;
      setView("admin");
      showToast("Acceso de administración correcto.");
    }catch(error){
      $("login-error").textContent=error.message||"No se pudo iniciar sesión.";
    }finally{button.disabled=false;}
  });
  $("admin-logout").addEventListener("click",()=>{
    repository.logoutAdmin();
    $("admin-logout").hidden=true;
    setView("home");
    showToast("Sesión de administración cerrada.");
  });
  $("refresh-admin").addEventListener("click",refreshAdmin);
  $("public-rooms").addEventListener("click",event=>{
    if(event.target.closest("#retry-rooms"))refreshRooms();
  });
  bindAdminRoomEvents();
}
async function boot(){
  bindUi();
  $("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
  greeting();
  await refreshRooms();
  updateTimers();
  setInterval(updateTimers,1000);
  startPeriodicSync();
}
boot().catch(error=>{
  console.error("Error al iniciar Salas Argentina:",error);
  showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);
});
+Number(room.rewardPerKillArs||0).toLocaleString("es-AR")+'</strong></span></div>'+
    '<div class="room-player-progress"><span style="width:'+Math.min(100,Math.max(0,Number(room.registeredCount||0)/48*100))+'%"></span></div>'+
    '<div class="room-card-actions">'+cta+live+'</div></div></div>'+
    '<section class="public-roster"><div class="public-roster-title"><h4>JUGADORES INSCRIPTOS</h4><span>'+Number(room.registeredCount||0)+' / 48</span></div><div class="public-player-list">'+rosterHtml(players)+'</div></section>'+
    '</article>';
}
function renderHome(){
  greeting();
  const ordered=sortedRooms(rooms.filter(room=>!["finished","cancelled"].includes(room.phase)));
  const primary=ordered[0]||null;
  $("system-status").textContent=navigator.onLine?"SISTEMA ACTIVO":"SIN CONEXIÓN";
  const root=$("public-rooms");
  if(!ordered.length){
    root.innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">✦</span><h2>MUY PRONTO SE VIENEN SALAS</h2><p>Estamos preparando las próximas partidas.</p><span class="empty-state-foot">VOLVÉ A REVISAR MÁS TARDE</span></article>';
  }else{
    root.innerHTML=ordered.map(roomCard).join("");
  }
  $("public-error").textContent="";
}
async function refreshRooms(){
  try{
    const result=await repository.getRooms();
    rooms=Array.isArray(result?.rooms)?result.rooms:[];
    renderHome();
  }catch(error){
    console.error("No se pudieron actualizar las salas:",error);
    $("public-error").textContent=rooms.length
      ?"No se pudo actualizar ahora. Mostramos la última información cargada."
      :"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
    if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
  }
}
function updateTimers(){
  const primary=sortedRooms(rooms.filter(room=>!["finished","cancelled"].includes(room.phase)))[0];
  if(primary){
    document.querySelectorAll("[data-room-timer]").forEach(node=>{
      const room=rooms.find(item=>item.id===node.dataset.roomTimer);
      if(room)node.textContent=countdown(room);
    });
  }
  greeting();
}
function showProfile(){
  const panel=$("profile-panel");
  panel.hidden=!panel.hidden;
  if(!panel.hidden){
    const profile=readLocalProfile()||{};
    $("local-nickname").value=profile.nickname||"";
    $("local-player-id").value=profile.freeFireId||"";
    $("local-whatsapp").value=profile.whatsapp||"";
    $("local-mp-alias").value=profile.mpAlias||"";
    panel.scrollIntoView({behavior:"smooth",block:"center"});
  }
}
function saveProfile(event){
  event.preventDefault();
  const profile={
    nickname:$("local-nickname").value.trim(),
    freeFireId:$("local-player-id").value.trim(),
    whatsapp:digits($("local-whatsapp").value),
    mpAlias:$("local-mp-alias").value.trim()
  };
  if(!profileComplete(profile)){
    $("profile-status").textContent="Completá los cuatro datos para armar automáticamente el mensaje de WhatsApp. También podés usar la app sin guardarlos.";
    return;
  }
  try{
    localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
    $("profile-status").textContent="Listo. Los datos quedaron guardados solamente en este dispositivo.";
    showToast("Datos guardados en este celular.");
  }catch(error){
    console.error(error);
    $("profile-status").textContent="Este navegador no permitió guardar los datos. Podés inscribirte igual por WhatsApp.";
  }
}
function renderAdminEntry(entry,room){
  const canEdit=room.phase==="processing_payments";
  const details='<div class="admin-entry-details"><span>WhatsApp: '+(entry.whatsapp?'<a href="https://wa.me/549'+esc(entry.whatsapp)+'" target="_blank" rel="noopener">'+esc(entry.whatsapp)+'</a>':"No cargado")+'</span><span>Alias MP: <b>'+esc(entry.mpAlias||"No cargado")+'</b></span><span>Inscripción: $'+Number(entry.entryFeeArs||0).toLocaleString("es-AR")+'</span></div>';
  const kills=canEdit
    ?'<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong><button class="load-more" type="submit">GUARDAR</button></form>'
    :'<div class="admin-kills-summary"><span>'+Number(entry.kills||0)+' KILLS</span><strong>$'+Number(entry.amountArs||0).toLocaleString("es-AR")+' ARS</strong></div>';
  return '<article class="admin-manual-entry"><div class="admin-entry-heading"><span class="seat-number">'+String(entry.seatNumber).padStart(2,"0")+'</span><div><strong>'+esc(entry.nickname)+'</strong><small>ID Free Fire: '+esc(entry.freeFireId)+'</small></div></div>'+details+kills+'</article>';
}
function renderAdminRoom(room){
  const active=!["finished","cancelled"].includes(room.phase);
  const published=room.phase==="published"&&new Date(room.startAt).getTime()>Date.now();
  const processing=room.phase==="processing_payments";
  const players=(room.players||[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">Todavía no hay jugadores cargados.</p>';
  const entryForm=published
    ?'<form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><h4>CARGAR INSCRIPTO</h4><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form>'
    :"";
  const edit=published&&Number(room.registeredCount)===0
    ?'<details class="admin-edit-room"><summary>EDITAR DATOS DE ESTA SALA</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><label>DIRECTO YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+(room.youtubeVideoId?'https://www.youtube.com/watch?v='+esc(room.youtubeVideoId):'')+'"></label><button class="load-more" type="submit">GUARDAR CAMBIOS</button></form></details>'
    :"";
  let actions="";
  if(published){
    actions='<p class="admin-room-help">Las inscripciones están abiertas. Cargá al jugador cuando confirmes el pago por WhatsApp.</p><button class="load-more" type="button" data-room-phase="playing" data-room-id="'+esc(room.id)+'" disabled>LA SALA PASA A JUEGO AL LLEGAR EL HORARIO</button>';
  }else if(room.phase==="playing"){
    actions='<button class="primary-button wide" type="button" data-room-phase="processing_payments" data-room-id="'+esc(room.id)+'">TERMINÓ LA PARTIDA · PROCESAR PAGOS <span>→</span></button>';
  }else if(processing){
    actions='<button class="primary-button wide" type="button" data-room-phase="finished" data-room-id="'+esc(room.id)+'">FINALIZAR Y GUARDAR EN HISTORIAL <span>✓</span></button>';
  }
  const youtube=youtubeUrl(room.youtubeVideoId);
  return '<article class="admin-room-card '+(active?'':'admin-room-history')+'" data-admin-room="'+esc(room.id)+'">'+
    '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 inscriptos</p></div><span class="room-card-code">'+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
    '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+Number(room.entryFeeArs||0).toLocaleString("es-AR")+'</b></span><span>POR KILL <b>$'+Number(room.rewardPerKillArs||0).toLocaleString("es-AR")+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+Number(room.totalPayoutArs||0).toLocaleString("es-AR")+'</b></span></div>'+
    (youtube?'<a class="youtube-open" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR DIRECTO DE ESTA SALA ↗</a>':'')+
    entryForm+edit+'<div class="admin-entries"><div class="public-roster-title"><h4>JUGADORES Y RESULTADOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+players+'</div>'+actions+'</article>';
}
function renderAdmin(){
  const root=$("admin-rooms");
  if(!adminRooms.length){
    root.innerHTML='<p class="empty">Todavía no hay salas. Creá la primera desde el panel.</p>';
    return;
  }
  root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(){
  if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
  adminBusy=true;
  try{
    const result=await repository.getAdminRooms();
    adminRooms=Array.isArray(result?.rooms)?result.rooms:[];
    renderAdmin();
    $("admin-status").textContent="";
  }catch(error){
    console.error("No se pudieron cargar las salas de administración:",error);
    $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
    if(error?.status===401){repository.logoutAdmin();setView("login");}
  }finally{
    adminBusy=false;
  }
}
async function createRoom(event){
  event.preventDefault();
  const button=$("save-room");
  if(button.disabled)return;
  const startAt=$("start-at").value;
  const startDate=new Date(startAt);
  if(!Number.isFinite(startDate.getTime())||startDate.getTime()<=Date.now()){
    $("room-form-status").textContent="Elegí una fecha y hora futuras.";
    return;
  }
  const input={
    name:$("room-name").value.trim(),
    startAt:startDate.toISOString(),
    youtubeUrl:$("youtube-live-url").value.trim(),
    entryFeeArs:Number($("entry-fee").value),
    rewardPerKillArs:Number($("kill-reward").value)
  };
  if(!input.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
  button.disabled=true;
  button.textContent="PUBLICANDO...";
  try{
    await repository.createRoom(input);
    $("room-form").reset();
    $("entry-fee").value="1300";
    $("kill-reward").value="1000";
    $("room-form-status").textContent="Sala publicada. Las inscripciones están abiertas.";
    showToast("Sala publicada correctamente.");
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    $("room-form-status").textContent=error.message||"No se pudo publicar la sala.";
  }finally{
    button.disabled=false;
    button.innerHTML='PUBLICAR SALA <span>→</span>';
  }
}
async function adminAction(button,work,successMessage){
  if(button.disabled)return;
  button.disabled=true;
  const original=button.textContent;
  button.textContent="GUARDANDO...";
  try{
    await work();
    showToast(successMessage);
    await refreshAdmin();
    await refreshRooms();
  }catch(error){
    console.error(error);
    showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);
  }finally{
    button.disabled=false;
    button.textContent=original;
  }
}
function bindAdminRoomEvents(){
  const root=$("admin-rooms");
  root.addEventListener("submit",async event=>{
    const addForm=event.target.closest("[data-add-player]");
    if(addForm){
      event.preventDefault();
      const data=new FormData(addForm);
      const button=addForm.querySelector('button[type="submit"]');
      const roomId=addForm.dataset.roomId;
      const player={
        nickname:String(data.get("nickname")||"").trim(),
        freeFireId:String(data.get("freeFireId")||"").trim(),
        whatsapp:digits(data.get("whatsapp")),
        mpAlias:String(data.get("mpAlias")||"").trim()
      };
      await adminAction(button,()=>repository.addPlayer(roomId,player),"Jugador agregado. Lugar asignado correctamente.");
      return;
    }
    const killsForm=event.target.closest("[data-update-kills]");
    if(killsForm){
      event.preventDefault();
      const button=killsForm.querySelector('button[type="submit"]');
      const kills=Number(killsForm.querySelector("[data-kills-input]").value);
      const roomId=killsForm.dataset.roomId,entryId=killsForm.dataset.entryId;
      await adminAction(button,()=>repository.updateKills(roomId,entryId,kills),"Kills y premio actualizados.");
      return;
    }
    const editForm=event.target.closest("[data-edit-room]");
    if(editForm){
      event.preventDefault();
      const data=new FormData(editForm);
      const start=new Date(String(data.get("startAt")||""));
      if(!Number.isFinite(start.getTime())||start.getTime()<=Date.now()){
        showToast("La fecha y hora deben ser futuras.");return;
      }
      const button=editForm.querySelector('button[type="submit"]');
      await adminAction(button,()=>repository.updateRoom(editForm.dataset.roomId,{
        name:String(data.get("name")||"").trim(),
        startAt:start.toISOString(),
        youtubeUrl:String(data.get("youtubeUrl")||"").trim()
      }),"Datos de la sala actualizados.");
    }
  });
  root.addEventListener("click",event=>{
    const button=event.target.closest("[data-room-phase]");
    if(!button)return;
    const roomId=button.dataset.roomId,phase=button.dataset.roomPhase;
    if(phase==="finished"&&!window.confirm("¿Finalizar esta sala? Sus jugadores, kills y premios quedarán guardados en el historial."))return;
    adminAction(button,()=>repository.setRoomPhase(roomId,phase),
      phase==="processing_payments"?"Sala en procesamiento de pagos. Ya podés cargar las kills.":
      phase==="finished"?"Sala finalizada y guardada en el historial.":"Estado actualizado.");
  });
}
function startPeriodicSync(){
  if(syncTimer)clearInterval(syncTimer);
  syncTimer=setInterval(()=>{
    if(document.visibilityState!=="visible"||!navigator.onLine)return;
    if($("view-home").classList.contains("active"))refreshRooms();
    if($("view-admin").classList.contains("active"))refreshAdmin();
  },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
  document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{
    event.preventDefault();setView("home");refreshRooms();
  }));
  document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{
    const target=node.dataset.view;
    if(target==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");
    else setView(target);
  }));
  $("open-profile").addEventListener("click",showProfile);
  $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
  $("local-profile-form").addEventListener("submit",saveProfile);
  $("clear-profile").addEventListener("click",()=>{
    try{localStorage.removeItem(PROFILE_KEY);}catch{}
    $("local-profile-form").reset();
    $("profile-status").textContent="Se borraron los datos guardados en este dispositivo.";
    showToast("Datos locales borrados.");
  });
  $("room-form").addEventListener("submit",createRoom);
  $("login-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('button[type="submit"]');
    button.disabled=true;
    $("login-error").textContent="";
    try{
      await repository.loginAdmin($("admin-pin").value);
      $("admin-pin").value="";
      $("admin-logout").hidden=false;
      setView("admin");
      showToast("Acceso de administración correcto.");
    }catch(error){
      $("login-error").textContent=error.message||"No se pudo iniciar sesión.";
    }finally{button.disabled=false;}
  });
  $("admin-logout").addEventListener("click",()=>{
    repository.logoutAdmin();
    $("admin-logout").hidden=true;
    setView("home");
    showToast("Sesión de administración cerrada.");
  });
  $("refresh-admin").addEventListener("click",refreshAdmin);
  $("public-rooms").addEventListener("click",event=>{
    if(event.target.closest("#retry-rooms"))refreshRooms();
  });
  bindAdminRoomEvents();
}
async function boot(){
  bindUi();
  $("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
  greeting();
  await refreshRooms();
  updateTimers();
  setInterval(updateTimers,1000);
  startPeriodicSync();
}
boot().catch(error=>{
  console.error("Error al iniciar Salas Argentina:",error);
  showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);
});
