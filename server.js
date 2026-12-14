const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET','POST'] } });
const rooms = new Map();
const PORT = process.env.PORT || 10000;
app.get('/', (_req,res) => res.json({ ok:true, service:'Durak Online room server', version:1 }));
app.get('/health', (_req,res) => res.json({ ok:true, rooms:rooms.size }));
const clean = v => String(v || 'Игрок').replace(/[<>]/g,'').slice(0,24);
const publicRoom = r => ({ code:r.code, host:r.host, maxPlayers:r.maxPlayers, phase:r.phase, players:[...r.players.values()].map(p=>({id:p.id,name:p.name,avatar:p.avatar,ready:p.ready})) });
function emitRoom(r){ io.to(r.code).emit('room:update', publicRoom(r)); }
function removePlayer(socket){
  const code=socket.data.roomCode; if(!code) return;
  const r=rooms.get(code); socket.data.roomCode=null; if(!r) return;
  r.players.delete(socket.id); socket.leave(code);
  if(!r.players.size){rooms.delete(code);return;}
  if(r.host===socket.id) r.host=r.players.keys().next().value;
  emitRoom(r);
}
io.on('connection', socket => {
  socket.on('room:create', payload => {
    removePlayer(socket);
    const max=Math.max(2,Math.min(6,Number(payload?.maxPlayers)||6));
    let code; do { code=crypto.randomBytes(3).toString('hex').slice(0,6).toUpperCase(); } while(rooms.has(code));
    const r={code,host:socket.id,maxPlayers:max,phase:'lobby',settings:payload?.settings||{},players:new Map()};
    r.players.set(socket.id,{id:socket.id,name:clean(payload?.name),avatar:clean(payload?.avatar||'🙂'),ready:false});
    rooms.set(code,r); socket.data.roomCode=code; socket.join(code); emitRoom(r);
  });
  socket.on('room:join', payload => {
    const code=String(payload?.code||'').toUpperCase(),r=rooms.get(code);
    if(!r) return socket.emit('room:error','Комната не найдена');
    if(r.phase!=='lobby') return socket.emit('room:error','Игра уже началась');
    if(r.players.size>=r.maxPlayers) return socket.emit('room:error','В комнате нет свободных мест');
    removePlayer(socket);
    r.players.set(socket.id,{id:socket.id,name:clean(payload?.name),avatar:clean(payload?.avatar||'🙂'),ready:false});
    socket.data.roomCode=code;socket.join(code);emitRoom(r);
  });
  socket.on('room:ready', payload => {
    const r=rooms.get(socket.data.roomCode);if(!r||r.phase!=='lobby')return;
    const p=r.players.get(socket.id);if(!p)return;p.ready=!!payload?.ready;emitRoom(r);
  });
  socket.on('room:start', () => {
    const r=rooms.get(socket.data.roomCode);if(!r||r.host!==socket.id||r.phase!=='lobby')return;
    if(r.players.size<2||![...r.players.values()].every(p=>p.ready))return socket.emit('room:error','Нужно минимум два игрока, и все должны быть готовы');
    r.phase='starting';emitRoom(r);io.to(r.code).emit('room:started');
  });
  socket.on('room:leave',()=>removePlayer(socket));
  socket.on('disconnect',()=>removePlayer(socket));
});
server.listen(PORT,'0.0.0.0',()=>console.log(`Durak room server listening on ${PORT}`));
