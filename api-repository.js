// Repositorio de la versión manual: los jugadores no crean cuentas ni sesiones.
// Solo administración utiliza una sesión protegida en sessionStorage.
import {APP_CONFIG} from "./config.js?v=sa-ux-instagram-scroll-brand-20261230-v1";

const ADMIN_TOKEN_KEY="sa.admin.token.v2";

function storageGet(storage,key){
  try{return storage.getItem(key);}catch{return null;}
}
function storageSet(storage,key,value){
  try{storage.setItem(key,value);}catch{throw new Error("El navegador no pudo guardar la sesión de administración.");}
}
function storageRemove(storage,key){
  try{storage.removeItem(key);}catch{}
}
const json=(method,body)=>({method,body:JSON.stringify(body)});

async function request(path,options={},token=null){
  if(!APP_CONFIG.apiBaseUrl)throw new Error("Falta configurar la conexión con Salas Argentina.");
  const headers={...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})};
  if(token)headers.Authorization="Bearer "+token;
  let response;
  try{
    const timeoutSignal = typeof AbortSignal !== "undefined" &&
      typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(12000)
      : undefined;
    response=await fetch(APP_CONFIG.apiBaseUrl.replace(/\/$/,"")+path,{
      ...options,headers,...(options.signal || timeoutSignal ? {signal:options.signal || timeoutSignal} : {})
    });
  }catch(error){
    if(error?.name==="TimeoutError"||error?.name==="AbortError")throw new Error("La conexión tardó demasiado. Revisá internet y volvé a intentar.");
    throw new Error("No pudimos conectar con Salas Argentina. Revisá tu conexión.");
  }
  const payload=response.status===204?null:await response.json().catch(()=>({}));
  if(!response.ok){
    const error=new Error(payload?.message||"No se pudo completar la operación.");
    error.status=response.status;
    error.code=payload?.error||"API_ERROR";
    throw error;
  }
  return payload?.data??payload;
}

function adminToken(){
  return storageGet(sessionStorage,ADMIN_TOKEN_KEY);
}
async function adminRequest(path,options={}){
  const token=adminToken();
  if(!token)throw new Error("La sesión de administración venció. Ingresá nuevamente.");
  try{
    return await request(path,options,token);
  }catch(error){
    if(error?.status===401)storageRemove(sessionStorage,ADMIN_TOKEN_KEY);
    throw error;
  }
}

export const apiRepository={
  mode:"api",
  async getRooms(){
    return request("/v2/rooms",{method:"GET",cache:"no-store"});
  },
  savePublicProfile(profile){
    return request("/v2/player/profile",json("POST",profile));
  },
  searchPlayers(query){
    return adminRequest("/v2/admin/players/search?q="+encodeURIComponent(query),{method:"GET",cache:"no-store"});
  },
  getAdminSettings(){
    return adminRequest("/v2/admin/settings",{method:"GET",cache:"no-store"});
  },
  saveAdminSettings(registrationWhatsapp){
    return adminRequest("/v2/admin/settings",json("PUT",{registrationWhatsapp}));
  },
  deleteRoom(roomId){
    return adminRequest("/v2/admin/rooms/"+encodeURIComponent(roomId),{method:"DELETE"});
  },
  deletePlayer(roomId,entryId){
    return adminRequest("/v2/admin/rooms/"+encodeURIComponent(roomId)+"/entries/"+encodeURIComponent(entryId),{method:"DELETE"});
  },
  async loginAdmin(pin){
    const result=await request("/v1/admin/session",json("POST",{pin}));
    if(!result?.token)throw new Error("El servidor no devolvió una sesión administrativa.");
    storageSet(sessionStorage,ADMIN_TOKEN_KEY,result.token);
    return true;
  },
  logoutAdmin(){
    storageRemove(sessionStorage,ADMIN_TOKEN_KEY);
  },
  async getAdminRooms(){
    const rooms=[];
    let offset=0;
    let latest={};
    for(let pageNumber=0;pageNumber<20;pageNumber+=1){
      latest=await adminRequest("/v2/admin/rooms?offset="+offset,{method:"GET",cache:"no-store"});
      if(Array.isArray(latest?.rooms))rooms.push(...latest.rooms);
      if(!latest?.page?.hasMore)return {...latest,rooms};
      const next=Number(latest.page.nextOffset);
      if(!Number.isSafeInteger(next)||next<=offset)return {...latest,rooms};
      offset=next;
    }
    return {...latest,rooms};
  },

  createRoom(room){
    return adminRequest("/v2/admin/rooms",json("POST",room));
  },
  updateRoom(roomId,room){
    return adminRequest("/v2/admin/rooms/"+encodeURIComponent(roomId),json("PUT",room));
  },
  addPlayer(roomId,player){
    return adminRequest("/v2/admin/rooms/"+encodeURIComponent(roomId)+"/entries",json("POST",player));
  },
  updateKills(roomId,entryId,kills){
    return adminRequest(
      "/v2/admin/rooms/"+encodeURIComponent(roomId)+"/entries/"+encodeURIComponent(entryId)+"/kills",
      json("PUT",{kills})
    );
  },
  setRoomPhase(roomId,phase){
    return adminRequest("/v2/admin/rooms/"+encodeURIComponent(roomId)+"/phase",json("POST",{phase}));
  }
};
