const ROOM_KEY="sa.active-room.v2", RESULTS_KEY="sa.daily-results.v2", ADMIN_PASSWORD="2030";
const $=id=>document.getElementById(id);
const todayKey=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
let room=read(ROOM_KEY,null),results=read(RESULTS_KEY,{}),toastTimer;
function saveRoom(){localStorage.setItem(ROOM_KEY,JSON.stringify(room))}
function saveResults(){localStorage.setItem(RESULTS_KEY,JSON.stringify(results))}
function todayResults(){return results[todayKey()]||[]}
function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2400)}
function open(id){$(id).showModal()}
function close(id){$(id).close()}
function render(){
 $("today").textContent=new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"2-digit",month:"long"}).format(new Date()).toUpperCase();
 $("room-status").textContent=room?"SALA ACTIVA":"SIN SALA ACTIVA";
 $("room-date").textContent=room?new Date(room.startAt).toLocaleString("es-AR",{dateStyle:"short",timeStyle:"short"}):"ESPERANDO CONFIGURACIÓN";
 const rows=todayResults().slice().sort((a,b)=>b.kills-a.kills);
 $("ranking").innerHTML=rows.length?rows.map((r,i)=>`<tr><td>${i+1}</td><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.playerId)}</td><td>${r.kills}</td></tr>`).join(""):'<tr><td colspan="4" class="empty">Todavía no hay resultados cargados.</td></tr>';
 $("admin-totals").textContent=rows.length?rows.reduce((s,r)=>s+r.kills,0)+" KILLS · "+rows.length+" JUGADORES":"Sin resultados cargados.";
 $("admin-room-heading").textContent=room?"EDITAR SALA ACTIVA":"CREAR SALA";
 $("room-save").textContent=room?"GUARDAR CAMBIOS":"PUBLICAR SALA";
 $("close-room").hidden=!room;
 $("room-hint").textContent=room?"Hay una sala activa. Cerrala cuando termine para habilitar la creación de otra.":"No hay una sala publicada. Podés crear una sola.";
}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function renderTimer(){const el=$("timer");if(!room){el.textContent="--:--:--";return}const ms=new Date(room.startAt).getTime()-Date.now();if(!Number.isFinite(ms)){el.textContent="--:--:--";return}const n=Math.max(0,Math.floor(ms/1000));el.textContent=[Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,"0")).join(":")}
document.querySelectorAll("[data-admin]").forEach(b=>b.addEventListener("click",()=>open("login-dialog")));
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>close(b.dataset.close)));
$("login-form").addEventListener("submit",e=>{e.preventDefault();if($("admin-password").value!==ADMIN_PASSWORD){$("login-error").textContent="Contraseña incorrecta.";return}$("login-error").textContent="";$("admin-password").value="";close("login-dialog");if(room){$("start-at").value=room.startAt;$("room-id").value=room.id;$("room-pass").value=room.password}else{$("room-form").reset()}render();open("admin-dialog")});
$("room-form").addEventListener("submit",e=>{e.preventDefault();room={startAt:$("start-at").value,id:$("room-id").value.trim(),password:$("room-pass").value.trim()};if(!room.id||!room.password){toast("Completá el ID y la contraseña.");return}saveRoom();render();close("admin-dialog");toast("Sala publicada en este navegador.");});
$("close-room").addEventListener("click",()=>{if(!room)return;if(!confirm("¿Cerrar la sala activa? Los resultados del día se conservan."))return;room=null;localStorage.removeItem(ROOM_KEY);render();toast("Sala cerrada. Ya podés crear otra.")});
$("join").addEventListener("click",()=>{if(!room){$("access-title").textContent="NO HAY SALA ACTIVA";$("access-data").textContent="";$("access-note").textContent="Volvé más tarde.";open("access-dialog");return}$("access-title").textContent="DATOS DE LA SALA";$("access-data").innerHTML='<div><strong>ID DE SALA</strong>'+escapeHtml(room.id)+'</div><div><strong>CONTRASEÑA</strong>'+escapeHtml(room.password)+'</div>';$("access-note").textContent="Inscripción y pago automático se conectarán con Mercado Pago. Esta versión es de prueba.";open("access-dialog")});
$("kill-form").addEventListener("submit",e=>{e.preventDefault();const name=$("player-name").value.trim(),playerId=$("player-id").value.trim(),kills=Number($("player-kills").value);if(!name||!playerId||!Number.isInteger(kills)||kills<0||kills>47){toast("Revisá los datos del resultado.");return}results[todayKey()]??=[];const existing=results[todayKey()].find(r=>r.playerId===playerId);if(existing){existing.name=name;existing.kills=kills}else results[todayKey()].push({name,playerId,kills});saveResults();$("kill-form").reset();render();toast("Resultado guardado.")});
$("clear-day").addEventListener("click",()=>{if(!confirm("¿Borrar los resultados registrados de hoy?"))return;delete results[todayKey()];saveResults();render();toast("Registro de hoy reiniciado.")});
render();renderTimer();setInterval(renderTimer,1000);