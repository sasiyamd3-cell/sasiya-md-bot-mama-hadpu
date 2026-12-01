import { MongoClient } from 'mongodb';
import config from './config.js';

const sessionClient = new MongoClient(config.SESSION_MONGO_URI, { maxPoolSize: 6 });
const settingsClient = new MongoClient(config.SETTINGS_MONGO_URI, { maxPoolSize: 6 });

let sessionConnected = false;
let settingsConnected = false;

export function normalizePhone(raw = '') {
    return String(raw).split('@')[0].split(':')[0].replace(/\D/g, '') || String(raw).trim();
}

export async function getSessionCollection() {
    if (!sessionConnected) {
        await sessionClient.connect();
        sessionConnected = true;
    }
    return sessionClient.db(config.SESSION_DB_NAME).collection(config.SESSION_COLLECTION_NAME);
}

export async function getSettingsCollection() {
    if (!settingsConnected) {
        await settingsClient.connect();
        settingsConnected = true;
    }
    return settingsClient.db(config.SETTINGS_DB_NAME).collection(config.SETTINGS_COLLECTION_NAME);
}

export async function getAppSlotCount(appId = config.APP_ID) {
    try {
        const col = await getSessionCollection();
        const count = await col.countDocuments({ appId });
        return {
            appId,
            count,
            max: config.MAX_SESSIONS_PER_APP,
            available: Math.max(0, config.MAX_SESSIONS_PER_APP - count),
            isFull: count >= config.MAX_SESSIONS_PER_APP
        };
    } catch (err) {
        sessionConnected = false;
        throw err;
    }
}

export async function loadUserSettings(ownerNumber) {
    const ownerKey = normalizePhone(ownerNumber);
    let merged = { ...config.DEFAULT_SETTINGS };

    try {
        const settingsCol = await getSettingsCollection();
        const doc = await settingsCol.findOne({ ownerNumber: ownerKey });
        if (doc?.settings) {
            merged = { ...config.DEFAULT_SETTINGS, ...doc.settings };
        }
    } catch (err) {
        settingsConnected = false;
        console.error('❌ loadUserSettings error:', err.message);
    }

    return merged;
}

export async function updateUserSettings(ownerNumber, patch = {}) {
    const ownerKey = normalizePhone(ownerNumber);
    const current = await loadUserSettings(ownerKey);
    const nextSettings = {
        ...current,
        ...patch,
        panelPassword: current.panelPassword
    };

    try {
        const settingsCol = await getSettingsCollection();
        await settingsCol.updateOne(
            { ownerNumber: ownerKey },
            {
                $set: {
                    ownerNumber: ownerKey,
                    settings: nextSettings,
                    updatedAt: new Date()
                }
            },
            { upsert: true }
        );
    } catch (err) {
        settingsConnected = false;
        console.error('❌ updateUserSettings error:', err.message);
    }

    return nextSettings;
}

export async function purgeSessionAndPassword(ownerNumber) {
    const ownerKey = normalizePhone(ownerNumber);
    if (!ownerKey) return;

    try {
        const col = await getSessionCollection();
        await col.deleteMany({ ownerNumber: { $in: [ownerKey, `+${ownerKey}`] } });
    } catch (err) {
        sessionConnected = false;
        console.error('❌ Session purge error:', err.message);
    }

    try {
        const settingsCol = await getSettingsCollection();
        await settingsCol.updateOne(
            { ownerNumber: ownerKey },
            {
                $unset: { 'settings.panelPassword': '' },
                $set: { updatedAt: new Date() }
            }
        );
        await settingsClient.db('GQueen').collection('PASS').deleteOne({ _id: ownerKey });
    } catch (err) {
        settingsConnected = false;
        console.error('❌ Password purge error:', err.message);
    }
}
