import {APP_CONFIG} from "./config.js";
import {repository} from "./repository.js";
const $=id=>document.getElementById(id);
const dateKey=(value=new Date())=>{const d=new Date(value);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const formatDate=value=>value?new Intl.DateTimeFormat("es-AR",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(value)):"Fecha a confirmar";
let activeRoom=null,currentProfile=null,toastTimer=null,timerInterval=null;
function formatRoomTimer(startAt){
 const target=new Date(startAt).getTime(),now=Date.now();
 if(!Number.isFinite(target))return "HORARIO SIN DEFINIR";
 const seconds=Math.floor(Math.abs(target-now)/1000),hours=String(Math.floor(seconds/3600)).padStart(2,"0"),minutes=String(Math.floor(seconds%3600/60)).padStart(2,"0"),secs=String(seconds%60).padStart(2,"0");
 return (target>now?"FALTAN ":"EN CURSO +")+hours+":"+minutes+":"+secs;
}
function renderRoomTimers(){
 const value=activeRoom?formatRoomTimer(activeRoom.startAt):"SIN SALA ACTIVA";
 if($("home-timer"))$("home-timer").textContent=value;
 if($("room-timer"))$("room-timer").textContent=value;
}
function startLocalTimer(){
 if(timerInterval)clearInterval(timerInterval);
 renderRoomTimers();
 timerInterval=setInterval(renderRoomTimers,1000);
}
function updateWelcome(){
 const now=new Date(),hour=now.getHours();
 const greeting=hour>=6&&hour<12?"BUENOS DÍAS":hour>=12&&hour<20?"BUENAS TARDES":"BUENAS NOCHES";
 const title=$("welcome-title"),date=$("today-date");
 if(title)title.textContent=greeting;
 if(date)date.textContent="HOY, "+new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"long"}).format(now).toLocaleUpperCase("es-AR");
}
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2500);}
function go(view){document.querySelectorAll(".view").forEach(el=>el.classList.remove("active"));$("view-"+view)?.classList.add("active");window.scrollTo({top:0,behavior:"smooth"});if(view==="room")refreshRoom();if(view==="admin")refreshAdmin();}
function esc(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function usableNickname(value){return typeof value==="string"&&value.length>0;}
function nickname(value){return '<strong dir="auto">'+esc(value)+"</strong>";}
async function refreshHome(){
 activeRoom=await repository.getActiveRoom();
 const roster=activeRoom?await repository.getRoomRoster(activeRoom.id):[];
 $("home-status").textContent=activeRoom?"SALA ACTIVA":"SIN SALA ACTIVA";
 $("home-date").textContent=activeRoom?formatDate(activeRoom.startAt):"Fecha a confirmar";
 $("home-count").textContent=roster.length+" / 48";renderRoomTimers();
}
function phoneDigits(value){return String(value||"").replace(/\\D/g,"");}
function playerWhatsapp(value){
 const digits=phoneDigits(value);
 return digits.length===10?"https://wa.me/549"+digits:"";
}
function renderRoster(players){
 $("roster-count").textContent=players.length+" / 48";
 $("room-count").textContent=String(players.length);
 $("room-roster").innerHTML=players.length?players.map(p=>{
  const wa=playerWhatsapp(p.whatsapp);
  return '<div class="roster-row"><span class="roster-name">'+nickname(p.nickname)+'<small>ID '+esc(p.playerId)+'</small></span>'+(wa?'<a class="roster-wa" href="'+wa+'" target="_blank" rel="noopener">WHATSAPP ↗</a>':'<span class="roster-no-wa">SIN WHATSAPP</span>')+'</div>';
 }).join(""):'<p class="empty">Todavía no hay jugadores inscriptos.</p>';
}
function renderAdminRoster(players){
 $("admin-player-count").textContent=players.length+" / 48";
 $("admin-roster").innerHTML=players.length?players.map(p=>{
  const wa=playerWhatsapp(p.whatsapp);
  return '<article class="admin-player"><div class="admin-player-main"><strong>'+esc(p.nickname)+'</strong><span>ID '+esc(p.playerId)+'</span></div><div class="admin-player-details"><span>WhatsApp: '+(wa?'<a href="'+wa+'" target="_blank" rel="noopener">'+esc(p.whatsapp)+'</a>':'No cargado')+'</span><span>Alias: <b>'+esc(p.mpAlias||"No cargado")+'</b></span></div><button class="copy-alias" type="button" data-copy-alias="'+esc(p.mpAlias||"")+'" '+(p.mpAlias?"":"disabled")+'>COPIAR ALIAS</button></article>';
 }).join(""):'<p class="empty">Todavía no hay jugadores en la sala activa.</p>';
}
async function refreshRoom(){
 activeRoom=await repository.getActiveRoom();
 if(!activeRoom){
  $("room-state").textContent="SIN SALA";$("room-date").textContent="No hay una sala activa."; $("game-room-id").textContent="—";$("game-room-password").textContent="—";
  $("register-room").disabled=true;$("register-room").textContent="NO HAY SALA DISPONIBLE";$("room-subtitle").textContent="Volvé al inicio para consultar cuando se publique otra sala.";renderRoster([]);renderRoomTimers();return;
 }
 $("room-state").textContent="ACTIVA";$("room-date").textContent=formatDate(activeRoom.startAt);$("room-subtitle").textContent="Los inscriptos son visibles para todos.";renderRoomTimers();
 const roster=await repository.getRoomRoster(activeRoom.id);
 const registered=currentProfile&&roster.some(p=>p.playerId===currentProfile.playerId);
 $("game-room-id").textContent=registered?activeRoom.gameRoomId:"Disponible después de inscribirte";
 $("game-room-password").textContent=registered?activeRoom.gameRoomPassword:"••••••••";
 $("register-room").disabled=!!registered||roster.length>=APP_CONFIG.maxPlayersPerRoom;
 $("register-room").innerHTML=registered?"YA ESTÁS INSCRIPTO":roster.length>=48?"SALA COMPLETA":'INSCRIBIRME <span>→</span>';
 renderRoster(roster);
}
async function refreshAdmin(){
 const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active")||null;
 $("admin-room-title").textContent=active?"EDITAR SALA ACTIVA":"CREAR SALA";
 $("save-room").innerHTML=(active?"GUARDAR CAMBIOS": "PUBLICAR SALA")+' <span>→</span>';
 $("close-room").hidden=!active;
 if(active){$("start-at").value=active.startAt;$("admin-game-room-id").value=active.gameRoomId;$("admin-game-room-password").value=active.gameRoomPassword;}else $("room-form").reset();
 const roster=active?await repository.getRoomRoster(active.id):[];
 renderAdminRoster(roster);
}
document.querySelectorAll("[data-home]").forEach(button=>button.addEventListener("click",async()=>{await refreshHome();go("home");}));
document.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>go(button.dataset.view)));
$("open-room").addEventListener("click",()=>go("room"));$("preview-open").addEventListener("click",()=>go("room"));
$("profile-form").addEventListener("submit",async event=>{
 event.preventDefault();const nicknameValue=$("nickname").value,playerId=$("player-id").value.trim(),whatsapp=phoneDigits($("whatsapp-number").value),mpAlias=$("mp-alias").value.trim();
 if(!usableNickname(nicknameValue)){toast("Pegá tu nickname.");return;}if(Array.from(nicknameValue).length>80){toast("El nickname supera los 80 caracteres.");return;}if(!playerId){toast("Completá tu ID.");return;}if(!/^\\d{10}$/.test(whatsapp)){toast("El WhatsApp debe tener exactamente 10 dígitos.");return;}if(!mpAlias){toast("Completá tu alias de Mercado Pago.");return;}if(!$("share-contact").checked){toast("Aceptá compartir tu WhatsApp con los jugadores inscriptos.");return;}
 try{currentProfile=await repository.saveProfile({nickname:nicknameValue,playerId,whatsapp,mpAlias,shareContact:true});$("profile-status").textContent="Datos guardados en este dispositivo.";toast("¡Perfil listo! Ya podés anotarte.");await refreshHome();go("home");}catch(error){toast(error.message);}
});
$("register-room").addEventListener("click",async()=>{
 if(!currentProfile)currentProfile=await repository.getProfile();
 if(!currentProfile){toast("Primero completá tus datos.");go("profile");return;}
 if(!activeRoom){toast("No hay una sala activa.");return;}
 try{const result=await repository.registerForRoom(activeRoom.id);toast(result.alreadyRegistered?"Ya estabas inscripto.":"Inscripción de prueba registrada.");await refreshRoom();await refreshHome();}catch(error){toast(error.message);}
});
$("login-form").addEventListener("submit",event=>{event.preventDefault();if($("admin-pin").value!==APP_CONFIG.demoAdminPin){$("login-error").textContent="Clave incorrecta.";return;}$("login-error").textContent="";$("admin-pin").value="";go("admin");});
$("room-form").addEventListener("submit",async event=>{
 event.preventDefault();const input={startAt:$("start-at").value,gameRoomId:$("admin-game-room-id").value.trim(),gameRoomPassword:$("admin-game-room-password").value.trim()};
 try{const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active");if(active)await repository.updateRoom(active.id,input);else await repository.createRoom(input);await refreshHome();await refreshAdmin();toast(active?"Sala actualizada.":"Sala publicada.");}catch(error){toast(error.message);}
});
$("admin-roster").addEventListener("click",async event=>{
 const button=event.target.closest("[data-copy-alias]");
 if(!button||button.disabled)return;
 try{await navigator.clipboard.writeText(button.dataset.copyAlias);toast("Alias copiado.");}
 catch{toast("No se pudo copiar. Seleccioná el alias manualmente.");}
});
$("close-room").addEventListener("click",async()=>{
 const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active");
 if(!active||!confirm("¿Cerrar la sala? El historial de inscriptos se conserva."))return;
 try{await repository.closeRoom(active.id);await refreshHome();await refreshAdmin();toast("Sala cerrada.");}catch(error){toast(error.message);}
});
async function boot(){
 currentProfile=await repository.getProfile();
 if(currentProfile){$("nickname").value=currentProfile.nickname||"";$("player-id").value=currentProfile.playerId||"";$("whatsapp-number").value=currentProfile.whatsapp||"";$("mp-alias").value=currentProfile.mpAlias||"";$("share-contact").checked=!!currentProfile.shareContact;$("profile-status").textContent="Ya tenés datos guardados. Podés modificarlos cuando quieras.";}
 await refreshHome();
 updateWelcome();
 setInterval(updateWelcome,60000);
 startLocalTimer();
}
boot().catch(error=>{console.error(error);toast("No se pudieron cargar los datos.");});