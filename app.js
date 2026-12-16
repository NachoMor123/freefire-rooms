import {APP_CONFIG} from "./config.js";
import {repository} from "./repository.js";
const $=id=>document.getElementById(id);
const dateKey=(value=new Date())=>{const d=new Date(value);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const formatDate=value=>value?new Intl.DateTimeFormat("es-AR",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(value)):"Fecha a confirmar";
let activeRoom=null,currentProfile=null,toastTimer=null,claimParticipations=[],timerInterval=null;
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
function go(view){document.querySelectorAll(".view").forEach(el=>el.classList.remove("active"));$("view-"+view)?.classList.add("active");window.scrollTo({top:0,behavior:"smooth"});if(view==="room")refreshRoom();if(view==="claim")refreshClaim();if(view==="admin")refreshAdmin();}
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
function renderRoster(players){
 $("roster-count").textContent=players.length+" / 48";
 $("room-count").textContent=String(players.length);
 $("room-roster").innerHTML=players.length?players.map((p,i)=>'<div class="roster-row"><span class="roster-avatar" aria-hidden="true">'+esc(Array.from(String(p.nickname))[0]||"•")+'</span><span class="roster-name">'+nickname(p.nickname)+'<small>ID '+esc(p.playerId)+'</small></span><span class="roster-badge">EN SALA</span></div>').join(""):'<p class="empty">Todavía no hay jugadores inscriptos.</p>';
}
async function refreshRoom(){
 activeRoom=await repository.getActiveRoom();
 if(!activeRoom){
  $("room-state").textContent="SIN SALA";$("room-date").textContent="No hay una sala activa."; $("game-room-id").textContent="—";$("game-room-password").textContent="—";
  $("register-room").disabled=true;$("register-room").textContent="NO HAY SALA DISPONIBLE";$("room-subtitle").textContent="Volvé al inicio para consultar cuando se publique otra sala.";renderRoster([]);return;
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
function whatsappHref(message){
 const number=String(APP_CONFIG.whatsappNumber||"").replace(/\D/g,"");
 if(!number)return "";
 return "https://wa.me/"+number+"?text="+encodeURIComponent(message);
}
async function refreshClaim(){
 currentProfile=await repository.getProfile();
 const button=$("send-whatsapp");
 if(!currentProfile){
  $("claim-identity").textContent="Primero completá tu nickname y tu ID.";
  $("claim-message").value="";
  $("claim-message").placeholder="Completá tu perfil para preparar el mensaje.";
  $("claim-status").textContent="Tus datos se reutilizan para el reclamo.";
  button.classList.add("disabled-link");button.setAttribute("aria-disabled","true");button.href="#";return;
 }
 claimParticipations=await repository.getMyParticipations(dateKey(),currentProfile.playerId);
 const lines=claimParticipations.length?claimParticipations.map(item=>"- Sala "+item.room.gameRoomId+" ("+formatDate(item.room.startAt)+"): kills que reclamo: ____").join("\n"):"Todavía no tengo inscripciones registradas para hoy.";
 const message="Hola, quiero reclamar las kills de mis partidas de hoy.\n\nNickname: "+currentProfile.nickname+"\nID de Free Fire: "+currentProfile.playerId+"\n\nSalas en las que participé:\n"+lines+"\n\nQuiero validar las kills declaradas y coordinar el pago al cierre de la jornada.";
 $("claim-identity").textContent=currentProfile.nickname+" · ID "+currentProfile.playerId;
 $("claim-message").value=message;
 $("claim-status").textContent=claimParticipations.length?"Incluimos las salas en las que figurás inscripto hoy. Completá las kills por sala antes de enviar.":"No encontramos inscripciones tuyas para hoy; podés igualmente escribirnos.";
 updateWhatsAppLink();
}
function updateWhatsAppLink(){
 const button=$("send-whatsapp"),href=whatsappHref($("claim-message").value);
 const isConfigured=!!href;
 button.classList.toggle("disabled-link",!isConfigured);button.setAttribute("aria-disabled",String(!isConfigured));button.href=href||"#";
 if(!isConfigured)$("claim-status").textContent="Falta configurar el número completo de WhatsApp para habilitar el envío.";
}
async function refreshAdmin(){
 const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active")||null;
 $("admin-room-title").textContent=active?"EDITAR SALA ACTIVA":"CREAR SALA";
 $("save-room").innerHTML=(active?"GUARDAR CAMBIOS": "PUBLICAR SALA")+' <span>→</span>';
 $("close-room").hidden=!active;
 if(active){$("start-at").value=active.startAt;$("admin-game-room-id").value=active.gameRoomId;$("admin-game-room-password").value=active.gameRoomPassword;}else $("room-form").reset();
}
document.querySelectorAll("[data-home]").forEach(button=>button.addEventListener("click",async()=>{await refreshHome();go("home");}));
document.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>go(button.dataset.view)));
$("open-room").addEventListener("click",()=>go("room"));$("preview-open").addEventListener("click",()=>go("room"));
$("profile-form").addEventListener("submit",async event=>{
 event.preventDefault();const nicknameValue=$("nickname").value,playerId=$("player-id").value.trim();
 if(!usableNickname(nicknameValue)){toast("Pegá tu nickname.");return;}if(Array.from(nicknameValue).length>80){toast("El nickname supera los 80 caracteres.");return;}if(!playerId){toast("Completá tu ID.");return;}
 try{currentProfile=await repository.saveProfile({nickname:nicknameValue,playerId});$("profile-status").textContent="Datos guardados.";toast("Perfil guardado.");await refreshHome();go("home");}catch(error){toast(error.message);}
});
$("register-room").addEventListener("click",async()=>{
 if(!currentProfile)currentProfile=await repository.getProfile();
 if(!currentProfile){toast("Primero completá tus datos.");go("profile");return;}
 if(!activeRoom){toast("No hay una sala activa.");return;}
 try{const result=await repository.registerForRoom(activeRoom.id);toast(result.alreadyRegistered?"Ya estabas inscripto.":"Inscripción de prueba registrada.");await refreshRoom();await refreshHome();}catch(error){toast(error.message);}
});
$("claim-message").addEventListener("input",updateWhatsAppLink);
$("login-form").addEventListener("submit",event=>{event.preventDefault();if($("admin-pin").value!==APP_CONFIG.demoAdminPin){$("login-error").textContent="Clave incorrecta.";return;}$("login-error").textContent="";$("admin-pin").value="";go("admin");});
$("room-form").addEventListener("submit",async event=>{
 event.preventDefault();const input={startAt:$("start-at").value,gameRoomId:$("admin-game-room-id").value.trim(),gameRoomPassword:$("admin-game-room-password").value.trim()};
 try{const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active");if(active)await repository.updateRoom(active.id,input);else await repository.createRoom(input);await refreshHome();await refreshAdmin();toast(active?"Sala actualizada.":"Sala publicada.");}catch(error){toast(error.message);}
});
$("close-room").addEventListener("click",async()=>{
 const rooms=await repository.listRooms(),active=rooms.find(r=>r.status==="active");
 if(!active||!confirm("¿Cerrar la sala? El historial de inscriptos se conserva."))return;
 try{await repository.closeRoom(active.id);await refreshHome();await refreshAdmin();toast("Sala cerrada.");}catch(error){toast(error.message);}
});
async function boot(){
 currentProfile=await repository.getProfile();
 if(currentProfile){$("nickname").value=currentProfile.nickname;$("player-id").value=currentProfile.playerId;$("profile-status").textContent="Ya tenés datos guardados. Podés modificarlos cuando quieras.";}
 await refreshHome();
 updateWelcome();
 setInterval(updateWelcome,60000);
 startLocalTimer();
}
boot().catch(error=>{console.error(error);toast("No se pudieron cargar los datos.");});