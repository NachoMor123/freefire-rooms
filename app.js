import { APP_CONFIG } from "./config.js";
import { repository } from "./repository.js";
const $ = id => document.getElementById(id);
const dateKey = (value = new Date()) => { const d = new Date(value); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
const formatDate = value => value ? new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"}).format(new Date(value)) : "A confirmar";
const money = value => new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}).format(value);
let activeRoom = null, currentProfile = null, claimText = "", toastTimer = null;
function toast(message) { const element=$("toast"); element.textContent=message; element.classList.add("show"); clearTimeout(toastTimer); toastTimer=setTimeout(()=>element.classList.remove("show"),2600); }
function go(view) { document.querySelectorAll(".view").forEach(item=>item.classList.remove("active")); const target=$("view-"+view); if(target)target.classList.add("active"); window.scrollTo({top:0,behavior:"smooth"}); if(view==="room")refreshRoomView(); if(view==="claim")refreshClaimView(); if(view==="admin")refreshAdminView(); }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g,character=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character])); }
function nicknameIsUsable(value) { return Array.from(value).some(character=>!(/[\p{White_Space}\p{Cf}\p{Zs}\p{Zl}\p{Zp}]/u.test(character))); }
function nicknameMarkup(value) { return '<span class="player-nickname" dir="auto">'+escapeHtml(value)+"</span>"; }

