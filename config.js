const sessionUri =
    process.env['sasiya-deta'] ||
    process.env.SASIYA_DETA ||
    process.env.SESSION_MONGO_URI ||
    'mongodb+srv://herovimuvimu_db_user:6aKwpHpZM34o2Kf0@cluster0.v4q1fn8.mongodb.net/MAIRADB?retryWrites=true&w=majority';

const settingsUri =
    process.env.SETTINGS_MONGO_URI ||
    'mongodb+srv://herovimuvimu_db_user:jA9fT4wdp231lLGX@cluster0.elwnbbz.mongodb.net/?retryWrites=true&w=majority';

export default {
    PORT: Number(process.env.PORT || 8000),
    APP_ID: process.env.APP_ID || 'app-1',
    APP_LABEL: process.env.APP_LABEL || process.env.APP_ID || 'Miyora-Heroku-01',
    MAX_SESSIONS_PER_APP: Math.max(1, Number(process.env.MAX_SESSIONS_PER_APP || 30)),

    SESSION_MONGO_URI: sessionUri,
    SESSION_DB_NAME: process.env.SESSION_DB_NAME || 'MAIRADB',
    SESSION_COLLECTION_NAME: process.env.SESSION_COLLECTION_NAME || 'sessions',

    SETTINGS_MONGO_URI: settingsUri,
    SETTINGS_DB_NAME: process.env.SETTINGS_DB_NAME || 'MIYORA_SETTINGS',
    SETTINGS_COLLECTION_NAME: process.env.SETTINGS_COLLECTION_NAME || 'miyora_bot_settings',

    DEFAULT_SETTINGS: {
        prefix: process.env.DEFAULT_PREFIX || '.',
        name: process.env.BOT_NAME || '𝐌𝐈𝐘𝐎𝐑𝐀 𝐌𝐃 🌸',
        from: process.env.BOT_REGION || 'ꜱʀɪ ʟᴀɴᴋᴀ',
        mode: 'public',
        footer: process.env.BOT_FOOTER || '𝐌𝐈𝐘𝐎𝐑𝐀 𝐌𝐃 🌸 ᴛᴇᴄʜ',
        antidelete: false,
        antiedit: false,
        panelPassword: ''
    }
};
