import { defineConfig } from 'vite';
import { GameServer } from './server/gameServer.js';

function onlineMultiplayerDevServer() {
  return {
    name: 'dusk-online-multiplayer',
    configureServer(server) {
      if (!server.httpServer) return;
      const game = new GameServer(server.httpServer, { allowOtherUpgrades: true });
      server.httpServer.on('close', () => game.close());
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [onlineMultiplayerDevServer()],
  server: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: true },
  preview: { host: '0.0.0.0', port: 4173, strictPort: true, allowedHosts: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 1600 },
});