async function refreshHome() {
  activeRoom=await repository.getActiveRoom();
  const roster=activeRoom?await repository.getRoomRoster(activeRoom.id):[];
  const ranking=await repository.getDailyRanking(dateKey());
  $("home-room-status").innerHTML=activeRoom?"<i></i> SALA ACTIVA":"<i></i> SIN SALA ACTIVA";
  $("home-room-date").textContent=activeRoom?formatDate(activeRoom.startAt).toUpperCase():"A CONFIRMAR";
  $("home-room-count").innerHTML=roster.length+' <small>/ 48</small>';
  $("home-room-caption").textContent=activeRoom?"Inscripciones abiertas · modo de prueba":"Esperando la próxima sala";
  $("ranking-date").textContent=new Intl.DateTimeFormat("es-AR",{day:"2-digit",month:"short",year:"numeric"}).format(new Date()).toUpperCase();
  renderRanking(ranking);
}
function renderRanking(rows) {
  if(!rows.length){$("home-ranking").innerHTML='<div class="empty-state"><span class="empty-symbol">⌁</span><strong>El ranking todavía está vacío</strong><small>Cuando se carguen los resultados, vas a ver acá las posiciones del día.</small></div>';return;}
  $("home-ranking").innerHTML=rows.map((player,index)=>'<article class="ranking-row"><div class="ranking-position '+(index<3?"top":"")+'">'+String(index+1).padStart(2,"0")+'</div><div class="player-identity">'+nicknameMarkup(player.nickname)+'<span class="player-id">ID '+escapeHtml(player.playerId)+'</span></div><div class="ranking-kills"><strong>'+player.kills+'</strong><span>KILLS</span></div><div class="ranking-prize"><span>PREMIO ACUMULADO</span><strong>'+money(player.kills*APP_CONFIG.prizePerKillArs)+'</strong></div></article>').join("");
}
async function refreshRoomView() {
  activeRoom=await repository.getActiveRoom();
  if(!activeRoom){
    $("room-title").innerHTML='NO HAY SALA <em>ACTIVA.</em>';$("room-view-subtitle").textContent="Todavía no se publicó una partida. Volvé al inicio para consultar novedades.";
    $("room-view-status").innerHTML="<i></i> SIN SALA";$("room-view-date").textContent="Sin programación";$("room-view-count").textContent="0";
    $("room-game-id").textContent="—";$("room-game-password").textContent="—";$("register-room").disabled=true;$("register-room").textContent="NO HAY SALA DISPONIBLE";
    $("room-roster").innerHTML='<div class="empty-state compact"><strong>No hay participantes para mostrar</strong><small>Cuando se publique una sala, vas a encontrar acá la lista completa.</small></div>';$("roster-count").textContent="0 / 48";return;
  }
  const roster=await repository.getRoomRoster(activeRoom.id);
  const registered=!!currentProfile&&roster.some(player=>player.playerId===currentProfile.playerId);
  $("room-title").innerHTML='SALA <em>ACTIVA.</em>';$("room-view-subtitle").textContent="Los datos de acceso se habilitan al completar la inscripción de prueba.";
  $("room-view-status").innerHTML="<i></i> ACTIVA";$("room-view-date").textContent=formatDate(activeRoom.startAt);$("room-view-count").textContent=String(roster.length);$("roster-count").textContent=roster.length+" / 48";
  $("register-room").disabled=registered||roster.length>=APP_CONFIG.maxPlayersPerRoom;
  $("register-room").innerHTML=(registered?"YA ESTÁS INSCRIPTO":roster.length>=48?"SALA COMPLETA":"INSCRIBIRME · PRUEBA")+(registered||roster.length>=48?"":' <span>→</span>');
  $("room-game-id").textContent=registered?activeRoom.gameRoomId:"Se muestra después de inscribirte";
  $("room-game-password").textContent=registered?activeRoom.gameRoomPassword:"••••••••";
  $("room-credentials").classList.toggle("credentials-locked",!registered);
  $("room-roster").innerHTML=roster.length?roster.map((player,index)=>'<div class="roster-row"><span class="roster-index">'+String(index+1).padStart(2,"0")+'</span><div class="roster-player">'+nicknameMarkup(player.nickname)+'<small>ID '+escapeHtml(player.playerId)+'</small></div><span class="roster-state">INSCRIPTO</span></div>').join(""):'<div class="empty-state compact"><strong>La sala todavía no tiene jugadores</strong><small>Los participantes van a aparecer acá cuando se inscriban.</small></div>';
}
async function refreshClaimView() {
  currentProfile=await repository.getProfile();
  if(!currentProfile){$("claim-profile").textContent="Todavía no completaste tu perfil.";$("claim-amount").textContent=money(0);$("claim-kills").textContent="0 kills confirmadas";$("claim-message-wrap").hidden=true;$("claim-status").textContent="Primero completá tus datos para consultar tus resultados.";return;}
  const rows=await repository.getDailyRanking(dateKey()), mine=rows.filter(player=>player.playerId===currentProfile.playerId);
  const kills=mine.reduce((total,player)=>total+player.kills,0), amount=kills*APP_CONFIG.prizePerKillArs;
  $("claim-profile").textContent="Jugador: "+currentProfile.nickname+" · ID "+currentProfile.playerId;
  $("claim-amount").textContent=money(amount);$("claim-kills").textContent=kills+(kills===1?" kill confirmada":" kills confirmadas");
  if(kills>0){claimText="Hola, soy "+currentProfile.nickname+" (ID Free Fire: "+currentProfile.playerId+"). En el ranking de hoy figuran "+kills+" kills confirmadas y un premio acumulado de "+money(amount)+". Quiero coordinar el reclamo del premio.";$("claim-message").value=claimText;$("claim-message-wrap").hidden=false;$("claim-status").textContent="El importe se calcula con los resultados cargados. La revisión y el pago se coordinan manualmente.";}
  else{$("claim-message-wrap").hidden=true;$("claim-status").textContent="Todavía no hay kills confirmadas a tu nombre para hoy. Cuando se carguen, vas a poder preparar el reclamo desde acá.";}
}
async function refreshPlayerSelect() {
  const roomId=$("result-room").value, players=roomId?await repository.getRoomRoster(roomId):[];
  $("result-player").innerHTML=players.length?players.map(player=>'<option value="'+escapeHtml(player.playerId)+'">'+escapeHtml(player.nickname)+" · "+escapeHtml(player.playerId)+"</option>").join(""):'<option value="">Esta sala no tiene jugadores inscriptos</option>';
}
async function refreshAdminView() {
  const rooms=await repository.listRooms(), active=rooms.find(room=>room.status==="active")||null;
  $("admin-room-heading").textContent=active?"EDITAR SALA ACTIVA":"CREAR SALA";
  $("save-room").innerHTML=(active?"GUARDAR CAMBIOS":"PUBLICAR SALA")+' <span>→</span>';$("close-room").hidden=!active;
  if(active){$("start-at").value=active.startAt;$("game-room-id").value=active.gameRoomId;$("game-room-password").value=active.gameRoomPassword;}else $("room-form").reset();
  $("result-room").innerHTML=rooms.length?rooms.map(room=>'<option value="'+escapeHtml(room.id)+'">'+escapeHtml(formatDate(room.startAt))+" · "+(room.status==="active"?"ACTIVA":"CERRADA")+"</option>").join(""):'<option value="">No hay salas creadas</option>';
  await refreshPlayerSelect();
  $("admin-history-list").innerHTML=rooms.length?rooms.map(room=>'<div class="history-item"><div><strong>'+escapeHtml(room.gameRoomId)+'</strong><small>'+escapeHtml(formatDate(room.startAt))+" · "+(room.status==="active"?"En curso":"Cerrada")+'</small></div><span class="history-status '+(room.status==="active"?"":"closed")+'">'+(room.status==="active"?"ACTIVA":"CERRADA")+"</span></div>").join(""):'<div class="empty-state compact"><strong>No hay salas en el historial</strong><small>Creá una sala para empezar la prueba.</small></div>';
}

