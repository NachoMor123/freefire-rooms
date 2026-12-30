import {APP_CONFIG} from "./config.js?v=sa-ux-instagram-scroll-brand-20261230-v1";
import {repository} from "./repository.js?v=sa-ux-instagram-scroll-brand-20261230-v1";

const $=id=>document.getElementById(id);
const PROFILE_KEY="sa.local.profile.v1";
const LIVE_SYNC_INTERVAL_MS=18000;
const TIME_ZONE="America/Argentina/Mendoza";
let rooms=[];
let adminRooms=[];
let registrationWhatsapp=APP_CONFIG.whatsappNumber||"";
let toastTimer=null;
let syncTimer=null;
let adminBusy=false;
let adminRoomsSnapshot="";
let adminSettingsDirty=false;
let pendingAdminRender=false;
const expandedAdminPlayerLists=new Set();
const playerSearchResults=new Map();

function esc(value){
 return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function digits(value){return String(value??"").replace(/\D/g,"");}
function normalizeInstagramUsername(value){return String(value??"").trim().replace(/^@+/,"");}
function validInstagramUsername(value){return /^[A-Za-z0-9._]{1,30}$/.test(normalizeInstagramUsername(value));}
function instagramProfileUrl(value){const username=normalizeInstagramUsername(value);return validInstagramUsername(username)?"https://www.instagram.com/"+username+"/":"";}
function money(value){return Number(value||0).toLocaleString("es-AR");}
function readLocalProfile(){
 try{
  const value=JSON.parse(localStorage.getItem(PROFILE_KEY)||"null");
  if(!value||typeof value!=="object")return null;
  return {nickname:String(value.nickname||"").trim(),freeFireId:String(value.freeFireId||"").trim(),whatsapp:digits(value.whatsapp),instagramUsername:normalizeInstagramUsername(value.instagramUsername||value.instagram||""),mpAlias:String(value.mpAlias||"").trim()};
 }catch{return null;}
}
function profileComplete(p){return !!p&&p.nickname.length>0&&/^\d{1,32}$/.test(p.freeFireId)&&/^\d{10}$/.test(p.whatsapp)&&p.mpAlias.length>0;}
function showToast(message,duration=3200){
 const node=$("toast");if(!node)return;
 node.textContent=message;node.classList.add("show");clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>node.classList.remove("show"),duration);
}
function setView(name){
 document.querySelectorAll(".view").forEach(node=>node.classList.remove("active"));
 $("view-"+name)?.classList.add("active");
 window.scrollTo({top:0,behavior:"smooth"});
 if(name==="admin")refreshAdmin();
}
function localDate(value){
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return "FECHA A CONFIRMAR";
 return new Intl.DateTimeFormat("es-AR",{timeZone:TIME_ZONE,weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(date).toLocaleUpperCase("es-AR")+" · ARG";
}
function dateTimeInput(value){
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return "";
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d);
 const part=k=>parts.find(x=>x.type===k)?.value||"00";
 return part("year")+"-"+part("month")+"-"+part("day")+"T"+part("hour")+":"+part("minute");
}
function greeting(){
 const now=new Date();
 const hour=Number(new Intl.DateTimeFormat("en-US",{timeZone:TIME_ZONE,hour:"2-digit",hourCycle:"h23"}).format(now));
 $("welcome-title").textContent=hour>=6&&hour<12?"BUENOS DÍAS":hour>=12&&hour<20?"BUENAS TARDES":"BUENAS NOCHES";
 $("today-date").textContent="HOY · "+new Intl.DateTimeFormat("es-AR",{timeZone:TIME_ZONE,day:"2-digit",month:"short"}).format(now).toLocaleUpperCase("es-AR");
 const timeNode=$("today-time");
 if(timeNode)timeNode.textContent="ARGENTINA · UTC−3 · "+new Intl.DateTimeFormat("es-AR",{timeZone:TIME_ZONE,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
 const profile=readLocalProfile(),nameNode=$("welcome-player-name"),nameWrap=$("welcome-player-marquee");
 if(nameNode){
  const nickname=profile?.nickname||"";
  nameNode.textContent=nickname?"JUGADOR · "+nickname.toLocaleUpperCase("es-AR"):"";
  if(nameWrap)nameWrap.hidden=!nickname;
 }
}

function roomStatus(room){
 if(room.phase==="playing")return "EN JUEGO";
 if(room.phase==="processing_payments")return "RESULTADOS";
 if(room.phase==="finished")return "SALA FINALIZADA";
 if(room.phase==="cancelled")return "DADA DE BAJA";
 return room.registrationOpen?"PROGRAMADA · INSCRIPCIONES ABIERTAS":"PROGRAMADA · INSCRIPCIONES CERRADAS";
}
function countdown(room){
 const start=new Date(room.startAt).getTime();
 if(!Number.isFinite(start))return "HORARIO A CONFIRMAR";
 if(room.phase==="finished")return "PARTIDA FINALIZADA";
 if(room.phase==="cancelled")return "SALA DADA DE BAJA";
 if(start<=Date.now())return "HORARIO PREVISTO · ESTADO MANUAL";
 const seconds=Math.floor((start-Date.now())/1000);
 const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),secs=seconds%60;
 const hh=String(hours).padStart(2,"0")+":"+String(minutes).padStart(2,"0")+":"+String(secs).padStart(2,"0");
 return days>0?"INICIA EN "+days+" D · "+hh:"INICIA EN "+hh;
}
function waUrl(room){
 const number=digits(registrationWhatsapp);
 if(!/^549\d{10}$/.test(number))return "";
 const profile=readLocalProfile();
 const personal=profileComplete(profile)?"\n\nMis datos:\nNickname: "+profile.nickname+"\nID Free Fire: "+profile.freeFireId+"\nWhatsApp: "+profile.whatsapp+(profile.instagramUsername?"\nInstagram: @"+profile.instagramUsername:"")+"\nAlias Mercado Pago: "+profile.mpAlias:"";
 const message="Hola, quiero inscribirme en esta sala de Salas Argentina.\nSala: "+room.name+"\nFecha: "+localDate(room.startAt)+"\nCódigo: "+String(room.id||"").slice(0,8).toUpperCase()+personal;
 return "https://wa.me/"+number+"?text="+encodeURIComponent(message);
}
function youtubeUrl(videoId){
 return /^[A-Za-z0-9_-]{11}$/.test(videoId||"")?"https://www.youtube.com/watch?v="+videoId:"";
}
function embedUrl(videoId){
 return /^[A-Za-z0-9_-]{11}$/.test(videoId||"")?"https://www.youtube-nocookie.com/embed/"+videoId+"?rel=0&modestbranding=1":"";
}
function rosterHtml(players){
 if(!players?.length)return '<p class="empty public-roster-empty">El ranking está esperando a sus primeros jugadores.</p>';
 const sorted=[...players].sort((a,b)=>Number(b.amountArs||0)-Number(a.amountArs||0)||Number(b.kills||0)-Number(a.kills||0)||String(a.nickname||"").localeCompare(String(b.nickname||""),"es"));
 const renderPlayer=(p,i)=>{
  const href=typeof p.whatsappUrl==="string"&&/^https:\/\/wa\.me\/549\d{10}$/.test(p.whatsappUrl)?p.whatsappUrl:"";
  const instagram=typeof p.instagramUrl==="string"&&/^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]{1,30}\/$/.test(p.instagramUrl)?p.instagramUrl:"";
  const medal=i===0?"rank-gold":i===1?"rank-silver":i===2?"rank-bronze":"";
  const whatsapp=href?'<a class="player-whatsapp-link" href="'+esc(href)+'" target="_blank" rel="noopener noreferrer" aria-label="Abrir WhatsApp de '+esc(p.nickname)+'"><span class="wa-icon">◉</span> WHATSAPP ↗</a>':'';
  const insta=instagram?'<a class="player-instagram-link" href="'+esc(instagram)+'" target="_blank" rel="noopener noreferrer" aria-label="Abrir Instagram de '+esc(p.nickname)+'"><span class="ig-icon">◎</span> INSTAGRAM ↗</a>':'';
  const contacts=whatsapp||insta?'<div class="player-contact-actions">'+whatsapp+insta+'</div>':'';
  return '<article class="public-player '+medal+'"><div class="public-rank"><small>TOP</small><strong>'+String(i+1).padStart(2,"0")+'</strong></div><div class="public-player-main"><strong class="public-player-name">'+esc(p.nickname)+'</strong><div class="public-player-stats"><span>'+Number(p.kills||0)+' KILLS</span><b>(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
  root.append(card);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-instagram").value=p.instagramUsername||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),instagramUsername:normalizeInstagramUsername($("local-instagram").value),mpAlias:$("local-mp-alias").value.trim()};
 if(profile.instagramUsername&&!validInstagramUsername(profile.instagramUsername)){$("profile-status").textContent="El Instagram debe ser un usuario válido, sin espacios ni enlaces (máximo 30 caracteres).";$("local-instagram").setAttribute("aria-invalid","true");$("local-instagram").focus();return;}
 $("local-instagram").removeAttribute("aria-invalid");
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a class="player-whatsapp-link" href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 const instagram=instagramProfileUrl(entry.instagramUsername);
 const instagramLink=instagram?'<a class="player-instagram-link" href="'+esc(instagram)+'" target="_blank" rel="noopener noreferrer">INSTAGRAM ↗</a>':'';
 const contacts='<div class="player-contact-actions admin-entry-contact">'+phoneLink+instagramLink+'</div>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+contacts+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · (roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+(p.instagramUsername?" · INSTAGRAM CARGADO":"")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player" data-admin-detail="add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>INSTAGRAM (OPCIONAL)<input name="instagramUsername" maxlength="31" placeholder="@usuario"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 const expanded=expandedAdminPlayerLists.has(room.id);
 return '<article class="admin-room-card" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>{
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  const settingsInput=$("admin-whatsapp-destination");
  if(settingsInput&&document.activeElement!==settingsInput&&!adminSettingsDirty)settingsInput.value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin(false);await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await Promise.all([refreshAdmin(false),refreshRooms()]);}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("instagramUsername").value=player.instagramUsername||"";
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),instagramUsername:normalizeInstagramUsername(d.get("instagramUsername")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   if(player.instagramUsername&&!validInstagramUsername(player.instagramUsername)){showToast("El Instagram debe ser un usuario válido, sin espacios ni enlaces.",5000);add.elements.namedItem("instagramUsername").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const togglePlayers=event.target.closest("[data-toggle-admin-players]");
  if(togglePlayers){
   const roomId=togglePlayers.dataset.roomId,list=root.querySelector('[data-admin-player-list="'+roomId+'"]');
   if(expandedAdminPlayerLists.has(roomId))expandedAdminPlayerLists.delete(roomId);else expandedAdminPlayerLists.add(roomId);
   const expanded=expandedAdminPlayerLists.has(roomId);
   if(list)list.classList.toggle("is-expanded",expanded);
   togglePlayers.setAttribute("aria-expanded",String(expanded));togglePlayers.setAttribute("aria-label",expanded?"Contraer jugadores":"Desplegar jugadores");togglePlayers.textContent=expanded?"⌃":"⌄";
   return;
  }
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  adminSettingsDirty=false;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("admin-whatsapp-destination").addEventListener("input",()=>{adminSettingsDirty=true;});
 $("admin-rooms").addEventListener("focusout",()=>{queueMicrotask(()=>{const active=document.activeElement;if(pendingAdminRender&&!(active&&["INPUT","TEXTAREA","SELECT"].includes(active.tagName)))renderAdmin();});});
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
function hideSplash(){const splash=$("app-splash");if(splash){splash.classList.add("is-hidden");setTimeout(()=>splash.remove(),500);}}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 const splashFallback=setTimeout(hideSplash,5000);
 greeting();await refreshRooms();clearTimeout(splashFallback);hideSplash();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);hideSplash();showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 const snapshot=JSON.stringify(adminRooms);
 if(snapshot===adminRoomsSnapshot){pendingAdminRender=false;return;}
 if(!adminRooms.length){
  root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';
  adminRoomsSnapshot=snapshot;pendingAdminRender=false;return;
 }
 const active=document.activeElement;
 if(root.contains(active)&&["INPUT","TEXTAREA","SELECT"].includes(active.tagName)){pendingAdminRender=true;return;}
 const previousScroll=window.scrollY;
 const detailState=new Map(),listScrollState=new Map();
 root.querySelectorAll("[data-admin-room]").forEach(card=>{
  const id=card.dataset.adminRoom;
  card.querySelectorAll("details[data-admin-detail]").forEach(node=>detailState.set(id+":"+node.dataset.adminDetail,node.open));
  const list=card.querySelector("[data-admin-player-list]");if(list)listScrollState.set(id,list.scrollTop);
 });
 const focusState=active&&root.contains(active)?{
  roomId:active.closest("[data-admin-room]")?.dataset.adminRoom||"",
  id:active.id||"",
  name:active.getAttribute("name")||"",
  toggle:active.hasAttribute("data-toggle-admin-players"),
  deleteRoom:active.hasAttribute("data-delete-room")
 }:null;
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
 root.querySelectorAll("[data-admin-room]").forEach(card=>{
  const id=card.dataset.adminRoom;
  card.querySelectorAll("details[data-admin-detail]").forEach(node=>{
   const key=id+":"+node.dataset.adminDetail;
   if(detailState.has(key))node.open=detailState.get(key);
  });
  const list=card.querySelector("[data-admin-player-list]");
  if(list&&listScrollState.has(id))list.scrollTop=listScrollState.get(id);
 });
 if(focusState){
  const card=[...root.querySelectorAll("[data-admin-room]")].find(node=>node.dataset.adminRoom===focusState.roomId);
  let target=null;
  if(focusState.id)target=$(focusState.id);
  if(!target&&card&&focusState.name)target=[...card.querySelectorAll("[name]")].find(node=>node.getAttribute("name")===focusState.name);
  if(!target&&card&&focusState.toggle)target=card.querySelector("[data-toggle-admin-players]");
  if(!target&&card&&focusState.deleteRoom)target=card.querySelector("[data-delete-room]");
  target?.focus({preventScroll:true});
 }
 adminRoomsSnapshot=JSON.stringify(adminRooms);pendingAdminRender=false;
 requestAnimationFrame(()=>window.scrollTo({top:previousScroll,behavior:"auto"}));
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>{
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("instagramUsername").value=player.instagramUsername||"";
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>{
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("instagramUsername").value=player.instagramUsername||"";
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room" data-admin-detail="edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span><button type="button" class="player-list-toggle" data-toggle-admin-players data-room-id="'+esc(room.id)+'" aria-expanded="'+String(expanded)+'" aria-label="'+(expanded?"Contraer":"Desplegar")+' jugadores">'+(expanded?"⌃":"⌄")+'</button></div>'+search+'<div class="admin-player-list '+(expanded?"is-expanded":"")+'" data-admin-player-list="'+esc(room.id)+'">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("instagramUsername").value=player.instagramUsername||"";
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
+money(p.amountArs)+' ARS</b></div></div>'+contacts+'</article>';
 };
 const podium=sorted.slice(0,3).map(renderPlayer).join("");
 const remaining=sorted.slice(3);
 const rest=remaining.length?'<div class="public-player-scroll" aria-label="Más jugadores del ranking">'+remaining.map((p,i)=>renderPlayer(p,i+3)).join("")+'</div>':'';
 return '<div class="public-player-podium">'+podium+'</div>'+rest;
}
function roomCard(room,index){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId);
 const live=video?'<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a class="youtube-open room-live-button" href="'+esc(youtube)+'" target="_blank" rel="noopener noreferrer">MIRAR EN YOUTUBE <span>↗</span></a>':'<div class="room-live-placeholder">EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE</div>';
 const progress=Math.min(100,Math.max(0,count/48*100));
 return '<article class="room-card '+(index===0?"room-card-primary":"")+'" data-room-id="'+esc(room.id)+'">'+
  '<div class="room-card-top"><span class="room-phase room-phase-'+esc(room.phase)+'" data-room-status>'+esc(roomStatus(room))+'</span><span class="room-card-code">SA · '+esc(String(room.id).slice(0,8).toUpperCase())+'</span></div>'+
  '<div class="room-card-main"><div class="room-card-map"><img src="https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" alt="Mapa Bermuda" loading="lazy" decoding="async"><span>FREE FIRE · BERMUDA</span></div>'+
  '<div class="room-card-info"><p class="eyebrow">MODO SOLO · 48 JUGADORES</p><h3 data-room-name>'+esc(room.name)+'</h3><p class="room-date-label" data-room-date>'+esc(localDate(room.startAt))+'</p>'+
  '<div class="room-countdown" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</div>'+
  '<div class="room-stats"><span><strong data-room-count>'+count+'</strong> / 48 INSCRIPTOS</span><span>ENTRADA <strong data-room-entry-fee>$'+money(room.entryFeeArs)+'</strong></span><span>POR KILL <strong data-room-reward>$'+money(room.rewardPerKillArs)+'</strong></span></div>'+
  '<div class="room-player-progress"><span data-room-progress style="width:'+progress+'%"></span></div><div class="room-card-actions" data-room-cta>'+cta+'</div></div></div>'+
  '<section class="public-roster"><div class="public-roster-title"><h4>RANKING EN VIVO</h4><span>ORDENADO POR PREMIOS</span></div><div class="public-player-list" data-room-roster>'+rosterHtml(room.players||[])+'</div></section>'+
  '<section class="room-stream-section" data-room-stream><div class="public-roster-title"><h4>TRANSMISIÓN EN VIVO</h4><span>EN ESTA SALA</span></div>'+live+'</section></article>';
}
function syncPublicRoomCard(card,room){
 const count=Number(room.registeredCount||0),full=count>=48,phaseLocked=["finished","cancelled"].includes(room.phase);
 const status=card.querySelector("[data-room-status]");
 if(status){status.className="room-phase room-phase-"+room.phase;status.textContent=roomStatus(room);}
 const name=card.querySelector("[data-room-name]");if(name)name.textContent=room.name;
 const date=card.querySelector("[data-room-date]");if(date)date.textContent=localDate(room.startAt);
 const timer=card.querySelector("[data-room-timer]");if(timer)timer.textContent=countdown(room);
 const registered=card.querySelector("[data-room-count]");if(registered)registered.textContent=String(count);
 const fee=card.querySelector("[data-room-entry-fee]");if(fee)fee.textContent="$"+money(room.entryFeeArs);
 const reward=card.querySelector("[data-room-reward]");if(reward)reward.textContent="$"+money(room.rewardPerKillArs);
 const progress=card.querySelector("[data-room-progress]");if(progress)progress.style.width=Math.min(100,Math.max(0,count/48*100))+"%";
 const contact=room.registrationOpen&&!full&&!phaseLocked?waUrl(room):"";
 const cta=contact?'<a class="primary-button room-whatsapp-button" href="'+esc(contact)+'" target="_blank" rel="noopener noreferrer">QUIERO INSCRIBIRME <span>↗</span></a>':'<button class="primary-button room-whatsapp-button" type="button" disabled>'+(full?"SALA COMPLETA":phaseLocked?"SALA FINALIZADA":"INSCRIPCIONES CERRADAS")+'</button>';
 const ctaNode=card.querySelector("[data-room-cta]");if(ctaNode&&ctaNode.innerHTML!==cta)ctaNode.innerHTML=cta;
 const roster=rosterHtml(room.players||[]),rosterNode=card.querySelector("[data-room-roster]");
 if(rosterNode&&rosterNode.innerHTML!==roster)rosterNode.innerHTML=roster;
 const stream=card.querySelector("[data-room-stream]");
 if(stream){
  const video=embedUrl(room.youtubeVideoId),youtube=youtubeUrl(room.youtubeVideoId),frame=stream.querySelector("iframe");
  if(video){
   if(!frame||frame.getAttribute("src")!==video){
    stream.querySelector(".room-live-frame")?.remove();
    stream.querySelector(".room-live-placeholder")?.remove();
    const holder=document.createElement("div");holder.innerHTML='<div class="room-live-frame"><iframe src="'+esc(video)+'" title="Directo de '+esc(room.name)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>';
    const link=stream.querySelector(".room-live-button");if(link)link.remove();
    stream.append(holder.firstElementChild);
    const anchor=document.createElement("a");anchor.className="youtube-open room-live-button";anchor.href=youtube;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.innerHTML='MIRAR EN YOUTUBE <span>↗</span>';stream.append(anchor);
   }else{
    frame.title="Directo de "+room.name;
    const link=stream.querySelector(".room-live-button");if(link&&link.href!==youtube)link.href=youtube;
   }
  }else if(!stream.querySelector(".room-live-placeholder")){
   stream.querySelector(".room-live-frame")?.remove();
   stream.querySelector(".room-live-button")?.remove();
   const placeholder=document.createElement("div");placeholder.className="room-live-placeholder";placeholder.textContent="EL DIRECTO TODAVÍA NO ESTÁ DISPONIBLE";stream.append(placeholder);
  }
 }
}
function renderHome(){
 greeting();
 const active=rooms.filter(r=>!["cancelled","finished"].includes(r.phase));
 const countNode=$("public-rooms-count");
 if(countNode)countNode.textContent=active.length+" SALA"+(active.length===1?"":"S")+" DISPONIBLE"+(active.length===1?"":"S");
 const root=$("public-rooms");
 const existing=new Map([...root.querySelectorAll(".room-card[data-room-id]")].map(card=>[card.dataset.roomId,card]));
 const wanted=new Set(active.map(room=>room.id));
 for(const [id,card] of existing){if(!wanted.has(id))card.remove();}
 if(!active.length){
  if(!root.querySelector("[data-room-empty]"))root.innerHTML='<article class="surface room-empty-state" data-room-empty><span class="empty-state-mark">✦</span><h2>PRÓXIMA SALA</h2><p>Estamos preparando nuevas partidas.</p></article>';
  $("public-error").textContent="";
  return;
 }
 root.querySelector(".room-empty-state")?.remove();
 for(const room of active){
  let card=existing.get(room.id);
  if(!card){
   const holder=document.createElement("div");holder.innerHTML=roomCard(room,0);
   card=holder.firstElementChild;root.append(card);
  }
  syncPublicRoomCard(card,room);
 }
 [...root.querySelectorAll(".room-card[data-room-id]")].forEach((card,index)=>card.classList.toggle("room-card-primary",index===0));
 $("public-error").textContent="";
}

async function refreshRooms(){
 try{
  const result=await repository.getRooms();
  rooms=Array.isArray(result?.rooms)?result.rooms:[];
  if(typeof result?.registrationWhatsapp==="string")registrationWhatsapp=result.registrationWhatsapp;
  renderHome();
 }catch(error){
  console.error("No se pudieron actualizar las salas:",error);
  $("public-error").textContent=rooms.length?"No se pudo actualizar ahora. Mostramos la última información cargada.":"No pudimos cargar las salas. Revisá tu conexión e intentá de nuevo.";
  if(!rooms.length)$("public-rooms").innerHTML='<article class="surface room-empty-state"><span class="empty-state-mark">!</span><h2>NO SE PUDIERON CARGAR LAS SALAS</h2><p>Revisá tu conexión y volvé a intentar.</p><button class="load-more" type="button" id="retry-rooms">REINTENTAR ↻</button></article>';
 }
}
function updateTimers(){
 greeting();
 const all=[...rooms,...adminRooms];
 document.querySelectorAll("[data-room-timer]").forEach(node=>{
  const room=all.find(x=>x.id===node.dataset.roomTimer);
  if(room)node.textContent=countdown(room);
 });
}
function showProfile(){
 const panel=$("profile-panel");panel.hidden=!panel.hidden;
 if(!panel.hidden){
  const p=readLocalProfile()||{};
  $("local-nickname").value=p.nickname||"";
  $("local-player-id").value=p.freeFireId||"";
  $("local-whatsapp").value=p.whatsapp||"";
  $("local-mp-alias").value=p.mpAlias||"";
  $("profile-status").textContent="";
  panel.scrollIntoView({behavior:"smooth",block:"center"});
 }
}
async function saveProfile(event){
 event.preventDefault();
 const profile={nickname:$("local-nickname").value.trim(),freeFireId:$("local-player-id").value.trim(),whatsapp:digits($("local-whatsapp").value),mpAlias:$("local-mp-alias").value.trim()};
 if(!profileComplete(profile)){
  $("profile-status").textContent="Revisá tus datos. El WhatsApp tiene que tener exactamente 10 dígitos, por ejemplo 2617177417.";
  $("local-whatsapp").setAttribute("aria-invalid",String(!/^\d{10}$/.test(profile.whatsapp)));
  return;
 }
 $("local-whatsapp").removeAttribute("aria-invalid");
 const button=$("save-profile");
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  await repository.savePublicProfile(profile);
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  $("profile-status").textContent="DATOS GUARDADOS. YA PODÉS APARECER EN LA BÚSQUEDA DE ADMINISTRACIÓN.";
  showToast("Perfil guardado correctamente.");
  greeting();
 }catch(error){
  console.error(error);
  $("profile-status").textContent=error.message||"No pudimos guardar el perfil. Revisá los datos e intentá otra vez.";
 }finally{button.disabled=false;button.innerHTML='GUARDAR DATOS <span>✓</span>';}
}
function renderAdminEntry(entry,room){
 const phone=digits(entry.whatsapp),phoneLink=/^\d{10}$/.test(phone)?'<a href="https://wa.me/549'+esc(phone)+'" target="_blank" rel="noopener noreferrer">WHATSAPP ↗</a>':'<span class="admin-entry-invalid">WHATSAPP NO VÁLIDO</span>';
 return '<article class="admin-manual-entry" data-entry-id="'+esc(entry.entryId)+'"><div class="admin-entry-heading"><div><strong>'+esc(entry.nickname)+'</strong><small>ID FREE FIRE · '+esc(entry.freeFireId)+'</small></div><button class="danger-icon-button" type="button" data-delete-player data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'" title="Quitar jugador de esta sala" aria-label="Quitar a '+esc(entry.nickname)+'">×</button></div>'+
  '<div class="admin-entry-details"><span>'+phoneLink+'</span><span>ALIAS MP · <b>'+esc(entry.mpAlias||"SIN ALIAS")+'</b></span><span>INSCRIPCIÓN · $'+money(entry.entryFeeArs)+'</span></div>'+
  '<form class="admin-kills-form" data-update-kills data-room-id="'+esc(room.id)+'" data-entry-id="'+esc(entry.entryId)+'"><label>KILLS<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="'+Number(entry.kills||0)+'" data-kills-input required></label><div class="admin-prize-preview"><small>PREMIO ACTUAL</small><strong>$'+money(entry.amountArs)+' ARS</strong></div><button class="load-more" type="submit">ACTUALIZAR</button></form></article>';
}
function searchResultsHtml(roomId,players){
 if(!players?.length)return '<p class="form-status">NO HAY COINCIDENCIAS. PODÉS CARGAR LOS DATOS MANUALMENTE.</p>';
 return players.map(p=>'<button class="player-search-result" type="button" data-use-profile data-room-id="'+esc(roomId)+'" data-player-id="'+esc(p.freeFireId)+'"><span><strong>'+esc(p.nickname||"SIN NICKNAME")+'</strong><small>ID '+esc(p.freeFireId)+' · '+(p.whatsapp?"WHATSAPP CARGADO":"SIN WHATSAPP")+'</small></span><b>USAR PERFIL ↗</b></button>').join("");
}
function renderAdminRoom(room){
 const players=(Array.isArray(room.players)?room.players:[]).map(entry=>renderAdminEntry(entry,room)).join("")||'<p class="empty">TODAVÍA NO HAY JUGADORES CARGADOS.</p>';
 const searchResults=playerSearchResults.get(room.id)||[];
 const phaseOptions=[["published","PROGRAMADA"],["playing","EN JUEGO"],["processing_payments","RESULTADOS"],["finished","FINALIZADA"],["cancelled","DADA DE BAJA"]];
 const options=phaseOptions.map(x=>'<option value="'+x[0]+'" '+(room.phase===x[0]?"selected":"")+'>'+x[1]+'</option>').join("");
 const youtube=room.youtubeVideoId?"https://www.youtube.com/watch?v="+room.youtubeVideoId:"";
 const canAdd=!["finished","cancelled"].includes(room.phase)&&Number(room.registeredCount)<48;
 const search=canAdd?
  '<form class="player-search-form" data-search-player data-room-id="'+esc(room.id)+'"><label>BUSCAR JUGADOR · ID O WHATSAPP<input name="q" inputmode="numeric" autocomplete="off" minlength="3" placeholder="Escribí la ID o WhatsApp" required></label><button class="load-more" type="submit">BUSCAR ↗</button></form><div class="player-search-results">'+searchResultsHtml(room.id,searchResults)+'</div>'+
  '<details class="admin-add-player"><summary>CARGAR JUGADOR NUEVO</summary><form class="manual-entry-form" data-add-player data-room-id="'+esc(room.id)+'"><div class="manual-entry-fields"><label>NICKNAME<input name="nickname" maxlength="80" required placeholder="Nickname"></label><label>ID FREE FIRE<input name="freeFireId" inputmode="numeric" maxlength="32" required placeholder="ID numérica"></label><label>WHATSAPP<input name="whatsapp" inputmode="numeric" maxlength="10" required placeholder="10 dígitos"></label><label>ALIAS MERCADO PAGO<input name="mpAlias" maxlength="80" required placeholder="alias.mp"></label></div><button class="primary-button wide" type="submit">AGREGAR JUGADOR <span>+</span></button></form></details>'
  :'<p class="admin-room-help">ESTA SALA YA NO ADMITE NUEVOS JUGADORES.</p>';
 return '<article class="admin-room-card '+(room.phase==="finished"?"admin-room-history":"")+'" data-admin-room="'+esc(room.id)+'">'+
  '<div class="admin-room-top"><div><span class="room-phase room-phase-'+esc(room.phase)+'">'+esc(roomStatus(room))+'</span><h3>'+esc(room.name)+'</h3><p>'+esc(localDate(room.startAt))+' · '+Number(room.registeredCount||0)+'/48 INSCRIPTOS</p><p class="admin-room-help" data-room-timer="'+esc(room.id)+'">'+esc(countdown(room))+'</p></div><button class="danger-icon-button room-delete-button" type="button" data-delete-room data-room-id="'+esc(room.id)+'" title="Dar de baja y ocultar sala" aria-label="Dar de baja la sala">🗑</button></div>'+
  '<div class="admin-room-totals"><span>INSCRIPCIÓN <b>$'+money(room.entryFeeArs)+'</b></span><span>POR KILL <b>$'+money(room.rewardPerKillArs)+'</b></span><span>KILLS <b>'+Number(room.totalKills||0)+'</b></span><span>A PAGAR <b>$'+money(room.totalPayoutArs)+' ARS</b></span></div>'+
  '<section class="admin-room-controls"><label>ESTADO DE LA SALA<select data-change-phase data-room-id="'+esc(room.id)+'">'+options+'</select></label><label class="registration-toggle"><input type="checkbox" data-registration-toggle data-room-id="'+esc(room.id)+'" '+(room.registrationOpen?"checked":"")+'> INSCRIPCIONES ABIERTAS</label></section>'+
  '<details class="admin-edit-room"><summary>CONFIGURACIÓN DE SALA · PRECIOS · HORARIO · DIRECTO</summary><form data-edit-room data-room-id="'+esc(room.id)+'"><label>NOMBRE<input name="name" maxlength="80" value="'+esc(room.name)+'" required></label><label>FECHA Y HORA<input name="startAt" type="datetime-local" value="'+esc(dateTimeInput(room.startAt))+'" required></label><div class="manual-entry-fields"><label>INSCRIPCIÓN ARS<input name="entryFeeArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.entryFeeArs||0)+'" required></label><label>VALOR DE CADA KILL ARS<input name="rewardPerKillArs" type="number" min="0" max="100000000" step="1" value="'+Number(room.rewardPerKillArs||0)+'" required></label></div><label>ENLACE DE YOUTUBE<input name="youtubeUrl" type="url" maxlength="300" value="'+esc(youtube)+'" placeholder="https://youtube.com/live/..."></label><button class="load-more" type="submit">GUARDAR CONFIGURACIÓN</button></form></details>'+
  '<section class="admin-entries"><div class="public-roster-title"><h4>JUGADORES · KILLS · PREMIOS</h4><span>'+Number(room.registeredCount||0)+'/48</span></div>'+search+'<div class="admin-player-list">'+players+'</div></section></article>';
}
function renderAdmin(){
 const root=$("admin-rooms");
 if(!adminRooms.length){root.innerHTML='<p class="empty">TODAVÍA NO HAY SALAS ACTIVAS. PUBLICÁ UNA NUEVA.</p>';return;}
 root.innerHTML=adminRooms.map(renderAdminRoom).join("");
}
async function refreshAdmin(resetSearch=true){
 if(adminBusy||!sessionStorage.getItem("sa.admin.token.v2"))return;
 adminBusy=true;
 if(resetSearch)playerSearchResults.clear();
 try{
  const results=await Promise.all([repository.getAdminRooms(),repository.getAdminSettings()]);
  const data=results[0],settings=results[1];
  adminRooms=(Array.isArray(data?.rooms)?data.rooms:[]).filter(room=>!["finished","cancelled"].includes(room.phase));
  if($("admin-whatsapp-destination"))$("admin-whatsapp-destination").value=settings?.registrationWhatsapp||registrationWhatsapp;
  renderAdmin();$("admin-status").textContent="";
 }catch(error){
  console.error("No se pudieron cargar los datos de administración:",error);
  $("admin-status").textContent=error.message||"No se pudieron cargar las salas.";
  if(error?.status===401){repository.logoutAdmin();setView("login");}
 }finally{adminBusy=false;}
}

