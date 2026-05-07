"use strict";
/**
 * getStatusWA - FR3XTOY/BAILEYS PATCH
 * =====================================
 * Track siapa yang update Status WA, siapa yang read/belum read,
 * dan download media dari status.
 *
 * CARA PAKAI di bot kamu:
 * -------------------------
 * const { getStatusWA } = require('./getStatusWA');
 * const swManager = getStatusWA(sock);
 *
 * // Otomatis track semua status masuk & viewer
 * swManager.start();
 *
 * // Ambil list semua status yang ada
 * const list = swManager.getList();
 *
 * // Download media status by statusId
 * const buffer = await swManager.downloadMedia(statusId);
 *
 * // Command handler contoh:
 * // user kirim "getsw" → bot balas list status + button
 * // user pilih → bot download + kirim media
 */

const { downloadMediaMessage } = require("@fr3xtoy/baileys");

/**
 * In-memory store untuk status WA
 * key: statusId (msg.key.id)
 * value: { sender, timestamp, message, viewers: Set<jid> }
 */
const statusStore = new Map();

/**
 * Inisialisasi getStatusWA
 * @param {object} sock - instance makeWASocket
 */
function getStatusWA(sock) {

    /** Mulai listen event status masuk + read */
    function start() {
        // 1. Tangkap status WA baru masuk
        sock.ev.on("messages.upsert", ({ messages, type }) => {
            for (const msg of messages) {
                if (msg.key.remoteJid !== "status@broadcast") continue;
                if (msg.key.fromMe) continue; // skip status kita sendiri

                const statusId = msg.key.id;
                const sender = msg.key.participant || msg.participant || msg.key.remoteJid;

                if (!statusStore.has(statusId)) {
                    statusStore.set(statusId, {
                        statusId,
                        sender,
                        timestamp: msg.messageTimestamp,
                        message: msg.message,
                        viewers: new Set(),    // yang sudah read
                        notRead: new Set(),    // belum read (opsional tracking)
                    });
                    console.log(`[SW] Status baru dari ${sender} | ID: ${statusId}`);
                }

                // Auto-read agar receipt terkirim balik ke sender
                // (wajib agar status.read event muncul di sisi sender)
                sock.readMessages([msg.key]).catch(() => {});
            }
        });

        // 2. Tangkap siapa yang read Status WA bot
        // Event ini di-emit dari patch messages-recv.js
        sock.ev.on("status.read", ({ viewer, statusId, timestamp }) => {
            if (statusStore.has(statusId)) {
                statusStore.get(statusId).viewers.add(viewer);
                console.log(`[SW] ${viewer} baca status ${statusId} @ ${new Date(timestamp * 1000).toLocaleString()}`);
            } else {
                // Status belum ada di store (mungkin status kita sendiri)
                statusStore.set(statusId, {
                    statusId,
                    sender: "me",
                    timestamp,
                    message: null,
                    viewers: new Set([viewer]),
                    notRead: new Set(),
                });
                console.log(`[SW] ${viewer} baca status kita | ID: ${statusId}`);
            }
        });

        console.log("[SW] getStatusWA aktif ✅");
    }

    /**
     * Ambil semua status yang tersimpan sebagai array
     * @returns {Array} list status
     */
    function getList() {
        return Array.from(statusStore.values()).map((s) => ({
            statusId: s.statusId,
            sender: s.sender,
            timestamp: s.timestamp,
            hasMedia: !!(
                s.message?.imageMessage ||
                s.message?.videoMessage ||
                s.message?.audioMessage
            ),
            mediaType: s.message?.imageMessage
                ? "image"
                : s.message?.videoMessage
                ? "video"
                : s.message?.audioMessage
                ? "audio"
                : "text",
            viewers: Array.from(s.viewers),
            viewerCount: s.viewers.size,
        }));
    }

    /**
     * Ambil detail 1 status by ID
     * @param {string} statusId
     */
    function getById(statusId) {
        return statusStore.get(statusId) || null;
    }

    /**
     * Download media dari status WA
     * @param {string} statusId - ID dari status yang mau di-download
     * @returns {Buffer|null} buffer media, atau null kalau bukan media
     */
    async function downloadMedia(statusId) {
        const sw = statusStore.get(statusId);
        if (!sw || !sw.message) {
            throw new Error(`Status ${statusId} tidak ditemukan atau tidak punya message`);
        }

        const mediaMsg =
            sw.message.imageMessage ||
            sw.message.videoMessage ||
            sw.message.audioMessage ||
            null;

        if (!mediaMsg) {
            throw new Error(`Status ${statusId} bukan media (text only)`);
        }

        // Buat ulang WebMessageInfo untuk downloadMediaMessage
        const fakeMsg = {
            key: {
                remoteJid: "status@broadcast",
                id: statusId,
                participant: sw.sender,
            },
            message: sw.message,
        };

        const buffer = await downloadMediaMessage(fakeMsg, "buffer", {});
        return buffer;
    }

    /**
     * Hapus status dari store (opsional, untuk cleanup)
     * @param {string} statusId
     */
    function remove(statusId) {
        statusStore.delete(statusId);
    }

    /** Clear semua status dari store */
    function clearAll() {
        statusStore.clear();
    }

    return { start, getList, getById, downloadMedia, remove, clearAll };
}

module.exports = { getStatusWA };
