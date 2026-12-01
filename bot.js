import fs from 'fs-extra';
import path, { dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Boom } from '@hapi/boom';
import P from 'pino';
import express from 'express';
import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    getContentType,
    fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import config from './config.js';
import {
    getSessionCollection,
    getAppSlotCount,
    loadUserSettings,
    updateUserSettings,
    purgeSessionAndPassword,
    normalizePhone
} from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const activeSockets = new Map();
const startingOwners = new Set();
const authPaths = new Map();
const commands = new Map();

async function loadCommands() {
    commands.clear();
    const cmdDir = path.join(__dirname, 'commands');
    await fs.ensureDir(cmdDir);

    const files = fs.readdirSync(cmdDir).filter((f) => f.endsWith('.js')).sort();
    for (const file of files) {
        try {
            const href = `${pathToFileURL(path.join(cmdDir, file)).href}?t=${Date.now()}`;
            const mod = await import(href);
            const cmd = mod.default;
            if (!cmd?.pattern || typeof cmd.handler !== 'function') continue;

            const mainName = String(cmd.pattern).toLowerCase().trim();
            commands.set(mainName, cmd);

            if (Array.isArray(cmd.alias)) {
                for (const al of cmd.alias) {
                    const cleanAlias = String(al).toLowerCase().trim();
                    if (cleanAlias) commands.set(cleanAlias, cmd);
                }
            }
            console.log(`✅ Loaded command: ${mainName}`);
        } catch (err) {
            console.error(`❌ Failed loading ${file}:`, err.message);
        }
    }
}

async function handleLogoutCleanup(ownerKey) {
    startingOwners.delete(ownerKey);

    const sock = activeSockets.get(ownerKey);
    activeSockets.delete(ownerKey);
    if (sock?.ws) {
        try { sock.ws.close(); } catch {}
    }

    const folder = authPaths.get(ownerKey) || path.join(__dirname, 'auth_info', ownerKey);
    authPaths.delete(ownerKey);
    await fs.remove(folder).catch(() => {});

    await purgeSessionAndPassword(ownerKey);
    console.log(`🧹 Purged session & password for ${ownerKey}`);
}

async function connectOwnerSocket(ownerKey, folderPath) {
    try {
        const { state, saveCreds } = await useMultiFileAuthState(folderPath);
        const { version } = await fetchLatestBaileysVersion();

        const sock = makeWASocket({
            version,
            auth: state,
            logger: P({ level: 'silent' }),
            printQRInTerminal: false,
            browser: ['Ubuntu', 'Chrome', '22.04.4'],
            syncFullHistory: false,
            markOnlineOnConnect: false
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;

            if (connection === 'open') {
                startingOwners.delete(ownerKey);
                activeSockets.set(ownerKey, sock);
                console.log(`🟢 [${config.APP_ID}] Connected: ${ownerKey}`);
            } else if (connection === 'close') {
                const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
                sock.ev.removeAllListeners();

                if (statusCode === DisconnectReason.loggedOut || statusCode === 403) {
                    await handleLogoutCleanup(ownerKey);
                } else {
                    startingOwners.delete(ownerKey);
                    activeSockets.delete(ownerKey);
                }
            }
        });

        sock.ev.on('messages.upsert', async ({ messages }) => {
            const mek = messages?.[0];
            if (!mek?.message || mek.key?.remoteJid === 'status@broadcast') return;

            const settings = await loadUserSettings(ownerKey);
            const prefix = settings.prefix || '.';
            const msgType = getContentType(mek.message);

            const body =
                (msgType === 'conversation' ? mek.message?.conversation :
                 msgType === 'extendedTextMessage' ? mek.message?.extendedTextMessage?.text :
                 msgType === 'imageMessage' ? mek.message?.imageMessage?.caption :
                 msgType === 'videoMessage' ? mek.message?.videoMessage?.caption : '') || '';

            if (!body.startsWith(prefix)) return;

            const parts = body.slice(prefix.length).trim().split(/\s+/);
            const cmdName = (parts.shift() || '').toLowerCase();
            const cmd = commands.get(cmdName);
            if (!cmd) return;

            const from = mek.key.remoteJid;
            const isGroup = from.endsWith('@g.us');
            const sender = isGroup
                ? (mek.key.participant || '')
                : (mek.key.fromMe ? sock.user?.id : from);
            const senderDigits = normalizePhone(sender);
            const isOwner = Boolean(mek.key?.fromMe || senderDigits === ownerKey);

            if (settings.mode === 'private' && !isOwner) return;

            const context = {
                from,
                sender,
                isGroup,
                args: parts,
                pushname: mek.pushName || settings.name,
                body,
                prefix,
                ownerNumber: ownerKey,
                appId: config.APP_ID,
                isOwner,
                panelPassword: settings.panelPassword || '',
                commandList: [...new Set([...commands.values()].map((c) => c.pattern))],
                updateSettings: (patch) => updateUserSettings(ownerKey, patch)
            };

            try {
                await cmd.handler(sock, mek, context, settings);
            } catch (err) {
                console.error(`❌ Cmd error (${cmdName}) on ${ownerKey}:`, err.message);
            }
        });
    } catch (err) {
        startingOwners.delete(ownerKey);
        console.error(`❌ Socket start error (${ownerKey}):`, err.message);
    }
}

async function syncAppSessions() {
    try {
        const col = await getSessionCollection();
        const docs = await col
            .find({ appId: config.APP_ID })
            .limit(config.MAX_SESSIONS_PER_APP)
            .toArray();

        for (const doc of docs) {
            const ownerKey = normalizePhone(doc?.ownerNumber);
            if (!ownerKey || !doc?.sid) continue;
            if (activeSockets.has(ownerKey) || startingOwners.has(ownerKey)) continue;

            startingOwners.add(ownerKey);
            const folder = path.join(__dirname, 'auth_info', ownerKey);
            await fs.ensureDir(folder);
            await fs.writeFile(
                path.join(folder, 'creds.json'),
                typeof doc.sid === 'string' ? doc.sid : JSON.stringify(doc.sid, null, 2)
            );
            authPaths.set(ownerKey, folder);
            connectOwnerSocket(ownerKey, folder);
        }
    } catch (err) {
        console.error('❌ syncAppSessions error:', err.message);
    }
}

const app = express();
app.set('trust proxy', 1);

app.get('/', async (req, res) => {
    const slot = await getAppSlotCount(config.APP_ID).catch(() => ({
        appId: config.APP_ID,
        count: activeSockets.size,
        max: config.MAX_SESSIONS_PER_APP,
        isFull: activeSockets.size >= config.MAX_SESSIONS_PER_APP
    }));

    res.status(200).json({
        status: 'online',
        bot: 'Miyora MD',
        appId: slot.appId,
        appLabel: config.APP_LABEL,
        activeSockets: activeSockets.size,
        capacity: `${slot.count}/${slot.max}`,
        isFull: slot.isFull
    });
});

app.listen(config.PORT, async () => {
    console.log(`🚀 Miyora MD Heroku Bot [${config.APP_ID}] listening on :${config.PORT}`);
    await loadCommands();
    await syncAppSessions();
    setInterval(syncAppSessions, 2 * 60 * 1000);
});
