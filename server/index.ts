import { loadConfig } from './config/env.js';
import { createDataStore } from './repositories/dataStore.js';
import { LiveGeminiAdapter } from './services/geminiService.js';
import { createGeocodingService } from './services/geocodingService.js';
import { createMediaStorage } from './services/mediaStorage.js';
import { createApp } from './app.js';

const config = loadConfig();
const store = createDataStore(config);
const mediaStorage = createMediaStorage(config, store);
const gemini = new LiveGeminiAdapter(config);
const geocoding = createGeocodingService(config);

const { app } = createApp({ config, store, mediaStorage, gemini, geocoding });

app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `[RETRACE AI] listening on port ${config.port} (storage=${store.backendName}, media=${mediaStorage.backendName}, map=${config.mapProvider}, geminiConfigured=${gemini.isConfigured()})`,
  );
});