document.querySelectorAll("[data-home]").forEach(button=>button.addEventListener("click",async()=>{await refreshHome();go("home");}));
document.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>go(button.dataset.view)));
$("open-room").addEventListener("click",()=>go("room"));$("room-arrow").addEventListener("click",()=>go("room"));
$("profile-form").addEventListener("submit",async event=>{
  event.preventDefault();const nickname=$("nickname").value,playerId=$("player-id").value.trim();
  if(!nicknameIsUsable(nickname)){toast("El nickname no puede estar vacío.");return;}
  if(Array.from(nickname).length>80){toast("El nickname supera el máximo de 80 caracteres.");return;}
  if(!playerId){toast("Completá tu ID de jugador.");return;}
  try{currentProfile=await repository.saveProfile({nickname,playerId});$("profile-status").textContent="Perfil guardado. Vamos a reutilizar estos datos en tus inscripciones.";toast("Perfil guardado correctamente.");await refreshHome();go("home");}catch(error){toast(error.message);}
});
$("register-room").addEventListener("click",async()=>{
  if(!currentProfile)currentProfile=await repository.getProfile();
  if(!currentProfile){toast("Primero completá tus datos.");go("profile");return;}
  if(!activeRoom){toast("No hay una sala activa.");return;}
  try{const result=await repository.registerForRoom(activeRoom.id);toast(result.alreadyRegistered?"Ya estabas inscripto.":"Inscripción de prueba registrada.");await refreshRoomView();await refreshHome();}catch(error){toast(error.message);}
});
$("login-form").addEventListener("submit",event=>{event.preventDefault();if($("admin-pin").value!==APP_CONFIG.demoAdminPin){$("login-error").textContent="Clave incorrecta.";return;}$("login-error").textContent="";$("admin-pin").value="";go("admin");});
$("room-form").addEventListener("submit",async event=>{
  event.preventDefault();const input={startAt:$("start-at").value,gameRoomId:$("game-room-id").value.trim(),gameRoomPassword:$("game-room-password").value.trim()};
  try{const rooms=await repository.listRooms(),active=rooms.find(room=>room.status==="active");if(active)await repository.updateRoom(active.id,input);else await repository.createRoom(input);await refreshHome();await refreshAdminView();toast(active?"Sala actualizada.":"Sala publicada en modo de prueba.");}catch(error){toast(error.message);}
});
$("close-room").addEventListener("click",async()=>{
  const rooms=await repository.listRooms(),active=rooms.find(room=>room.status==="active");
  if(!active||!window.confirm("¿Cerrar la sala activa? Los resultados y el historial se conservan."))return;
  try{await repository.closeRoom(active.id);await refreshHome();await refreshAdminView();toast("Sala cerrada. El acceso a la partida quedó deshabilitado.");}catch(error){toast(error.message);}
});
$("result-room").addEventListener("change",refreshPlayerSelect);
$("kills-form").addEventListener("submit",async event=>{
  event.preventDefault();const roomId=$("result-room").value,playerId=$("result-player").value,kills=Number($("result-kills").value);
  if(!roomId||!playerId||!Number.isInteger(kills)||kills<0||kills>47){toast("Elegí un jugador inscripto y cargá entre 0 y 47 kills.");return;}
  try{await repository.saveKills(roomId,playerId,kills);$("result-kills").value="";await refreshHome();toast("Resultado guardado. El ranking ya está actualizado.");}catch(error){toast(error.message);}
});
$("copy-claim").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(claimText);toast("Mensaje copiado.");}catch{$("claim-message").focus();$("claim-message").select();toast("Seleccioná y copiá el mensaje.");}});
async function boot(){
  currentProfile=await repository.getProfile();
  if(currentProfile){$("nickname").value=currentProfile.nickname;$("player-id").value=currentProfile.playerId;$("profile-status").textContent="Ya tenés un perfil guardado. Podés actualizarlo cuando lo necesites.";}
  await refreshHome();
}
boot().catch(error=>{console.error("No se pudo iniciar Salas Argentina:",error);toast("No se pudieron cargar los datos de la aplicación.");});