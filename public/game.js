const $ = id => document.getElementById(id);
let socket=null, roomCode="", myId="", isHost=false, roomMax=2, players=[], game=null, sceneRef=null, started=false, mode="direct";
let inputState={x:0,y:0}, latestInputs={}, soloMode=false;
const palette=[0x50c9f5,0xff8b78,0x9b91ff,0x5ed6ad];
function setStatus(t){$("lobbyStatus").textContent=t}
function show(id){["lobby","waiting","game"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
async function api(path,body){const r=await fetch("/api/room/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(j.error||"تعذر الاتصال");return j}
function send(data){if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data))}
function connect(code,id,host){roomCode=code;myId=id;isHost=host;socket=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/api/room/"+code+"/ws?playerId="+encodeURIComponent(id));socket.onmessage=e=>handleMessage(JSON.parse(e.data));socket.onclose=()=>{if(!started)$("waitingStatus").textContent="انقطع الاتصال بالغرفة"};socket.onerror=()=>{if(!started)$("waitingStatus").textContent="مشكلة في الاتصال"}}
function handleMessage(m){
 if(m.type==="room"){players=m.players||[];roomMax=m.maxPlayers;renderPlayers();if(m.started)startGame()}
 if(m.type==="player_joined"||m.type==="player_left"){players=m.players||players;renderPlayers()}
 if(m.type==="start"){players=m.players||players;startGame()}
 if(m.type==="input"&&isHost)latestInputs[m.playerId]=m.input;
 if(m.type==="snapshot"&&!isHost&&sceneRef)sceneRef.applySnapshot(m.state);
 if(m.type==="host")isHost=m.playerId===myId;
 if(m.type==="error")$("waitingStatus").textContent=m.message||"حدث خطأ";
}
function renderPlayers(){
 $("playerList").innerHTML=players.map(p=>"● "+escapeHtml(p.name)+(p.id===myId?" (أنت)":"")).join("<br>");
 $("waitingStatus").textContent=players.length+" / "+roomMax+" لاعبين";
 $("startBtn").disabled=!isHost||players.length<2;
 $("startBtn").style.opacity=$("startBtn").disabled?".45":"1";
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("createBtn").onclick=async()=>{try{setStatus("جاري إنشاء الغرفة...");soloMode=false;mode=$("controlMode").value;const r=await api("create",{name:$("playerName").value.trim()||"لاعب",maxPlayers:+$("maxPlayers").value,mode});connect(r.code,r.playerId,true);$("roomCodeBig").textContent=r.code;show("waiting")}catch(e){setStatus(e.message)}};
$("soloBtn").onclick=()=>{soloMode=true;socket=null;myId="local-human";isHost=true;roomCode="تدريب";mode=$("controlMode").value;players=[{id:myId,name:$("playerName").value.trim()||"أنت",mode},{id:"local-ai",name:"الذكاء الاصطناعي",mode:"direct"}];latestInputs={};startGame()};
$("joinBtn").onclick=async()=>{try{setStatus("جاري الدخول...");mode=$("controlMode").value;const r=await api("join",{code:$("roomCode").value.trim().toUpperCase(),name:$("playerName").value.trim()||"لاعب",mode});connect(r.code,r.playerId,false);$("roomCodeBig").textContent=r.code;show("waiting")}catch(e){setStatus(e.message)}};
$("startBtn").onclick=()=>send({type:"start"});
$("leaveBtn").onclick=leaveRoom;
$("exitGame").onclick=leaveRoom;
function leaveRoom(){if(socket)socket.close();socket=null;if(game){game.destroy(true);game=null;sceneRef=null}started=false;soloMode=false;latestInputs={};inputState={x:0,y:0};show("lobby")}
function startGame(){if(started)return;started=true;show("game");$("gameRoom").textContent="غرفة "+roomCode;mode=players.find(p=>p.id===myId)?.mode||mode;game=new Phaser.Game({type:Phaser.AUTO,parent:"gameCanvas",backgroundColor:"#091827",scale:{mode:Phaser.Scale.RESIZE,width:900,height:700},physics:{default:"matter",matter:{gravity:{x:0,y:0},debug:false,enableSleep:false,positionIterations:8,velocityIterations:8,constraintIterations:4}},scene:[Taqbee3Scene]})}
class Taqbee3Scene extends Phaser.Scene{
 constructor(){super("match")}
 create(){
  sceneRef=this;this.n=players.length;this.scores=players.map(()=>0);this.lastTouch=-1;this.lastBroadcast=0;this.lastInputSend=0;this.lastTick=0;this.dragAim=null;
  this.cx=this.scale.width/2;this.cy=this.scale.height/2;this.radius=Math.min(this.scale.width,this.scale.height)*.405;
  this.graphics=this.add.graphics();this.aimLine=this.add.graphics();this.buildArena();this.buildBodies();this.bindControls();
  this.matter.world.on("collisionstart",e=>this.onCollision(e));
  this.scale.on("resize",size=>{if(!this.startedResize){this.startedResize=true;this.scene.restart()}});
  $("gameHint").textContent=(soloMode?"تلعب ضد الذكاء الاصطناعي · ":"")+(mode==="direct"?"حرّك العصا لتوجيه حجرك":"اسحب حجرك للخلف ثم اتركه للتسديد");
  $("joystick").style.display=mode==="direct"?"grid":"none";
  this.events.once("shutdown",()=>{sceneRef=null});
 }
 buildArena(){
  const sides=this.n===2?4:this.n,pts=[];
  for(let i=0;i<sides;i++){const a=-Math.PI/2+(Math.PI*2*i/sides);pts.push({x:this.cx+Math.cos(a)*this.radius,y:this.cy+Math.sin(a)*this.radius})}
  this.goals=[];this.walls=[];const goalSideIndices=this.n===2?[0,2]:pts.map((_,i)=>i);
  const sideLength=2*this.radius*Math.sin(Math.PI/sides),gap=Math.min(112,sideLength*.43);
  for(let i=0;i<sides;i++){
   const p=pts[i],q=pts[(i+1)%sides],dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy),ang=Math.atan2(dy,dx),tx=dx/len,ty=dy/len;
   const hasGoal=goalSideIndices.includes(i),half=hasGoal?gap/2:0;
   const addWall=(a,b)=>{if(b-a<4)return;this.matter.add.rectangle(p.x+tx*(a+b)/2,p.y+ty*(a+b)/2,b-a,12,{isStatic:true,angle:ang,label:"wall",friction:.02,restitution:.88})};
   addWall(0,len/2-half);addWall(len/2+half,len);
   if(hasGoal){const owner=goalSideIndices.indexOf(i),mx=(p.x+q.x)/2,my=(p.y+q.y)/2,nx=mx-this.cx,ny=my-this.cy,nl=Math.hypot(nx,ny);this.goals.push({x:mx,y:my,nx:nx/nl,ny:ny/nl,tx,ty,width:gap,owner});this.matter.add.rectangle(mx,my,gap,6,{isStatic:true,angle:ang,label:"goal_guard",collisionFilter:{category:4,mask:2}})}
  }
  const inset=(amount)=>pts.map(p=>({x:this.cx+(p.x-this.cx)*(this.radius-amount)/this.radius,y:this.cy+(p.y-this.cy)*(this.radius-amount)/this.radius}));
  const g=this.graphics,outer=inset(-18),rim=inset(-8),field=inset(0),inner=inset(15);
  g.clear();
  // Floating shadow and sculpted outer chassis.
  g.fillStyle(0x020812,.52);g.fillPoints(outer.map(p=>({x:p.x+3,y:p.y+13})),true);
  g.fillStyle(0x07111f,1);g.fillPoints(outer,true);
  g.lineStyle(3,0x38536d,1);g.strokePoints(outer,true);
  g.fillStyle(0x1d344b,1);g.fillPoints(rim,true);
  g.lineStyle(2,0x7895ad,.72);g.strokePoints(rim,true);
  g.fillStyle(0x0a1b2b,1);g.fillPoints(field,true);
  g.fillStyle(0x10283d,1);g.fillPoints(inner,true);
  g.lineStyle(2,0x50c9f5,.72);g.strokePoints(field,true);
  g.lineStyle(1,0xa8dfff,.22);g.strokePoints(inner,true);
  // Subtle inset playing surface and precision markings.
  g.lineStyle(1,0xb9eaff,.13);g.strokeCircle(this.cx,this.cy,this.radius*.34);
  g.lineStyle(1,0xb9eaff,.09);g.strokeCircle(this.cx,this.cy,this.radius*.68);
  g.lineStyle(1,0xffffff,.07);g.lineBetween(this.cx-this.radius*.68,this.cy,this.cx+this.radius*.68,this.cy);
  g.lineStyle(1,0x8bdfff,.16);g.strokeCircle(this.cx,this.cy,23);
  g.fillStyle(0x50c9f5,.85);g.fillCircle(this.cx,this.cy,3);
  // Player lanes and goal bays.
  this.goals.forEach((goal,i)=>{
   const ax=goal.x-goal.tx*goal.width/2,ay=goal.y-goal.ty*goal.width/2,bx=goal.x+goal.tx*goal.width/2,by=goal.y+goal.ty*goal.width/2;
   g.lineStyle(25,0x020914,.52);g.lineBetween(ax,ay,bx,by);
   g.lineStyle(19,palette[i],.13);g.lineBetween(ax,ay,bx,by);
   g.lineStyle(7,palette[i],.95);g.lineBetween(ax,ay,bx,by);
   g.lineStyle(2,0xffffff,.5);g.lineBetween(ax,ay,bx,by);
   g.fillStyle(palette[i],.12);g.fillCircle(goal.x,goal.y,goal.width*.42);
   g.lineStyle(1,palette[i],.42);g.strokeCircle(goal.x,goal.y,goal.width*.42);
  });
 }
 buildBodies(){
  this.pucks=[];
  for(let i=0;i<this.n;i++){
   const a=-Math.PI/2+(Math.PI*2*i/this.n),x=this.cx+Math.cos(a)*this.radius*.67,y=this.cy+Math.sin(a)*this.radius*.67;
   const body=this.matter.add.circle(x,y,20,{label:"puck:"+i,friction:.015,frictionAir:.026,restitution:.86,density:.006,collisionFilter:{category:2,mask:0xFFFFFFFF}});
   this.pucks.push({body,player:players[i],index:i,angle:Math.atan2(this.cy-y,this.cx-x),gfx:this.add.graphics()});
  }
  this.ball=this.matter.add.circle(this.cx,this.cy,13,{label:"ball",friction:.01,frictionAir:.014,restitution:.94,density:.002,collisionFilter:{category:1,mask:0xFFFFFFFF}});
  this.ballGfx=this.add.graphics();this.drawBodies();this.updateScore();
 }
 bindControls(){
  const joy=$("joystick"),stick=$("stick");let active=false;
  const move=e=>{if(!active)return;const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const max=29,d=Math.hypot(dx,dy);if(d>max){dx=dx/d*max;dy=dy/d*max}stick.style.transform=`translate(${dx}px,${dy}px)`;inputState={x:dx/max,y:dy/max}};
  joy.onpointerdown=e=>{active=true;joy.setPointerCapture(e.pointerId);move(e)};
  joy.onpointermove=move;
  const stop=()=>{active=false;inputState={x:0,y:0};stick.style.transform="translate(0,0)"};
  joy.onpointerup=stop;joy.onpointercancel=stop;
  this.input.on("pointerdown",p=>{if(mode!=="flick")return;const own=this.pucks.find(x=>x.player.id===myId);if(!own)return;if(Phaser.Math.Distance.Between(p.x,p.y,own.body.position.x,own.body.position.y)<55)this.dragAim={puck:own,x:p.x,y:p.y}});
  this.input.on("pointermove",p=>{if(this.dragAim){this.dragAim.x=p.x;this.dragAim.y=p.y}});
  this.input.on("pointerup",p=>{if(!this.dragAim)return;const b=this.dragAim.puck.body.position;const dx=b.x-p.x,dy=b.y-p.y,mag=Math.min(260,Math.hypot(dx,dy));if(mag>8){const shot={shot:{x:dx,y:dy}};if(soloMode)latestInputs[myId]=shot;else send({type:"input",input:shot})}this.dragAim=null});
 }
 update(){
  if(!this.pucks)return;
  if(isHost){
   players.forEach((p,i)=>{const puck=this.pucks[i];if(!puck)return;
    const input=soloMode?(i===0?(mode==="direct"?inputState:(latestInputs[myId]||{})):this.getAIInput(i)):(p.id===myId&&mode==="direct"?inputState:(latestInputs[p.id]||{}));
    if(input.shot){const v=input.shot,d=Math.hypot(v.x,v.y)||1,mag=Math.min(260,d),speed=Math.min(11,mag*.035);this.matter.body.setVelocity(puck.body,{x:puck.body.velocity.x+v.x/d*speed,y:puck.body.velocity.y+v.y/d*speed});if(p.id===myId||soloMode)latestInputs[p.id]={}}
    else {const maxSpeed=Number.isFinite(input.speed)?input.speed:4.5,tx=(input.x||0)*maxSpeed,ty=(input.y||0)*maxSpeed;this.matter.body.setVelocity(puck.body,{x:puck.body.velocity.x+(tx-puck.body.velocity.x)*.105,y:puck.body.velocity.y+(ty-puck.body.velocity.y)*.105});if(input.x||input.y)puck.angle=Math.atan2(input.y,input.x)}
   });
   this.checkGoals();const now=performance.now();if(now-this.lastBroadcast>50){this.lastBroadcast=now;send({type:"snapshot",state:this.snapshot()})}
  }else{const now=performance.now();if(now-this.lastInputSend>40){this.lastInputSend=now;send({type:"input",input:mode==="direct"?inputState:{}})}}
  this.drawBodies();this.drawAim();
 }
 getAIInput(index){
  const puck=this.pucks[index]?.body,ball=this.ball,opponentGoal=this.goals?.[0],ownGoal=this.goals?.[1];
  if(!puck||!ball||!opponentGoal||!ownGoal)return{x:0,y:0,speed:0};
  const bp=ball.position,bv=ball.velocity,pp=puck.position;
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const ownDistance=distance(bp,ownGoal);
  let target;
  // إذا اقتربت الكرة من مرمى الذكاء، يقطع الطريق ويحاول إبعادها.
  if(ownDistance<this.radius*.48){
   const gx=bp.x-ownGoal.x,gy=bp.y-ownGoal.y,gl=Math.hypot(gx,gy)||1;
   target={x:ownGoal.x+gx/gl*Math.max(34,ownDistance*.62),y:ownGoal.y+gy/gl*Math.max(34,ownDistance*.62)};
  }else{
   // توقع موقع الكرة القادم بدل مطاردة موقعها الحالي.
   const lead=clamp(distance(pp,bp)/260,.16,.52);
   const predicted={x:bp.x+bv.x*lead,y:bp.y+bv.y*lead};
   // اصطف خلف الكرة حتى يدفعها باتجاه مرمى الخصم.
   const gx=predicted.x-opponentGoal.x,gy=predicted.y-opponentGoal.y,gl=Math.hypot(gx,gy)||1;
   target={x:predicted.x+gx/gl*49,y:predicted.y+gy/gl*49};
  }
  let dx=target.x-pp.x,dy=target.y-pp.y,d=Math.hypot(dx,dy);
  if(d<7)return{x:0,y:0,speed:0};
  // سرعة متدرجة: يقترب بهدوء ثم يسرّع عند الحاجة.
  const speed=clamp(d*.075,1.35,5.8);
  return{x:dx/d,y:dy/d,speed};
 }
 drawBodies(){
  this.pucks.forEach(p=>{
   const b=p.body,g=p.gfx,x=b.position.x,y=b.position.y,c=palette[p.index],angle=p.angle;
   g.clear();
   // Soft contact shadow, metallic lower shell and luminous team-colored cap.
   g.fillStyle(0x020812,.42);g.fillEllipse(x+2,y+8,52,29);
   g.fillStyle(0x030b15,1);g.fillCircle(x,y+2,23);
   g.fillStyle(0x71869a,1);g.fillCircle(x,y,21);
   g.fillStyle(0x14283b,1);g.fillCircle(x,y-1,19.5);
   g.fillStyle(c,1);g.fillCircle(x,y-2,17.5);
   g.fillStyle(0xffffff,.18);g.fillEllipse(x-5,y-9,20,8);
   g.lineStyle(1.5,0xffffff,.8);g.strokeCircle(x,y-2,17.5);
   g.lineStyle(2,0x061522,.7);g.strokeCircle(x,y-2,13);
   g.lineStyle(3,0x102337,.95);g.lineBetween(x,y-2,x+Math.cos(angle)*11,y-2+Math.sin(angle)*11);
   g.fillStyle(0xf5fbff,1);g.fillCircle(x+Math.cos(angle)*11,y-2+Math.sin(angle)*11,2.5);
  });
  const x=this.ball.position.x,y=this.ball.position.y,g=this.ballGfx;g.clear();
  g.fillStyle(0x020812,.48);g.fillEllipse(x+2,y+6,33,18);
  g.fillStyle(0x536b80,1);g.fillCircle(x,y+1,15);
  g.fillStyle(0xf5fbff,1);g.fillCircle(x,y-1,13);
  g.lineStyle(1.5,0x9bb8cc,1);g.strokeCircle(x,y-1,13);
  g.fillStyle(0xd6e9f5,1);g.fillTriangle(x-4,y-5,x+4,y-5,x,y+3);
  g.fillStyle(0xffffff,.9);g.fillCircle(x-4,y-6,3);
 }
 drawAim(){this.aimLine.clear();if(this.dragAim){const b=this.dragAim.puck.body.position;this.aimLine.lineStyle(4,0xd9ff63,.9);this.aimLine.lineBetween(b.x,b.y,this.dragAim.x,this.dragAim.y)}}
 onCollision(e){if(!isHost)return;e.pairs.forEach(pair=>{const labels=[pair.bodyA.label,pair.bodyB.label];if(labels.includes("ball")){const puck=labels.find(x=>x.startsWith("puck:"));if(puck)this.lastTouch=Number(puck.split(":")[1])}})}
 checkGoals(){
  const b=this.ball.position;
  this.goals.forEach(g=>{const dx=b.x-g.x,dy=b.y-g.y,out=dx*g.nx+dy*g.ny,along=dx*g.tx+dy*g.ty;if(out>3&&out<110&&Math.abs(along)<g.width/2-10){if(this.lastTouch>=0&&this.lastTouch!==g.owner)this.scores[this.lastTouch]++;this.resetPositions()}});
 }
 resetPositions(){this.matter.body.setPosition(this.ball,{x:this.cx,y:this.cy});this.matter.body.setVelocity(this.ball,{x:0,y:0});this.pucks.forEach((p,i)=>{const a=-Math.PI/2+(Math.PI*2*i/this.n);this.matter.body.setPosition(p.body,{x:this.cx+Math.cos(a)*this.radius*.67,y:this.cy+Math.sin(a)*this.radius*.67});this.matter.body.setVelocity(p.body,{x:0,y:0})});this.lastTouch=-1;this.updateScore()}
 snapshot(){return{pucks:this.pucks.map(p=>({x:p.body.position.x,y:p.body.position.y,vx:p.body.velocity.x,vy:p.body.velocity.y,angle:p.angle})),ball:{x:this.ball.position.x,y:this.ball.position.y,vx:this.ball.velocity.x,vy:this.ball.velocity.y},scores:this.scores}}
 applySnapshot(s){if(!s||!this.pucks)return;s.pucks.forEach((v,i)=>{const b=this.pucks[i]?.body;if(b){this.matter.body.setPosition(b,{x:v.x,y:v.y});this.matter.body.setVelocity(b,{x:v.vx,y:v.vy});this.pucks[i].angle=v.angle}});if(s.ball){this.matter.body.setPosition(this.ball,{x:s.ball.x,y:s.ball.y});this.matter.body.setVelocity(this.ball,{x:s.ball.vx,y:s.ball.vy})}this.scores=s.scores||this.scores;this.updateScore()}
 updateScore(){$("scoreboard").innerHTML=this.scores.map((s,i)=>'<span style="color:#'+palette[i].toString(16)+'">'+escapeHtml(players[i]?.name||"")+' '+s+'</span>').join("")}
}
