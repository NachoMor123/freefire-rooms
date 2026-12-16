// Persistencia local de demostración. No sincroniza información entre navegadores.
const KEYS={profile:"sa.demo.profile.v1",rooms:"sa.demo.rooms.v1",registrations:"sa.demo.registrations.v1"};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const makeId=prefix=>prefix+"_"+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
const dateKey=value=>{const d=new Date(value);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const clone=value=>JSON.parse(JSON.stringify(value));
const rooms=()=>read(KEYS.rooms,[]);
const registrations=()=>read(KEYS.registrations,[]);
export const demoRepository={
 mode:"demo",
 async getProfile(){return read(KEYS.profile,null);},
 async saveProfile(profile){const saved={nickname:profile.nickname,playerId:profile.playerId,updatedAt:new Date().toISOString()};write(KEYS.profile,saved);return clone(saved);},
 async getActiveRoom(){return clone(rooms().find(room=>room.status==="active")||null);},
 async listRooms(){return clone(rooms().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));},
 async createRoom(input){const data=rooms();if(data.some(room=>room.status==="active"))throw new Error("Ya existe una sala activa. Cerrala antes de crear otra.");const room={id:makeId("room"),startAt:input.startAt,gameRoomId:input.gameRoomId,gameRoomPassword:input.gameRoomPassword,status:"active",createdAt:new Date().toISOString(),closedAt:null};data.push(room);write(KEYS.rooms,data);return clone(room);},
 async updateRoom(id,input){const data=rooms(),room=data.find(item=>item.id===id&&item.status==="active");if(!room)throw new Error("No se encontró una sala activa.");Object.assign(room,input);write(KEYS.rooms,data);return clone(room);},
 async closeRoom(id){const data=rooms(),room=data.find(item=>item.id===id&&item.status==="active");if(!room)throw new Error("La sala ya no está activa.");room.status="closed";room.closedAt=new Date().toISOString();write(KEYS.rooms,data);return clone(room);},
 async registerForRoom(roomId){const profile=read(KEYS.profile,null);if(!profile)throw new Error("Primero completá tus datos.");if(!rooms().some(room=>room.id===roomId&&room.status==="active"))throw new Error("La sala ya no está disponible.");const data=registrations(),existing=data.find(item=>item.roomId===roomId&&item.playerId===profile.playerId);if(existing)return {...clone(existing),alreadyRegistered:true};if(data.filter(item=>item.roomId===roomId).length>=48)throw new Error("La sala ya completó sus 48 lugares.");const registration={id:makeId("registration"),roomId,nickname:profile.nickname,playerId:profile.playerId,registeredAt:new Date().toISOString()};data.push(registration);write(KEYS.registrations,data);return clone(registration);},
 async getRoomRoster(roomId){return clone(registrations().filter(item=>item.roomId===roomId).sort((a,b)=>a.registeredAt.localeCompare(b.registeredAt)));},
 async getMyParticipations(date,playerId){const roomMap=new Map(rooms().filter(room=>dateKey(room.startAt)===date).map(room=>[room.id,room]));return clone(registrations().filter(item=>item.playerId===playerId&&roomMap.has(item.roomId)).map(item=>({...item,room:roomMap.get(item.roomId)})).sort((a,b)=>a.registeredAt.localeCompare(b.registeredAt)));}
};