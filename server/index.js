/**
 * Yassu Panju web server.
 *
 *   npm start            -> http://localhost:3000
 *
 * Express serves the website from /public and a tiny JSON API.
 * Socket.IO carries the live game. Phones on the same Wi-Fi can join
 * using the "Network" address printed at startup.
 */

const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { GameServer } = require('./GameServer');
const C = require('../src/engine/constants');

function createApp(options = {}) {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const game = new GameServer(io, options);

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (req, res) => res.json({ ok: true, rooms: game.rooms.roomCount }));

  // Lets the join form check a code before asking for a name.
  app.get('/api/rooms/:code', (req, res) => {
    const room = game.rooms.findRoom(req.params.code); // O(1) hash lookup
    if (!room) return res.status(404).json({ exists: false });
    res.json({
      exists: true,
      code: room.code,
      phase: room.phase,
      players: room.roster.length,
      joinable: room.phase === C.PHASES.LOBBY && room.roster.length < C.MAX_PLAYERS,
      takenAvatars: room.roster.toArray().map((p) => p.avatar),
    });
  });

  // Game config for the frontend (logos, limits) so they are defined once.
  app.get('/api/config', (req, res) => {
    res.json({
      avatars: C.AVATARS,
      chantWords: C.CHANT_WORDS,
      minPlayers: C.MIN_PLAYERS,
      maxPlayers: C.MAX_PLAYERS,
      maxNameLength: C.MAX_NAME_LENGTH,
    });
  });

  return { app, server, io, game };
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createApp();
  server.listen(port, '0.0.0.0', () => {
    console.log('Yassu Panju server running');
    console.log(`  Local:   http://localhost:${port}`);
    for (const ip of lanAddresses()) console.log(`  Network: http://${ip}:${port}   (phones on the same Wi-Fi)`);
  });
}

module.exports = { createApp };
