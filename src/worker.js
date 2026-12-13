export class Room {
  constructor(state, env) { this.state=state; this.env=env; this.clients=new Map(); this.room=null; }
  async fetch(request) {
    const url=new URL(request.url);
    if(url.pathname==="/connect" && request.headers.get("Upgrade")==="websocket") {
      const pair=new WebSocketPair(); const [client,server]=Object.values(pair); server.accept();
      const id=url.searchParams.get("playerId"); const player=this.room?.players.find(p=>p.id===id);
      if(!player){server.send(JSON.stringify({type:"error",message:"اللاعب غير موجود بالغرفة"}));server.close();return new Response(null,{status:101,webSocket:client});}
      this.clients.set(id,server);
      server.addEventListener("message",e=>this.onMessage(id,e.data));
      server.addEventListener("close",()=>this.onClose(id)); server.addEventListener("error",()=>this.onClose(id));
      server.send(JSON.stringify({type:"room",players:this.room.players,maxPlayers:this.room.maxPlayers,started:this.room.started}));
      this.broadcast({type:"player_joined",players:this.room.players});
      return new Response(null,{status:101,webSocket:client});
    }
    if(url.pathname==="/create"&&request.method==="POST"){const b=await request.json();if(this.room)return Response.json({error:"الغرفة موجودة بالفعل"},{status:409});this.room={code:b.code,maxPlayers:b.maxPlayers,players:[b.player],started:false,hostId:b.player.id};await this.state.storage.put("room",this.room);return Response.json({ok:true})}
    if(url.pathname==="/join"&&request.method==="POST"){const b=await request.json();if(!this.room)return Response.json({error:"الغرفة غير موجودة"},{status:404});if(this.room.started)return Response.json({error:"المباراة بدأت بالفعل"},{status:409});if(this.room.players.length>=this.room.maxPlayers)return Response.json({error:"الغرفة مكتملة"},{status:409});this.room.players.push(b.player);await this.state.storage.put("room",this.room);this.broadcast({type:"player_joined",players:this.room.players});return Response.json({ok:true})}
    return new Response("Not found",{status:404});
  }
  async onMessage(id,raw){let m;try{m=JSON.parse(raw)}catch{return}if(!this.room)return;
    if(m.type==="start"&&id===this.room.hostId&&this.room.players.length>=2){this.room.started=true;await this.state.storage.put("room",this.room);this.broadcast({type:"start",players:this.room.players});return}
    if(m.type==="input"){const host=this.clients.get(this.room.hostId);if(host&&id!==this.room.hostId)host.send(JSON.stringify({type:"input",playerId:id,input:m.input}));else if(id===this.room.hostId)host?.send(JSON.stringify({type:"input",playerId:id,input:m.input}));return}
    if(m.type==="snapshot"&&id===this.room.hostId){this.broadcast({type:"snapshot",state:m.state},id)}
  }
  async onClose(id){this.clients.delete(id);if(!this.room)return;this.room.players=this.room.players.filter(p=>p.id!==id);if(id===this.room.hostId&&this.room.players.length){this.room.hostId=this.room.players[0].id;this.clients.get(this.room.hostId)?.send(JSON.stringify({type:"host",playerId:this.room.hostId}))}if(!this.room.players.length){await this.state.storage.delete("room");this.room=null;return}await this.state.storage.put("room",this.room);this.broadcast({type:"player_left",players:this.room.players})}
  broadcast(m,except){const data=JSON.stringify(m);for(const [id,ws] of this.clients){if(id!==except){try{ws.send(data)}catch{}}}}
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname.startsWith("/api/room/")){
   const parts=url.pathname.split("/");const code=(parts[3]||"").toUpperCase();if(!/^[A-Z0-9]{5}$/.test(code))return Response.json({error:"رمز الغرفة غير صحيح"},{status:400});
   const id=env.ROOMS.idFromName(code),stub=env.ROOMS.get(id);
   if(parts[4]==="ws"){const u=new URL(request.url);u.pathname="/connect";return stub.fetch(new Request(u,request))}
   return stub.fetch(new Request("https://room/"+(parts[4]||""),request));
  }
  if(url.pathname==="/api/room/create"&&request.method==="POST"){
   const b=await request.json(),code=Math.random().toString(36).slice(2,7).toUpperCase(),playerId=crypto.randomUUID();
   if(!b.name||![2,3,4].includes(b.maxPlayers))return Response.json({error:"بيانات الغرفة غير مكتملة"},{status:400});
   const id=env.ROOMS.idFromName(code),stub=env.ROOMS.get(id);
   const r=await stub.fetch("https://room/create",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code,maxPlayers:b.maxPlayers,player:{id:playerId,name:b.name,mode:b.mode||"direct"}})});
   if(!r.ok)return r;return Response.json({code,playerId});
  }
  if(url.pathname==="/api/room/join"&&request.method==="POST"){
   const b=await request.json(),code=String(b.code||"").toUpperCase(),playerId=crypto.randomUUID();
   if(!/^[A-Z0-9]{5}$/.test(code)||!b.name)return Response.json({error:"تحقق من رمز الغرفة والاسم"},{status:400});
   const id=env.ROOMS.idFromName(code),stub=env.ROOMS.get(id);
   const r=await stub.fetch("https://room/join",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({player:{id:playerId,name:b.name,mode:b.mode||"direct"}})});
   if(!r.ok)return r;return Response.json({code,playerId});
  }
  return env.ASSETS.fetch(request);
 }
};