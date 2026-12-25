// Persistencia local de demostración. No sincroniza información entre navegadores.
const KEYS={profile:"sa.demo.profile.v1",rooms:"sa.demo.rooms.v1",registrations:"sa.demo.registrations.v1",communityLinks:"sa.demo.community-links.v1"};
const DEFAULT_COMMUNITY_LINKS={whatsappUrl:"",telegramUrl:"",youtubeUrl:""};
const MAX_PLAYERS=48;
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const makeId=prefix=>prefix+"_"+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
const clone=value=>JSON.parse(JSON.stringify(value));
const rooms=()=>read(KEYS.rooms,[]);
const registrations=()=>read(KEYS.registrations,[]);
function profileIsComplete(profile){
  return !!profile&&typeof profile.nickname==="string"&&profile.nickname.length>0&&
    String(profile.playerId||"").trim().length>0&&
    /^\d{10}$/.test(String(profile.whatsapp||"").replace(/\D/g,""))&&
    String(profile.mpAlias||"").trim().length>0&&profile.shareContact===true;
}
function profileFields(profile){
  return {nickname:profile.nickname,playerId:String(profile.playerId).trim(),whatsapp:String(profile.whatsapp).replace(/\D/g,""),mpAlias:String(profile.mpAlias).trim()};
}
export const demoRepository={
  mode:"demo",
  async getProfile(){return read(KEYS.profile,null);},
  async getCommunityLinks(){return clone(read(KEYS.communityLinks,DEFAULT_COMMUNITY_LINKS));},
  async getEarningAnnouncementStatus(){
    return {roomId:null,total:0,pending:0,sending:0,sent:0,failed:0,items:[]};
  },
  async queueEarningAnnouncements(){
    throw new Error("La publicación de resultados en Telegram requiere el modo conectado.");
  },
  async retryEarningAnnouncements(){
    throw new Error("La publicación de resultados en Telegram requiere el modo conectado.");
  },
  async saveCommunityLinks(links){
    const saved={
      whatsappUrl:String(links?.whatsappUrl||""),
      telegramUrl:String(links?.telegramUrl||""),
      youtubeUrl:String(links?.youtubeUrl||"")
    };
    write(KEYS.communityLinks,saved);
    return clone(saved);
  },
  async saveProfile(profile){
    const saved={nickname:profile.nickname,playerId:String(profile.playerId).trim(),whatsapp:String(profile.whatsapp).replace(/\D/g,""),mpAlias:String(profile.mpAlias).trim(),shareContact:profile.shareContact===true,updatedAt:new Date().toISOString()};
    const previous=read(KEYS.profile,null);
    write(KEYS.profile,saved);
    const previousId=previous?.playerId;
    const linkedIds=new Set([previousId,saved.playerId].filter(Boolean));
    const data=registrations();
    let changed=false;
    const updated=data.map(item=>{
      if(!linkedIds.has(item.playerId))return item;
      changed=true;
      return {...item,...profileFields(saved),updatedAt:new Date().toISOString()};
    });
    if(changed)write(KEYS.registrations,updated);
    return clone(saved);
  },
  async getActiveRoom(){
    const room=rooms().find(item=>item.status==="active")||null;
    if(!room)return null;
    const registeredCount=registrations().filter(item=>item.roomId===room.id).length;
    return clone({...room,registeredCount});
  },
  async listRooms(){return clone(rooms().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));},
  async createRoom(input){
    const data=rooms();
    if(data.some(room=>room.status==="active"))throw new Error("Ya existe una sala activa. Cerrala antes de crear otra.");
    const room={id:makeId("room"),startAt:input.startAt,gameRoomId:"",gameRoomPassword:"",credentialsPublished:false,status:"active",phase:"published",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),closedAt:null};
    data.push(room);write(KEYS.rooms,data);return clone(room);
  },
  async publishRoomCredentials(gameRoomId,gameRoomPassword){
    const data=rooms(),room=data.find(item=>item.status==="active");
    if(!room)throw new Error("No hay una sala programada para publicar sus credenciales.");
    room.gameRoomId=String(gameRoomId||"").trim();
    room.gameRoomPassword=String(gameRoomPassword||"").trim();
    if(!room.gameRoomId||!room.gameRoomPassword)throw new Error("Ingresá el ID y la contraseña.");
    room.credentialsPublished=true;
    room.updatedAt=new Date().toISOString();
    write(KEYS.rooms,data);
    return clone(room);
  },
  async updateRoom(id,input){
    const data=rooms(),room=data.find(item=>item.id===id&&item.status==="active");
    if(!room)throw new Error("No se encontró una sala activa.");
    const scheduleChanged=input.startAt&&new Date(input.startAt).getTime()!==new Date(room.startAt).getTime();
    Object.assign(room,input);
    if(scheduleChanged){
      room.gameRoomId="";
      room.gameRoomPassword="";
      room.credentialsPublished=false;
    }
    room.updatedAt=new Date().toISOString();
    write(KEYS.rooms,data);return clone(room);
  },
  async closeRoom(id){
    const data=rooms(),room=data.find(item=>item.id===id&&item.status==="active");
    if(!room)throw new Error("La sala ya no está activa.");
    if(room.phase!=="processing_payments")throw new Error("Primero finalizá la sala para pasar a procesamiento de pagos.");
    write(KEYS.rooms,data.filter(item=>item.id!==id));
    write(KEYS.registrations,registrations().filter(item=>item.roomId!==id));
    return {...clone(room),status:"closed"};
  },
  async registerForRoom(roomId){
    const profile=read(KEYS.profile,null);
    if(!profileIsComplete(profile))throw new Error("Completá y guardá todos tus datos antes de inscribirte.");
    if(!rooms().some(room=>room.id===roomId&&room.status==="active"))throw new Error("La sala ya no está disponible.");
    const data=registrations();
    const fields=profileFields(profile);
    const existing=data.find(item=>item.roomId===roomId&&item.playerId===fields.playerId);
    if(existing){
      Object.assign(existing,fields,{updatedAt:new Date().toISOString()});
      write(KEYS.registrations,data);
      return {...clone(existing),alreadyRegistered:true};
    }
    if(data.filter(item=>item.roomId===roomId).length>=MAX_PLAYERS)throw new Error("La sala ya completó sus 48 lugares.");
    const registration={id:makeId("registration"),roomId,...fields,registeredAt:new Date().toISOString()};
    data.push(registration);write(KEYS.registrations,data);return clone(registration);
  },
  async isRegistered(roomId,playerId){
    return registrations().some(item=>item.roomId===roomId&&item.playerId===playerId);
  },
  async getRoomRosterPage(roomId,{limit=10,cursor=null}={}){
    const data=registrations().filter(item=>item.roomId===roomId).sort((a,b)=>a.registeredAt.localeCompare(b.registeredAt));
    const total=data.length;
    const parsed=Number.parseInt(cursor??"0",10);
    const offset=Number.isFinite(parsed)?Math.max(0,parsed):0;
    const pageSize=Math.max(1,Math.min(MAX_PLAYERS,Number(limit)||10));
    const items=data.slice(offset,offset+pageSize);
    const nextOffset=offset+items.length;
    return {items:clone(items),total,nextCursor:nextOffset<total?String(nextOffset):null};
  },
  async getAdminRoomRosterPage(roomId,options={}){
    return this.getRoomRosterPage(roomId,options);
  },
  async getRoomRoster(roomId){
    const page=await this.getRoomRosterPage(roomId,{limit:MAX_PLAYERS,cursor:null});
    return page.items;
  }
};
