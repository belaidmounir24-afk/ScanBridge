import 'dotenv/config';
import {createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual} from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, WebSocket} from 'ws';
import type {
  ClientMessage,
  CurrencyCode,
  DeviceRole,
  Product,
  RoomState,
  SaleRecord,
  ScanEvent,
  ServerMessage,
} from './src/types.ts';
import {buildOfflineCaisseHtml} from './offlineCaisse.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  role: DeviceRole;
}

const DEFAULT_PRODUCTS: Product[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    ref: 'produit_id_unique',
    barcode: '6130184003741',
    name: 'Lait',
    category: 'Frais',
    price: 120,
    stock: 20,
    dateAdded: '2026-12-18',
    expiryDate: '2026-12-30',
    status: 'en_stock',
  },
  {id: '00000000-0000-4000-8000-000000000002', barcode: '6130001001012', name: 'Eau Minérale Ifri 1.5L', category: 'Boissons', price: 45, stock: 120, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000003', barcode: '6130001001029', name: 'Café Moulu Arabica 250g', category: 'Épicerie', price: 380, stock: 42, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000004', barcode: '6130001001036', name: 'Huile d’Olive Vierge 1L', category: 'Épicerie', price: 1150, stock: 28, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000005', barcode: '6130001001043', name: 'Lait Demi-Écrémé 1L', category: 'Frais', price: 115, stock: 64, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000006', barcode: '6130001001050', name: 'Chocolat Noir 70% 100g', category: 'Confiserie', price: 240, stock: 55, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000007', barcode: '6130001001067', name: 'Cahier Grand Format 192p', category: 'Papeterie', price: 290, stock: 85, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000008', barcode: '6130001001074', name: 'Câble USB-C Charge Rapide', category: 'Accessoires', price: 850, stock: 19, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000009', barcode: '6130001001081', name: 'Gel Hydroalcoolique 250ml', category: 'Hygiène', price: 320, stock: 34, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000010', barcode: '6130001001098', name: 'Jus d’Orange Pur 1L', category: 'Boissons', price: 210, stock: 48, status: 'en_stock'},
  {id: '00000000-0000-4000-8000-000000000011', barcode: '6130001001104', name: 'Biscuits Sablés Beurre', category: 'Confiserie', price: 160, stock: 73, status: 'en_stock'},
  {
    id: '00000000-0000-4000-8000-000000000012',
    ref: 'produit_001',
    barcode: '6132004000015',
    name: 'Lait Entier 1L',
    category: 'Frais',
    price: 1.5,
    stock: 24,
    status: 'en_stock',
  },
];

const rooms = new Map<string, RoomState>();
const roomClients = new Map<string, Set<ConnectedClient>>();
const seenScanIds = new Map<string, Set<string>>();

const SHORT_CODE_ALIASES: Record<string, string> = {
  '6130': '6130184003741',
  '6132': '6130001001029',
  '1234': '6130001001036',
};

function normalizeRoomId(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return cleaned || 'DEMO01';
}

function getOrCreateRoom(rawRoomId: string): RoomState {
  const roomId = normalizeRoomId(rawRoomId);
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      currency: 'DA',
      autoAddToCart: true,
      products: DEFAULT_PRODUCTS.map((p) => ({...p})),
      cart: [],
      scans: [],
      sales: [],
      presence: {pcCount: 0, mobileCount: 0},
    };
    rooms.set(roomId, room);
    seenScanIds.set(roomId, new Set());
  }
  return room;
}

function updatePresence(roomId: string): void {
  const room = getOrCreateRoom(roomId);
  const clients = roomClients.get(roomId);
  let pcCount = 0;
  let mobileCount = 0;
  if (clients) {
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        if (c.role === 'pc') pcCount++;
        else mobileCount++;
      }
    }
  }
  room.presence = {pcCount, mobileCount};
}

