/**
 * CONTOH PENGGUNAAN getStatusWA di Bot WA
 * =========================================
 * Fitur:
 *  - "getsw"          → tampilkan list status yang update + siapa yang read/belum
 *  - "getsw <id>"     → download + kirim media dari status itu
 *  - Auto track siapa yang read SW bot kamu
 */

const { makeWASocket, useMultiFileAuthState, DisconnectReason } = require("@fr3xtoy/baileys");
const { getStatusWA } = require("@fr3xtoy/baileys"); // sudah di-export
const { Boom } = require("@hapi/boom");

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState("./auth");

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: true,
        // PENTING: jangan set shouldIgnoreJid yang filter status@broadcast
    });

    sock.ev.on("creds.update", saveCreds);

    // ==========================================
    // Init getStatusWA
    // ==========================================
    const swManager = getStatusWA(sock);
    swManager.start(); // mulai track status masuk + viewer

    // ==========================================
    // Handler koneksi
    // ==========================================
    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
        if (connection === "close") {
            const shouldReconnect =
                new Boom(lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === "open") {
            console.log("✅ Bot connected!");
        }
    });

    // ==========================================
    // Handler pesan masuk
    // ==========================================
    sock.ev.on("messages.upsert", async ({ messages }) => {
        for (const msg of messages) {
            if (!msg.message) continue;
            if (msg.key.fromMe) continue;
            if (msg.key.remoteJid === "status@broadcast") continue; // skip status orang di sini

            const jid = msg.key.remoteJid;
            const text =
                msg.message?.conversation ||
                msg.message?.extendedTextMessage?.text ||
                "";

            // ----------------------------------------
            // Command: getsw — tampilkan list status
            // ----------------------------------------
            if (text.toLowerCase() === "getsw") {
                const list = swManager.getList();

                if (list.length === 0) {
                    await sock.sendMessage(jid, { text: "📭 Belum ada status yang masuk." });
                    continue;
                }

                // Format list status
                let reply = `📋 *Status WA yang Masuk* (${list.length})\n\n`;
                list.forEach((s, i) => {
                    const time = new Date(Number(s.timestamp) * 1000).toLocaleString("id-ID");
                    reply += `*${i + 1}.* ${s.sender.split("@")[0]}\n`;
                    reply += `   📌 ID: \`${s.statusId}\`\n`;
                    reply += `   🕐 ${time}\n`;
                    reply += `   📎 ${s.mediaType.toUpperCase()}\n`;
                    reply += `   👁️ Dilihat: ${s.viewerCount} orang\n\n`;
                });

                reply += `_Kirim_ \`getsw <id>\` _untuk download media_`;

                // Kirim sebagai interactive button (jika list <= 3)
                if (list.length <= 3) {
                    const buttons = list
                        .filter((s) => s.hasMedia)
                        .map((s) => ({
                            buttonId: `getsw_${s.statusId}`,
                            buttonText: { displayText: `📥 ${s.sender.split("@")[0]} (${s.mediaType})` },
                            type: 1,
                        }));

                    if (buttons.length > 0) {
                        await sock.sendMessage(jid, {
                            text: reply,
                            buttons,
                            headerType: 1,
                        });
                        continue;
                    }
                }

                await sock.sendMessage(jid, { text: reply });
                continue;
            }

            // ----------------------------------------
            // Command: getsw <statusId> — download media
            // ----------------------------------------
            if (text.toLowerCase().startsWith("getsw ")) {
                const statusId = text.split(" ")[1]?.trim();
                if (!statusId) {
                    await sock.sendMessage(jid, { text: "❌ Format salah. Kirim: getsw <id>" });
                    continue;
                }

                const sw = swManager.getById(statusId);
                if (!sw) {
                    await sock.sendMessage(jid, { text: `❌ Status ID \`${statusId}\` tidak ditemukan.` });
                    continue;
                }

                await sock.sendMessage(jid, { text: "⏳ Downloading media status..." });

                try {
                    const buffer = await swManager.downloadMedia(statusId);
                    const list = swManager.getList();
                    const meta = list.find((s) => s.statusId === statusId);
                    const caption = `📸 Status dari: *${sw.sender.split("@")[0]}*\n👁️ Dilihat ${meta?.viewerCount || 0} orang`;

                    if (meta?.mediaType === "image") {
                        await sock.sendMessage(jid, { image: buffer, caption });
                    } else if (meta?.mediaType === "video") {
                        await sock.sendMessage(jid, { video: buffer, caption });
                    } else if (meta?.mediaType === "audio") {
                        await sock.sendMessage(jid, { audio: buffer, mimetype: "audio/mp4" });
                    }
                } catch (err) {
                    await sock.sendMessage(jid, { text: `❌ Gagal download: ${err.message}` });
                }
                continue;
            }

            // ----------------------------------------
            // Handle button response (klik button getsw)
            // ----------------------------------------
            const buttonId =
                msg.message?.buttonsResponseMessage?.selectedButtonId ||
                msg.message?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;

            if (buttonId?.startsWith("getsw_")) {
                const statusId = buttonId.replace("getsw_", "");
                // redirect ke handler download
                msg.message.conversation = `getsw ${statusId}`;
                // reprocess (simple trick)
                await sock.ev.emit("messages.upsert", { messages: [msg], type: "notify" });
            }
        }
    });

    // ==========================================
    // Log siapa yang baca SW bot (opsional)
    // ==========================================
    sock.ev.on("status.read", ({ viewer, statusId, timestamp }) => {
        console.log(`👁️ ${viewer} baca SW kita | ID: ${statusId}`);
        // bisa kirim notif ke diri sendiri:
        // sock.sendMessage(sock.user.id, { text: `${viewer} baca status kamu!` })
    });
}

startBot();
