// Adaptador de producción para Cloudflare Worker + D1.
// La identidad del jugador se vincula a su ID de Free Fire mediante un token aleatorio local.
import {APP_CONFIG} from "./config.js";

const PLAYER_TOKEN_KEY="sa.player.token.v1";
const PLAYER_ID_KEY="sa.player.id.v1";
const ADMIN_TOKEN_KEY="sa.admin.token.v1";

function storageGet(storage,key){
  try{return storage.getItem(key);}catch{return null;}
}
function storageSet(storage,key,value){
  try{storage.setItem(key,value);}catch{throw new Error("El navegador no pudo guardar la sesión. Revisá el almacenamiento del sitio.");}
}
function storageRemove(storage,key){
  try{storage.removeItem(key);}catch{}
}
const json=(method,body)=>({method,body:JSON.stringify(body)});

async function request(path,options={},token=null){
  if(!APP_CONFIG.apiBaseUrl)throw new Error("Falta configurar la URL de la API.");
  const headers={"Content-Type":"application/json",...(options.headers||{})};
  if(token)headers.Authorization="Bearer "+token;
  const response=await fetch(APP_CONFIG.apiBaseUrl.replace(/\/$/,"")+path,{
    ...options,headers,cache:"no-store"
  });
  const payload=response.status===204?null:await response.json().catch(()=>({}));
  if(!response.ok){
    const error=new Error(payload?.message||payload?.error||"La API respondió con estado "+response.status+".");
    error.status=response.status;
    throw error;
  }
  return payload?.data??payload;
}

async function issuePlayerSession(freeFireId){
  const id=String(freeFireId||"").trim();
  if(!id||id.length>32)throw new Error("Ingresá tu ID de Free Fire.");
  const result=await request("/v1/player/session",json("POST",{freeFireId:id}));
  if(!result?.token)throw new Error("El servidor no pudo crear la sesión del jugador.");
  storageSet(localStorage,PLAYER_ID_KEY,id);
  storageSet(localStorage,PLAYER_TOKEN_KEY,result.token);
  return result.token;
}

async function playerToken(){
  let token=storageGet(localStorage,PLAYER_TOKEN_KEY);
  const storedId=storageGet(localStorage,PLAYER_ID_KEY);
  if(!token&&storedId)token=await issuePlayerSession(storedId);
  return token;
}

async function playerRequest(path,options={}){
  let token=await playerToken();
  if(!token)throw new Error("Ingresá tu ID de Free Fire para iniciar tu sesión.");
  try{
    return await request(path,options,token);
  }catch(error){
    if(error?.status!==401)throw error;
    const storedId=storageGet(localStorage,PLAYER_ID_KEY);
    if(!storedId)throw error;
    token=await issuePlayerSession(storedId);
    return request(path,options,token);
  }
}

async function adminRequest(path,options={}){
  const token=storageGet(sessionStorage,ADMIN_TOKEN_KEY);
  if(!token)throw new Error("Iniciá sesión como administrador.");
  try{
    return await request(path,options,token);
  }catch(error){
    if(error?.status===401)storageRemove(sessionStorage,ADMIN_TOKEN_KEY);
    throw error;
  }
}

function pageParams({limit=10,cursor=null}={}){
  const params=new URLSearchParams({limit:String(limit)});
  if(cursor!==null)params.set("cursor",String(cursor));
  return "?"+params.toString();
}

export const apiRepository={
  mode:"api",

  async getProfile(){
    const token=await playerToken();
    if(!token)return null;
    const profile=await playerRequest("/v1/me");
    return profile?{...profile,playerId:profile.playerId||storageGet(localStorage,PLAYER_ID_KEY)}:null;
  },

  async recoverProfile(freeFireId){
    const id=String(freeFireId||"").trim();
    await issuePlayerSession(id);
    const profile=await playerRequest("/v1/me");
    return profile?{...profile,playerId:profile.playerId||id}:{playerId:id};
  },

  async saveProfile(profile){
    const id=String(profile?.playerId||"").trim();
    const storedId=storageGet(localStorage,PLAYER_ID_KEY);
    const token=storageGet(localStorage,PLAYER_TOKEN_KEY);
    if(!token||storedId!==id)await issuePlayerSession(id);
    const saved=await playerRequest("/v1/me",json("PUT",{
      nickname:profile.nickname,
      whatsapp:profile.whatsapp,
      mpAlias:profile.mpAlias,
      shareContact:profile.shareContact===true
    }));
    return {...saved,playerId:saved?.playerId||id};
  },

  async getActiveRoom(){
    let token=await playerToken();
    if(token){
      await playerRequest("/v1/me");
      token=storageGet(localStorage,PLAYER_TOKEN_KEY);
    }
    return request("/v1/rooms/active",{},token);
  },

  async listRooms(){
    const room=await adminRequest("/v1/admin/room");
    return room?[{...room,status:"active"}]:[];
  },

  createRoom(input){
    return adminRequest("/v1/admin/room",json("PUT",input));
  },

  async updateRoom(id,input){
    if(input?.phase==="processing_payments"){
      await adminRequest("/v1/admin/room/finish",json("POST",{}));
      const room=await adminRequest("/v1/admin/room");
      return room?{...room,status:"active"}:null;
    }
    return adminRequest("/v1/admin/room",json("PUT",input));
  },

  async closeRoom(){
    return adminRequest("/v1/admin/room/close",json("POST",{}));
  },

  async createCheckoutForRoom(){
    return playerRequest("/v1/rooms/active/payments",json("POST",{}));
  },

  async getPaymentStatus(paymentId){
    return playerRequest("/v1/rooms/active/payments/"+encodeURIComponent(paymentId));
  },

  async isRegistered(){
    return playerRequest("/v1/rooms/active/registrations/me").then(Boolean);
  },

  getRoomRosterPage(_roomId,options={}){
    return playerRequest("/v1/rooms/active/roster"+pageParams(options));
  },

  getAdminRoomRosterPage(_roomId,options={}){
    return adminRequest("/v1/admin/roster"+pageParams(options));
  },

  async getRoomRoster(roomId){
    const page=await this.getRoomRosterPage(roomId,{limit:48,cursor:null});
    return page.items;
  },

  async loginAdmin(pin){
    const result=await request("/v1/admin/session",json("POST",{pin}));
    if(!result?.token)throw new Error("El servidor no devolvió una sesión administrativa.");
    storageSet(sessionStorage,ADMIN_TOKEN_KEY,result.token);
    return true;
  },

  logoutAdmin(){
    storageRemove(sessionStorage,ADMIN_TOKEN_KEY);
  }
};