async function refreshAll(){await refreshAdmin();await refreshRooms();}
async function createRoom(event){
 event.preventDefault();
 const button=$("save-room");if(button.disabled)return;
 const date=new Date($("start-at").value);
 if(!Number.isFinite(date.getTime())){$("room-form-status").textContent="Elegí una fecha y hora válida.";return;}
 const data={name:$("room-name").value.trim(),startAt:date.toISOString(),youtubeUrl:$("youtube-live-url").value.trim(),entryFeeArs:Number($("entry-fee").value),rewardPerKillArs:Number($("kill-reward").value)};
 if(!data.name){$("room-form-status").textContent="Poné un nombre para identificar esta sala.";return;}
 button.disabled=true;button.textContent="PUBLICANDO...";
 try{
  await repository.createRoom(data);$("room-form").reset();$("entry-fee").value="1300";$("kill-reward").value="1000";
  $("room-form-status").textContent="SALA PUBLICADA. CONFIGURÁ SU ESTADO DESDE LA TARJETA.";
  showToast("Sala publicada.");await refreshAll();
 }catch(error){console.error(error);$("room-form-status").textContent=error.message||"No se pudo publicar la sala.";}
 finally{button.disabled=false;button.innerHTML='PUBLICAR SALA <span>→</span>';}
}
async function adminAction(button,work,message){
 if(button?.disabled)return;
 if(button){button.disabled=true;button.dataset.originalLabel=button.textContent;button.textContent="GUARDANDO...";}
 try{await work();showToast(message);await refreshAll();}
 catch(error){console.error(error);showToast(error.message||"No se pudo guardar. Revisá los datos e intentá otra vez.",5000);}
 finally{if(button){button.disabled=false;button.textContent=button.dataset.originalLabel||"GUARDAR";delete button.dataset.originalLabel;}}
}
async function searchPlayerForm(form){
 const q=digits(new FormData(form).get("q")),roomId=form.dataset.roomId;
 if(q.length<3){showToast("Ingresá al menos 3 números de ID o WhatsApp.");return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="BUSCANDO...";
 try{
  const result=await repository.searchPlayers(q),players=Array.isArray(result?.players)?result.players:[];
  playerSearchResults.set(roomId,players);
  const card=form.closest("[data-admin-room]"),root=card?.querySelector(".player-search-results");
  if(root)root.innerHTML=searchResultsHtml(roomId,players);
  if(!players.length)showToast("No encontramos ese perfil. Podés cargarlo manualmente.");
 }catch(error){showToast(error.message||"No se pudo buscar el jugador.",5000);}
 finally{button.disabled=false;button.textContent="BUSCAR ↗";}
}
function useFoundPlayer(button){
 const roomId=button.dataset.roomId,id=button.dataset.playerId;
 const player=(playerSearchResults.get(roomId)||[]).find(p=>p.freeFireId===id);
 const card=button.closest("[data-admin-room]"),form=card?.querySelector("[data-add-player]");
 if(!player||!form)return;
 form.elements.namedItem("nickname").value=player.nickname||"";
 form.elements.namedItem("freeFireId").value=player.freeFireId||"";
 form.elements.namedItem("whatsapp").value=digits(player.whatsapp);
 form.elements.namedItem("mpAlias").value=player.mpAlias||"";
 form.scrollIntoView({behavior:"smooth",block:"center"});
 showToast("Perfil cargado en el formulario.");
}
function bindAdminRoomEvents(){
 const root=$("admin-rooms");
 root.addEventListener("submit",async event=>{
  const search=event.target.closest("[data-search-player]");
  if(search){event.preventDefault();await searchPlayerForm(search);return;}
  const add=event.target.closest("[data-add-player]");
  if(add){
   event.preventDefault();const d=new FormData(add),button=add.querySelector('button[type="submit"]');
   const player={nickname:String(d.get("nickname")||"").trim(),freeFireId:digits(d.get("freeFireId")),whatsapp:digits(d.get("whatsapp")),mpAlias:String(d.get("mpAlias")||"").trim()};
   if(!/^\d{10}$/.test(player.whatsapp)){showToast("El WhatsApp del jugador debe tener exactamente 10 dígitos.",5000);add.elements.namedItem("whatsapp").focus();return;}
   await adminAction(button,()=>repository.addPlayer(add.dataset.roomId,player),"Jugador agregado a la sala.");
   return;
  }
  const kills=event.target.closest("[data-update-kills]");
  if(kills){
   event.preventDefault();const button=kills.querySelector('button[type="submit"]'),value=Number(kills.querySelector("[data-kills-input]").value);
   await adminAction(button,()=>repository.updateKills(kills.dataset.roomId,kills.dataset.entryId,value),"Kills y ARS actualizados. Ranking recalculado.");
   return;
  }
  const edit=event.target.closest("[data-edit-room]");
  if(edit){
   event.preventDefault();const d=new FormData(edit),date=new Date(String(d.get("startAt")||""));
   if(!Number.isFinite(date.getTime())){showToast("La fecha y hora no son válidas.");return;}
   const button=edit.querySelector('button[type="submit"]');
   const values={name:String(d.get("name")||"").trim(),startAt:date.toISOString(),entryFeeArs:Number(d.get("entryFeeArs")),rewardPerKillArs:Number(d.get("rewardPerKillArs")),youtubeUrl:String(d.get("youtubeUrl")||"").trim()};
   await adminAction(button,()=>repository.updateRoom(edit.dataset.roomId,values),"Configuración de sala actualizada. Premios recalculados.");
  }
 });
 root.addEventListener("change",async event=>{
  const phase=event.target.closest("[data-change-phase]");
  if(phase){await adminAction(null,()=>repository.setRoomPhase(phase.dataset.roomId,phase.value),"Estado de sala actualizado manualmente.");return;}
  const toggle=event.target.closest("[data-registration-toggle]");
  if(toggle){await adminAction(null,()=>repository.updateRoom(toggle.dataset.roomId,{registrationOpen:toggle.checked}),toggle.checked?"Inscripciones abiertas.":"Inscripciones cerradas.");}
 });
 root.addEventListener("click",async event=>{
  const use=event.target.closest("[data-use-profile]");
  if(use){useFoundPlayer(use);return;}
  const delPlayer=event.target.closest("[data-delete-player]");
  if(delPlayer){
   const card=delPlayer.closest(".admin-manual-entry"),name=card?.querySelector(".admin-entry-heading strong")?.textContent||"este jugador";
   if(!window.confirm("¿Quitar a "+name+" de esta sala? El perfil general seguirá guardado para futuras búsquedas."))return;
   await adminAction(delPlayer,()=>repository.deletePlayer(delPlayer.dataset.roomId,delPlayer.dataset.entryId),"Jugador eliminado de la sala. Perfil conservado.");
   return;
  }
  const delRoom=event.target.closest("[data-delete-room]");
  if(delRoom){
   if(!window.confirm("¿Dar de baja esta sala? Dejará de aparecer entre las salas activas."))return;
   await adminAction(delRoom,()=>repository.deleteRoom(delRoom.dataset.roomId),"Sala dada de baja.");
  }
 });
}
async function saveAdminSettings(event){
 event.preventDefault();
 const input=$("admin-whatsapp-destination"),number=digits(input.value),button=$("save-admin-settings");
 if(!/^549\d{10}$/.test(number)){$("admin-settings-status").textContent="Ingresá el número completo: 549 + 10 dígitos.";return;}
 button.disabled=true;button.textContent="GUARDANDO...";
 try{
  const result=await repository.saveAdminSettings(number);
  registrationWhatsapp=result.registrationWhatsapp||number;
  $("admin-settings-status").textContent="DESTINATARIO ACTUALIZADO.";
  showToast("WhatsApp destinatario actualizado.");await refreshRooms();
 }catch(error){$("admin-settings-status").textContent=error.message||"No se pudo actualizar el número.";}
 finally{button.disabled=false;button.innerHTML='GUARDAR DESTINATARIO <span>✓</span>';}
}
function startPeriodicSync(){
 if(syncTimer)clearInterval(syncTimer);
 syncTimer=setInterval(()=>{
  if(document.visibilityState!=="visible"||!navigator.onLine)return;
  if($("view-home").classList.contains("active"))refreshRooms();
  if($("view-admin").classList.contains("active"))refreshAdmin(false);
 },LIVE_SYNC_INTERVAL_MS);
}
function bindUi(){
 document.querySelectorAll("[data-home]").forEach(node=>node.addEventListener("click",event=>{event.preventDefault();setView("home");refreshRooms();}));
 document.querySelectorAll("[data-view]").forEach(node=>node.addEventListener("click",()=>{const t=node.dataset.view;if(t==="login"&&sessionStorage.getItem("sa.admin.token.v2"))setView("admin");else setView(t);}));
 $("open-profile").addEventListener("click",showProfile);
 $("close-profile").addEventListener("click",()=>$("profile-panel").hidden=true);
 $("local-profile-form").addEventListener("submit",saveProfile);
 $("clear-profile").addEventListener("click",()=>{try{localStorage.removeItem(PROFILE_KEY);}catch{}$("local-profile-form").reset();$("profile-status").textContent="DATOS BORRADOS DE ESTE DISPOSITIVO.";greeting();showToast("Datos locales borrados.");});
 $("room-form").addEventListener("submit",createRoom);
 $("admin-settings-form").addEventListener("submit",saveAdminSettings);
 $("login-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;$("login-error").textContent="";
  try{await repository.loginAdmin($("admin-pin").value);$("admin-pin").value="";$("admin-logout").hidden=false;setView("admin");showToast("Acceso de administración correcto.");}
  catch(error){$("login-error").textContent=error.message||"No se pudo iniciar sesión.";}
  finally{button.disabled=false;}
 });
 $("admin-logout").addEventListener("click",()=>{repository.logoutAdmin();$("admin-logout").hidden=true;setView("home");showToast("Sesión de administración cerrada.");});
 $("refresh-admin").addEventListener("click",()=>refreshAdmin(true));
 $("public-rooms").addEventListener("click",event=>{if(event.target.closest("#retry-rooms"))refreshRooms();});
 bindAdminRoomEvents();
}
async function boot(){
 bindUi();$("admin-logout").hidden=!sessionStorage.getItem("sa.admin.token.v2");
 greeting();await refreshRooms();updateTimers();setInterval(updateTimers,1000);startPeriodicSync();
}
boot().catch(error=>{console.error("Error al iniciar Salas Argentina:",error);showToast("No se pudo iniciar la aplicación. Recargá la página.",5000);});