function broadcastRoom(roomId: string, msg: ServerMessage): void {
  const clients = roomClients.get(roomId);
  if (!clients) return;
  const payload = JSON.stringify(msg);
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function buildPythonBridgeScript(wsUrl: string, roomId: string): string {
  return `#!/usr/bin/env python3
"""
Pont Clavier PC pour ScanBridge
Reçoit les codes QR / codes-barres scannés depuis votre téléphone Android
et les saisit automatiquement dans votre logiciel de caisse PC.

Installation requise sur PC :
  pip install websocket-client pyautogui
"""

import json
import time
import sys

try:
    import websocket
    import pyautogui
except ImportError:
    print("Dépendances manquantes. Exécutez :")
    print("  pip install websocket-client pyautogui")
    sys.exit(1)

WS_URL = "${wsUrl}"
ROOM_ID = "${roomId}"
PRESS_ENTER_AFTER_SCAN = True

def on_open(ws):
    print(f"[ScanBridge] Connecté au salon {ROOM_ID}")
    print("[ScanBridge] Placez le curseur dans le champ recherche de votre caisse PC.")
    ws.send(json.dumps({
        "type": "room:join",
        "roomId": ROOM_ID,
        "role": "pc"
    }))

def on_message(ws, message):
    try:
        data = json.loads(message)
        if data.get("type") == "scan:new":
            scan = data.get("scan", {})
            code = str(scan.get("code", "")).strip()
            source = scan.get("source", "")
            if code and source == "mobile":
                print(f"[Scan reçu] {code}")
                pyautogui.write(code, interval=0.01)
                if PRESS_ENTER_AFTER_SCAN:
                    pyautogui.press("enter")
    except Exception as exc:
        print(f"[Erreur] {exc}")

def on_error(ws, error):
    print(f"[Connexion] Erreur : {error}")

def on_close(ws, close_status_code, close_msg):
    print("[Connexion] Fermée. Nouvelle tentative dans 3 secondes...")

if __name__ == "__main__":
    while True:
        try:
            ws = websocket.WebSocketApp(
                WS_URL,
                on_open=on_open,
                on_message=on_message,
                on_error=on_error,
                on_close=on_close,
            )
            ws.run_forever(ping_interval=20, ping_timeout=10)
        except KeyboardInterrupt:
            print("\\nArrêt du pont clavier.")
            break
        time.sleep(3)
`;
}

function sanitizePhotoRef(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:/i.test(trimmed)) {
    return /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
      ? trimmed
      : undefined;
  }
  if (/^(javascript|vbscript|file):/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({limit: '15mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, activeRooms: rooms.size});
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const room = getOrCreateRoom(req.params.roomId);
    res.json(room);
  });

  app.get('/api/rooms/:roomId/export', (req, res) => {
    const room = getOrCreateRoom(req.params.roomId);
    res.json({
      produits: room.products.map((p) => ({
        id: p.id,
        ...(p.ref ? {ref: p.ref} : {}),
        nom: p.name,
        barcode: p.barcode,
        code_barre: p.barcode,
        prix_unitaire: p.price,
        stock_actuel: p.stock,
        ...(p.expiryDate ? {date_peremption: p.expiryDate} : {}),
        ...(p.photoRef ? {photo_ref: p.photoRef, image: p.photoRef} : {}),
      })),
      ventes: room.sales.map((s) => ({
        id: s.id,
        items: s.items.flatMap((i) => Array.from({length: Math.max(1, i.quantity)}, () => i.productId)),
        total: s.total,
        date: s.timestamp,
        source: s.source,
      })),
    });
  });

  app.get('/api/bridge-script/:roomId', (req, res) => {
    const roomId = normalizeRoomId(req.params.roomId);
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'wss' : 'ws';
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    const wsUrl = `${proto}://${host}/ws`;
    const script = buildPythonBridgeScript(wsUrl, roomId);
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="scanbridge_pc_${roomId}.py"`);
    res.send(script);
  });

  app.get('/api/offline-caisse/:roomId', (req, res) => {
    const room = getOrCreateRoom(req.params.roomId);
    const html = buildOfflineCaisseHtml({
      roomId: room.roomId,
      currency: room.currency,
      products: room.products,
      shortCodeAliases: SHORT_CODE_ALIASES,
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="caisse.html"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(html);
  });

  // ---------------------------------------------------------------------------
  // Server-authoritative licensing & Owner Space (no secrets in client bundles)
  // ---------------------------------------------------------------------------
  const ALLOWED_LICENSE_APPS = ['SCANBRIDGE_V1', 'CAISSE_POS_V1', 'LINGUAPULSE_V1'] as const;
  type LicenseAppId = (typeof ALLOWED_LICENSE_APPS)[number];
  const LICENSE_EPOCH_MS = Date.UTC(2025, 0, 1);
  const LICENSE_MASTER_SECRET =
    process.env.LICENSE_MASTER_SECRET?.trim() || randomBytes(32).toString('hex');
  const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

  interface IssuedLicenseRecord {
    id: string;
    date: string;
    appId: LicenseAppId;
    client: string;
    price: string;
    days: number;
    code: string;
    expireLe: string;
    expMs: number;
  }

  let claimedOwnerPinHash: {salt: string; digestHex: string} | null = null;
  const ownerSessions = new Map<string, number>();
  const issuedLicenses: IssuedLicenseRecord[] = [];
  const unlockAttempts = new Map<string, {count: number; resetAt: number}>();

  function hashPinWithSalt(pin: string, salt: string): Buffer {
    return scryptSync(pin, salt, 32);
  }

  function safeCompareStrings(a: string, b: string): boolean {
    const ha = createHash('sha256').update(a).digest();
    const hb = createHash('sha256').update(b).digest();
    return timingSafeEqual(ha, hb);
  }

  function verifyOwnerPin(pin: string): boolean {
    const envPin = process.env.LICENSE_OWNER_PIN?.trim();
    if (envPin) {
      return safeCompareStrings(pin, envPin);
    }
    if (!claimedOwnerPinHash) return false;
    const expected = Buffer.from(claimedOwnerPinHash.digestHex, 'hex');
    const actual = hashPinWithSalt(pin, claimedOwnerPinHash.salt);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  function isEnvOwnerPinSet(): boolean {
    return Boolean(process.env.LICENSE_OWNER_PIN?.trim());
  }

  function issueOwnerSession(): string {
    const now = Date.now();
    for (const [tok, exp] of ownerSessions.entries()) {
      if (exp <= now) ownerSessions.delete(tok);
    }
    const token = randomBytes(24).toString('hex');
    ownerSessions.set(token, now + SESSION_TTL_MS);
    return token;
  }

  function extractBearerToken(req: express.Request): string | null {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    return token || null;
  }

  function requireOwnerAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({error: 'Authentification propriétaire requise.'});
      return;
    }
    const exp = ownerSessions.get(token);
    if (!exp || exp <= Date.now()) {
      if (exp) ownerSessions.delete(token);
      res.status(401).json({error: 'Session expirée. Reconnectez-vous.'});
      return;
    }
    next();
  }

  function checkUnlockRateLimit(req: express.Request): boolean {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const rec = unlockAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      return true;
    }
    return rec.count < 8;
  }

  function recordFailedUnlock(req: express.Request): void {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const rec = unlockAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      unlockAttempts.set(ip, {count: 1, resetAt: now + 60_000});
    } else {
      rec.count += 1;
    }
  }

  function clearFailedUnlock(req: express.Request): void {
    unlockAttempts.delete(req.ip || 'unknown');
  }

  function licenseAppOffset(appId: string): number {
    let sum = 0;
    for (let i = 0; i < appId.length; i++) {
      sum = (sum * 31 + appId.charCodeAt(i)) & 0x7fff;
    }
    return sum;
  }

  function hashDiscreteLicense(str: string, secret: string): string {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ secret.length;
    const full = `${secret}::${str}::${secret}`;
    for (let i = 0; i < full.length; i++) {
      const ch = full.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (
      (h2 >>> 0).toString(36).padStart(7, '0') + (h1 >>> 0).toString(36).padStart(7, '0')
    )
      .toUpperCase()
      .slice(0, 7);
  }

  function generateDiscreteLicenseCode(appId: LicenseAppId, days: number): {
    code: string;
    expMs: number;
    expireLe: string;
  } {
    const safeDays = Math.max(1, Math.min(3650, Math.floor(days)));
    const expMs = Date.now() + safeDays * 86_400_000;
    const expDays = Math.floor((expMs - LICENSE_EPOCH_MS) / 86_400_000);
    const saltNum = randomBytes(2).readUInt16BE(0) % 1296;
    const saltStr = saltNum.toString(36).toUpperCase().padStart(2, '0');
    const mask = (saltNum * 17 + licenseAppOffset(appId)) & 0x7fff;
    const maskedExp = (expDays ^ mask).toString(36).toUpperCase().padStart(3, '0');
    const payload = `${saltStr}${maskedExp}`;
    const sig = hashDiscreteLicense(`${appId}|${payload}`, LICENSE_MASTER_SECRET);
    const raw = `${payload}${sig}`;
    return {
      code: `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`,
      expMs,
      expireLe: new Date(expMs).toLocaleDateString('fr-FR'),
    };
  }

  function verifyDiscreteLicenseCode(
    appId: LicenseAppId,
    inputCode: string
  ): {ok: boolean; reason?: string; expMs?: number; expireLe?: string} {
    const clean = inputCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 12) {
      return {ok: false, reason: 'Format invalide (12 caractères requis).'};
    }
    const payload = clean.slice(0, 5);
    const sig = clean.slice(5, 12);
    const expectedSig = hashDiscreteLicense(`${appId}|${payload}`, LICENSE_MASTER_SECRET);
    if (!safeCompareStrings(sig, expectedSig)) {
      return {ok: false, reason: 'Code invalide pour cette application.'};
    }
    const saltNum = parseInt(payload.slice(0, 2), 36);
    const maskedExp = parseInt(payload.slice(2, 5), 36);
    if (!Number.isFinite(saltNum) || !Number.isFinite(maskedExp)) {
      return {ok: false, reason: 'Code corrompu.'};
    }
    const expDays = maskedExp ^ ((saltNum * 17 + licenseAppOffset(appId)) & 0x7fff);
    const expMs = LICENSE_EPOCH_MS + expDays * 86_400_000;
    if (Date.now() > expMs) {
      return {ok: false, reason: 'Abonnement annuel expiré.'};
    }
    return {ok: true, expMs, expireLe: new Date(expMs).toLocaleDateString('fr-FR')};
  }

  app.get('/api/licenses/status', (_req, res) => {
    const envConfigured = isEnvOwnerPinSet();
    res.json({
      envConfigured,
      needsSetup: !envConfigured && !claimedOwnerPinHash,
      envSecretConfigured: Boolean(process.env.LICENSE_MASTER_SECRET?.trim()),
    });
  });

  app.post('/api/licenses/setup', (req, res) => {
    if (isEnvOwnerPinSet() || claimedOwnerPinHash) {
      res.status(409).json({error: 'Le code PIN propriétaire est déjà configuré.'});
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 32) {
      res.status(400).json({error: 'Choisissez un code PIN entre 4 et 32 caractères.'});
      return;
    }
    const salt = randomBytes(16).toString('hex');
    const digest = hashPinWithSalt(pin, salt);
    claimedOwnerPinHash = {salt, digestHex: digest.toString('hex')};
    const token = issueOwnerSession();
    res.json({ok: true, token});
  });

  app.post('/api/licenses/unlock', (req, res) => {
    if (!checkUnlockRateLimit(req)) {
      res.status(429).json({error: 'Trop de tentatives. Patientez une minute.'});
      return;
    }
    if (!isEnvOwnerPinSet() && !claimedOwnerPinHash) {
      res.status(409).json({error: 'Aucun PIN configuré. Créez d’abord un PIN propriétaire.'});
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || !verifyOwnerPin(pin)) {
      recordFailedUnlock(req);
      res.status(401).json({error: 'Code PIN incorrect.'});
      return;
    }
    clearFailedUnlock(req);
    const token = issueOwnerSession();
    res.json({ok: true, token});
  });

  app.post('/api/licenses/lock', (req, res) => {
    const token = extractBearerToken(req);
    if (token) ownerSessions.delete(token);
    res.json({ok: true});
  });

  app.get('/api/licenses/history', requireOwnerAuth, (_req, res) => {
    res.json({logs: issuedLicenses.slice(0, 100)});
  });

  app.post('/api/licenses/generate', requireOwnerAuth, (req, res) => {
    const rawAppId = typeof req.body?.appId === 'string' ? req.body.appId.trim() : '';
    if (!ALLOWED_LICENSE_APPS.includes(rawAppId as LicenseAppId)) {
      res.status(400).json({error: 'Application non reconnue.'});
      return;
    }
    const appId = rawAppId as LicenseAppId;
    const client =
      (typeof req.body?.client === 'string' ? req.body.client.trim() : '').slice(0, 80) ||
      'Client';
    const price =
      (typeof req.body?.price === 'string' ? req.body.price.trim() : '').slice(0, 48) ||
      'Non précisé';
    const rawDays = Number(req.body?.days);
    const days = Number.isFinite(rawDays)
      ? Math.max(1, Math.min(3650, Math.floor(rawDays)))
      : 365;

    const {code, expMs, expireLe} = generateDiscreteLicenseCode(appId, days);
    const record: IssuedLicenseRecord = {
      id: randomUUID(),
      date: new Date().toLocaleDateString('fr-FR'),
      appId,
      client,
      price,
      days,
      code,
      expireLe,
      expMs,
    };
    issuedLicenses.unshift(record);
    if (issuedLicenses.length > 500) issuedLicenses.length = 500;
    res.json({ok: true, record});
  });

  app.post('/api/licenses/verify', (req, res) => {
    const rawAppId =
      typeof req.body?.appId === 'string' ? req.body.appId.trim() : 'SCANBRIDGE_V1';
    if (!ALLOWED_LICENSE_APPS.includes(rawAppId as LicenseAppId)) {
      res.status(400).json({ok: false, reason: 'Application non reconnue.'});
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = verifyDiscreteLicenseCode(rawAppId as LicenseAppId, code);
    res.json(result);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({server, path: '/ws'});

  wss.on('connection', (ws) => {
    let clientInfo: ConnectedClient | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:join') {
        const roomId = normalizeRoomId(msg.roomId);
        if (clientInfo) {
          const prevSet = roomClients.get(clientInfo.roomId);
          prevSet?.delete(clientInfo);
          updatePresence(clientInfo.roomId);
          broadcastRoom(clientInfo.roomId, {
            type: 'room:state',
            state: getOrCreateRoom(clientInfo.roomId),
          });
        }

        const room = getOrCreateRoom(roomId);
        clientInfo = {ws, roomId, role: msg.role};
        let set = roomClients.get(roomId);
        if (!set) {
          set = new Set();
          roomClients.set(roomId, set);
        }
        set.add(clientInfo);
        updatePresence(roomId);
        broadcastRoom(roomId, {type: 'room:state', state: room});
        return;
      }

      if (!clientInfo) return;
      const room = getOrCreateRoom(clientInfo.roomId);

      switch (msg.type) {
        case 'scan:emit': {
          const code = msg.code.trim();
          if (!code) return;
          const seen = seenScanIds.get(room.roomId)!;
          if (seen.has(msg.scanId)) return;
          seen.add(msg.scanId);
          if (seen.size > 500) {
            const first = seen.values().next().value;
            if (first) seen.delete(first);
          }

          const lowerCode = code.toLowerCase();
          const aliasBarcode = SHORT_CODE_ALIASES[lowerCode];
          const matched =
            room.products.find((p) => p.barcode.toLowerCase() === lowerCode) ??
            (aliasBarcode
              ? room.products.find((p) => p.barcode.toLowerCase() === aliasBarcode.toLowerCase())
              : undefined);

          let addedToCart = false;
          if (matched && room.autoAddToCart) {
            const existing = room.cart.find((c) => c.productId === matched.id);
            if (existing) {
              existing.quantity += 1;
              if (msg.source === 'mobile') existing.addedBy = 'mobile';
            } else {
              room.cart.push({
                productId: matched.id,
                barcode: matched.barcode,
                name: matched.name,
                unitPrice: matched.price,
                quantity: 1,
                addedBy: msg.source,
              });
            }
            addedToCart = true;
          }

          const scan: ScanEvent = {
            id: msg.scanId,
            code,
            format: msg.format || 'QR / Code-barres',
            source: msg.source,
            timestamp: new Date().toISOString(),
            matchedProductId: matched ? matched.id : null,
            matchedProductName: matched ? matched.name : null,
            matchedPrice: matched ? matched.price : null,
            addedToCart,
          };

          room.scans = [scan, ...room.scans].slice(0, 100);
          broadcastRoom(room.roomId, {type: 'scan:new', scan, state: room});
          break;
        }

        case 'cart:add': {
          const product = room.products.find((p) => p.id === msg.productId);
          if (!product) return;
          const qty = Math.max(1, msg.quantity ?? 1);
          const existing = room.cart.find((c) => c.productId === product.id);
          if (existing) {
            existing.quantity += qty;
          } else {
            room.cart.push({
              productId: product.id,
              barcode: product.barcode,
              name: product.name,
              unitPrice: product.price,
              quantity: qty,
              addedBy: clientInfo.role,
            });
          }
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'cart:updateQty': {
          const item = room.cart.find((c) => c.productId === msg.productId);
          if (!item) return;
          item.quantity += msg.delta;
          if (item.quantity <= 0) {
            room.cart = room.cart.filter((c) => c.productId !== msg.productId);
          }
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'cart:remove': {
          room.cart = room.cart.filter((c) => c.productId !== msg.productId);
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'cart:clear': {
          room.cart = [];
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'sale:checkout': {
          if (room.cart.length === 0) return;
          const total = room.cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
          const paid = Math.max(total, Number(msg.amountPaid) || total);
          const hasAndroidItem = room.cart.some((item) => item.addedBy === 'mobile');
          const saleSource: 'Android' | 'PC' =
            msg.source ?? (hasAndroidItem || clientInfo.role === 'mobile' ? 'Android' : 'PC');
          for (const item of room.cart) {
            const prod = room.products.find((p) => p.id === item.productId);
            if (prod) {
              prod.stock = Math.max(0, prod.stock - item.quantity);
            }
          }
          const sale: SaleRecord = {
            id: randomUUID(),
            receiptNumber: `TK-${String(room.sales.length + 1).padStart(4, '0')}`,
            timestamp: new Date().toISOString(),
            items: room.cart.map((c) => ({...c})),
            total,
            amountPaid: paid,
            changeDue: Math.max(0, paid - total),
            paymentMethod: msg.paymentMethod,
            currency: room.currency,
            source: saleSource,
          };
          room.sales = [sale, ...room.sales].slice(0, 50);
          room.cart = [];
          broadcastRoom(room.roomId, {type: 'sale:completed', sale, state: room});
          break;
        }

        case 'product:upsert': {
          const cleanBarcode = msg.product.barcode.trim();
          const cleanName = msg.product.name.trim();
          if (!cleanBarcode || !cleanName) return;
          const ref = msg.product.ref?.trim() || undefined;
          const brand = msg.product.brand?.trim() || undefined;
          const price = Math.max(0, Number(msg.product.price) || 0);
          const stock = Math.max(0, Math.round(Number(msg.product.stock) || 0));
          const category = msg.product.category.trim() || 'Divers';
          const dateAdded = msg.product.dateAdded?.trim() || new Date().toISOString().slice(0, 10);
          const expiryDate = msg.product.expiryDate?.trim() || undefined;
          const photoRef = sanitizePhotoRef(msg.product.photoRef);
          const status = msg.product.status?.trim() || (stock > 0 ? 'en_stock' : 'rupture');

          if (msg.product.id) {
            const existing = room.products.find((p) => p.id === msg.product.id);
            if (existing) {
              existing.ref = ref;
              existing.barcode = cleanBarcode;
              existing.name = cleanName;
              existing.brand = brand;
              existing.category = category;
              existing.price = price;
              existing.stock = stock;
              existing.dateAdded = dateAdded;
              existing.expiryDate = expiryDate;
              existing.photoRef = photoRef;
              existing.status = status;
            }
          } else {
            const duplicateBarcode = room.products.find(
              (p) => p.barcode.toLowerCase() === cleanBarcode.toLowerCase()
            );
            if (duplicateBarcode) {
              if (ref) duplicateBarcode.ref = ref;
              duplicateBarcode.name = cleanName;
              if (brand) duplicateBarcode.brand = brand;
              duplicateBarcode.category = category;
              duplicateBarcode.price = price;
              duplicateBarcode.stock = stock;
              duplicateBarcode.dateAdded = dateAdded;
              if (expiryDate) duplicateBarcode.expiryDate = expiryDate;
              if (photoRef) duplicateBarcode.photoRef = photoRef;
              duplicateBarcode.status = status;
            } else {
              room.products.unshift({
                id: randomUUID(),
                ref,
                barcode: cleanBarcode,
                name: cleanName,
                brand,
                category,
                price,
                stock,
                dateAdded,
                expiryDate,
                photoRef,
                status,
              });
            }
          }
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'product:importJson': {
          if (!Array.isArray(msg.items)) return;
          for (const rawItem of msg.items) {
            const cleanBarcode = String(rawItem.barcode || '').trim();
            const cleanName = String(rawItem.name || '').trim() || 'Nom_A_Completer';
            if (!cleanBarcode) continue;
            const ref = rawItem.ref?.trim() || undefined;
            const brand = rawItem.brand?.trim() || undefined;
            const price = Math.max(0, Number(rawItem.price) || 0);
            const stock = Math.max(0, Math.round(Number(rawItem.stock ?? 1) || 0));
            const category = String(rawItem.category || '').trim() || 'À classer';
            const dateAdded = rawItem.dateAdded?.trim() || new Date().toISOString().slice(0, 10);
            const expiryDate = rawItem.expiryDate?.trim() || undefined;
            const photoRef = sanitizePhotoRef(rawItem.photoRef);
            const status = rawItem.status?.trim() || (stock > 0 ? 'en_stock' : 'rupture');

            const existing = room.products.find(
              (p) => p.barcode.toLowerCase() === cleanBarcode.toLowerCase()
            );
            if (existing) {
              if (ref) existing.ref = ref;
              existing.name = cleanName;
              if (brand) existing.brand = brand;
              existing.category = category;
              if (rawItem.price !== undefined) existing.price = price;
              if (rawItem.stock !== undefined) existing.stock = stock;
              existing.dateAdded = dateAdded;
              if (expiryDate) existing.expiryDate = expiryDate;
              if (photoRef) existing.photoRef = photoRef;
              existing.status = status;
            } else {
              const incomingId =
                typeof rawItem.id === 'string' &&
                rawItem.id.trim() &&
                !room.products.some((p) => p.id === rawItem.id)
                  ? rawItem.id.trim()
                  : randomUUID();
              room.products.unshift({
                id: incomingId,
                ref,
                barcode: cleanBarcode,
                name: cleanName,
                brand,
                category,
                price,
                stock,
                dateAdded,
                expiryDate,
                photoRef,
                status,
              });
            }
          }
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'product:delete': {
          room.products = room.products.filter((p) => p.id !== msg.productId);
          room.cart = room.cart.filter((c) => c.productId !== msg.productId);
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'settings:update': {
          if (msg.currency) {
            const allowed: CurrencyCode[] = ['DA', 'EUR', 'USD'];
            if (allowed.includes(msg.currency)) room.currency = msg.currency;
          }
          if (typeof msg.autoAddToCart === 'boolean') {
            room.autoAddToCart = msg.autoAddToCart;
          }
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }

        case 'scans:clear': {
          room.scans = [];
          broadcastRoom(room.roomId, {type: 'room:state', state: room});
          break;
        }
      }
    });

    ws.on('close', () => {
      if (!clientInfo) return;
      const set = roomClients.get(clientInfo.roomId);
      set?.delete(clientInfo);
      updatePresence(clientInfo.roomId);
      broadcastRoom(clientInfo.roomId, {
        type: 'room:state',
        state: getOrCreateRoom(clientInfo.roomId),
      });
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          'transport.connect = async () => {}; transport.disconnect = async () => {}; transport.send = async () => {}; transport.invoke = async () => undefined;'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(code);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ScanBridge server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
