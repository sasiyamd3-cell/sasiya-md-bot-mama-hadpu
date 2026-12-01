export default {
    pattern: 'alive',
    alias: ['bot', 'status'],
    desc: 'Check bot status',
    category: 'main',
    handler: async (conn, mek, context, settings) => {
        await conn.sendMessage(
            context.from,
            {
                text:
                    `🌸 *${settings.name} IS ALIVE*\n\n` +
                    `• *User :* ${context.pushname}\n` +
                    `• *Node :* \`${context.appId}\`\n` +
                    `• *Prefix :* \`${settings.prefix}\`\n` +
                    `• *Mode :* \`${settings.mode}\`\n\n` +
                    `✨ *Powered by* *${settings.footer}*`
            },
            { quoted: mek }
        );
    }
};
