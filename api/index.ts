import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config/env.js';
import { createDataStore } from '../server/repositories/dataStore.js';
import { LiveGeminiAdapter } from '../server/services/geminiService.js';
import { createGeocodingService } from '../server/services/geocodingService.js';
import { createMediaStorage } from '../server/services/mediaStorage.js';

const config = loadConfig();
const store = createDataStore(config);
const mediaStorage = createMediaStorage(config, store);
const gemini = new LiveGeminiAdapter(config);
const geocoding = createGeocodingService(config);

const { app } = createApp({ config, store, mediaStorage, gemini, geocoding });

export default app;
