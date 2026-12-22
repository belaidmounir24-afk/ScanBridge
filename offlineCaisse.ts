import type {CurrencyCode, Product} from './src/types.ts';

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeDataImage(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw.trim());
}

export interface OfflineCaisseOptions {
  roomId: string;
  currency: CurrencyCode;
  products: Product[];
  shortCodeAliases: Record<string, string>;
}

export function buildOfflineCaisseHtml(options: OfflineCaisseOptions): string {
  const safeRoomId = escapeHtmlText(options.roomId);
  const safeCurrency = escapeHtmlText(options.currency);

  const seedDict: Record<
    string,
    {
      ref: string;
      barcode: string;
      nom: string;
      prix: number;
      stock: number;
      categorie: string;
      date_peremption: string | null;
      image: string | null;
    }
  > = {};

  for (const p of options.products) {
    const code = p.barcode.trim();
    if (!code) continue;
    seedDict[code] = {
      ref: p.ref || p.id,
      barcode: code,
      nom: p.name,
      prix: Number.isFinite(p.price) ? p.price : 0,
      stock: Number.isFinite(p.stock) ? p.stock : 0,
      categorie: p.category || 'Général',
      date_peremption: p.expiryDate || null,
      image: isSafeDataImage(p.photoRef) ? p.photoRef!.trim() : null,
    };
  }

  const bootstrapPayload = {
    roomId: options.roomId,
    currency: options.currency,
    aliases: options.shortCodeAliases,
    seedCatalogue: seedDict,
  };

  const jsonConfig = safeJsonForScript(bootstrapPayload);

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;">
<title>Caisse Supérette — ${safeRoomId}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #f1f5f9; color: #0f172a; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-tap-highlight-color: transparent; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; }
  .topbar { background: #0f172a; color: #f8fafc; padding: 12px 16px; position: sticky; top: 0; z-index: 20; border-bottom: 1px solid #1e293b; }
  .topbar-inner { max-width: 960px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .brand { display: flex; align-items: baseline; gap: 10px; }
  .brand h1 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
  .brand-meta { font-size: 12px; color: #94a3b8; }
  .tabs { display: flex; gap: 4px; background: #1e293b; padding: 3px; border-radius: 8px; }
  .tab-btn { appearance: none; border: 0; background: transparent; color: #cbd5e1; font-size: 13px; font-weight: 600; padding: 8px 12px; border-radius: 6px; cursor: pointer; min-height: 36px; white-space: nowrap; }
  .tab-btn.active { background: #ffffff; color: #0f172a; }
  .container { max-width: 960px; margin: 0 auto; padding: 16px; }
  .grid { display: grid; grid-template-columns: 1fr; gap: 16px; }
  @media (min-width: 820px) { .grid-caisse { grid-template-columns: 1.35fr 1fr; align-items: start; } }
  .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; }
  .card-title { margin: 0 0 4px 0; font-size: 16px; font-weight: 700; color: #0f172a; }
  .card-sub { margin: 0 0 12px 0; font-size: 12.5px; color: #64748b; line-height: 1.45; }
  .row { display: flex; gap: 8px; align-items: stretch; }
  .row-wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .col-2 { display: grid; grid-template-columns: 1fr; gap: 10px; }
  @media (min-width: 520px) { .col-2 { grid-template-columns: 1fr 1fr; } }
  label.field-label { display: block; font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 4px; }
  input[type="text"], input[type="number"], input[type="date"], textarea {
    width: 100%; min-height: 44px; padding: 10px 12px; font-size: 15px; color: #0f172a;
    background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; outline: none; font-family: inherit;
  }
  input:focus, textarea:focus { border-color: #0284c7; box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.15); }
  textarea { min-height: 92px; resize: vertical; font-size: 13px; }
  button, .btn-label {
    appearance: none; border: 0; border-radius: 8px; padding: 10px 14px; min-height: 44px;
    font-size: 14px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center;
    justify-content: center; gap: 6px; text-decoration: none; transition: background 0.15s ease;
    font-family: inherit; white-space: nowrap;
  }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-primary { background: #0284c7; color: #ffffff; }
  .btn-primary:hover:not(:disabled) { background: #0369a1; }
  .btn-success { background: #059669; color: #ffffff; }
  .btn-success:hover:not(:disabled) { background: #047857; }
  .btn-danger { background: #dc2626; color: #ffffff; }
  .btn-danger:hover:not(:disabled) { background: #b91c1c; }
  .btn-soft { background: #f1f5f9; color: #0f172a; border: 1px solid #e2e8f0; }
  .btn-soft:hover:not(:disabled) { background: #e2e8f0; }
  .btn-sm { min-height: 34px; padding: 6px 10px; font-size: 12.5px; }
  .btn-block { width: 100%; }
  .notice { margin-top: 10px; padding: 10px 12px; border-radius: 8px; font-size: 13px; line-height: 1.4; border: 1px solid transparent; }
  .notice-info { background: #f0f9ff; color: #0c4a6e; border-color: #bae6fd; }
  .notice-ok { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
  .notice-err { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
  .hidden { display: none !important; }
  .shortcuts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; font-size: 12px; color: #64748b; }
  .shortcut-btn { min-height: 30px; padding: 4px 10px; font-size: 12px; font-weight: 600; background: #f8fafc; border: 1px solid #cbd5e1; color: #0f172a; border-radius: 6px; cursor: pointer; }
  .shortcut-btn:hover { background: #e2e8f0; }
  .cart-list { list-style: none; margin: 14px 0 0 0; padding: 0; border-top: 1px solid #e2e8f0; }
  .cart-empty { text-align: center; padding: 28px 12px; color: #64748b; font-size: 13.5px; border-top: 1px solid #e2e8f0; margin-top: 14px; }
  .cart-item { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid #e2e8f0; }
  .thumb { width: 42px; height: 42px; border-radius: 8px; object-fit: cover; border: 1px solid #e2e8f0; background: #f8fafc; flex-shrink: 0; }
  .thumb-empty { width: 42px; height: 42px; border-radius: 8px; border: 1px solid #e2e8f0; background: #f1f5f9; color: #94a3b8; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; flex-shrink: 0; }
  .item-main { flex: 1; min-width: 0; }
  .item-name { font-size: 14px; font-weight: 600; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-meta { font-size: 12px; color: #64748b; margin-top: 2px; }
  .qty-ctrl { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .qty-btn { min-height: 34px; width: 34px; padding: 0; font-size: 16px; font-weight: 700; background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; }
  .qty-val { min-width: 24px; text-align: center; font-size: 14px; font-weight: 700; }
  .line-total { min-width: 78px; text-align: right; font-size: 14px; font-weight: 700; color: #0f172a; flex-shrink: 0; }
  .total-box { background: #0f172a; color: #f8fafc; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 14px; }
  .total-label { font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.06em; }
  .total-val { font-size: 32px; font-weight: 800; margin-top: 4px; }
  .change-box { margin-top: 12px; padding: 14px; border-radius: 10px; text-align: center; font-weight: 800; font-size: 20px; background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; }
  .change-box.err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; font-size: 15px; font-weight: 700; }
  .bills { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 10px 0 12px 0; }
  .catalog-list { margin-top: 12px; border-top: 1px solid #e2e8f0; }
  .catalog-row { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid #e2e8f0; flex-wrap: wrap; }
  .catalog-info { flex: 1; min-width: 170px; }
  .catalog-actions { display: flex; gap: 6px; align-items: center; }
  .sale-row { padding: 12px 0; border-bottom: 1px solid #e2e8f0; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center; }
  .muted { color: #64748b; font-size: 12px; }
  .spacer-top { margin-top: 10px; }
  .divider { border: 0; border-top: 1px solid #e2e8f0; margin: 16px 0; }
  .sr-file { display: none; }
  .footer-note { text-align: center; font-size: 11.5px; color: #64748b; padding: 18px 12px 28px; }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <h1>Caisse Supérette</h1>
      <span class="brand-meta mono">Hors ligne · Salon ${safeRoomId} · ${safeCurrency}</span>
    </div>
    <nav class="tabs" aria-label="Navigation">
      <button type="button" class="tab-btn active" data-tab="caisse">Caisse</button>
      <button type="button" class="tab-btn" data-tab="catalogue">Catalogue</button>
      <button type="button" class="tab-btn" data-tab="historique">Historique</button>
    </nav>
  </div>
</header>

<main class="container">
  <section id="tab-caisse" class="grid grid-caisse">
    <div class="card">
      <div class="row-wrap" style="justify-content: space-between; margin-bottom: 10px;">
        <div>
          <h2 class="card-title">Vente</h2>
          <p class="card-sub" style="margin-bottom:0;">Scannez un code-barres (douchette ou clavier) puis appuyez sur Entrée.</p>
        </div>
        <button type="button" id="toggleSoundBtn" class="btn-soft btn-sm">Son : ON</button>
      </div>

      <div class="row">
        <input type="text" id="barcodeInput" class="mono" placeholder="Scanner ou taper un code-barres..." autocomplete="off" autofocus>
        <button type="button" id="addBarcodeBtn" class="btn-primary">Ajouter</button>
      </div>

      <div class="row-wrap spacer-top">
        <label for="cameraFileInput" class="btn-soft btn-sm btn-label">Scanner via photo / caméra</label>
        <input id="cameraFileInput" class="sr-file" type="file" accept="image/*" capture="environment">
        <button type="button" id="exportCartExcelBtn" class="btn-soft btn-sm">Exporter Excel</button>
      </div>

      <div id="shortCodesBar" class="shortcuts"></div>
      <div id="scanFeedback" class="notice hidden" role="status"></div>

      <div id="quickPriceBox" class="hidden spacer-top" style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:12px;">
        <div class="muted" style="margin-bottom:6px;">Code-barres inconnu : <strong id="quickPriceCode" class="mono"></strong> — saisissez le prix (et la photo) pour le mémoriser.</div>
        <div class="col-2">
          <input type="number" id="quickPriceInput" class="mono" inputmode="decimal" step="any" min="0" placeholder="Prix (${safeCurrency})">
          <input type="text" id="quickNameInput" placeholder="Nom du produit (optionnel)">
        </div>
        <div class="row-wrap spacer-top" style="align-items:center;">
          <label for="quickPhotoInput" class="btn-soft btn-sm btn-label">Photo produit (opt.)</label>
          <input id="quickPhotoInput" class="sr-file" type="file" accept="image/*" capture="environment">
          <img id="quickPhotoPreview" class="thumb hidden" alt="Aperçu produit">
          <button type="button" id="quickClearPhotoBtn" class="btn-soft btn-sm hidden">Retirer photo</button>
          <span id="quickPhotoStatus" class="muted"></span>
        </div>
        <div class="row-wrap spacer-top">
          <button type="button" id="quickSavePriceBtn" class="btn-success btn-sm">Mémoriser &amp; ajouter</button>
          <button type="button" id="quickCancelPriceBtn" class="btn-soft btn-sm">Annuler</button>
        </div>
      </div>

      <div id="cartEmpty" class="cart-empty">Aucun article dans le panier. Scannez un code-barres ou ajoutez depuis le catalogue.</div>
      <ul id="cartList" class="cart-list hidden"></ul>
    </div>

    <div class="card">
      <div class="total-box">
        <div class="total-label">Total à encaisser</div>
        <div class="total-val mono"><span id="totalValue">0</span> ${safeCurrency}</div>
      </div>

      <label class="field-label" for="cashReceived">Argent reçu (${safeCurrency})</label>
      <input type="number" id="cashReceived" class="mono" inputmode="decimal" step="any" min="0" placeholder="Ex : 2000">

      <div class="bills">
        <button type="button" class="btn-soft btn-sm" id="billExactBtn">Exact</button>
        <button type="button" class="btn-soft btn-sm mono" data-bill="500">500</button>
        <button type="button" class="btn-soft btn-sm mono" data-bill="1000">1000</button>
        <button type="button" class="btn-soft btn-sm mono" data-bill="2000">2000</button>
      </div>

      <button type="button" id="validateSaleBtn" class="btn-success btn-block">Calculer Rendu &amp; Valider</button>
      <button type="button" id="resetSaleBtn" class="btn-danger btn-block spacer-top">Nouvelle vente (Réinitialiser)</button>

      <div id="changeResult" class="change-box hidden mono" role="status"></div>
    </div>
  </section>

  <section id="tab-catalogue" class="hidden">
    <div class="grid">
      <div class="card">
        <h2 class="card-title">Ajouter ou modifier un produit</h2>
        <p class="card-sub">Les modifications sont enregistrées localement dans votre navigateur (localStorage : monCatalogue).</p>

        <form id="productForm">
          <div class="col-2">
            <div>
              <label class="field-label" for="prodBarcode">Code-barres (barcode / code_barre) *</label>
              <input type="text" id="prodBarcode" class="mono" required placeholder="6130184003741">
            </div>
            <div>
              <label class="field-label" for="prodRef">Référence (ref)</label>
              <input type="text" id="prodRef" class="mono" placeholder="produit_001">
            </div>
            <div>
              <label class="field-label" for="prodName">Nom du produit (nom) *</label>
              <input type="text" id="prodName" required placeholder="Lait Entier 1L">
            </div>
            <div>
              <label class="field-label" for="prodPrice">Prix unitaire (${safeCurrency}) *</label>
              <input type="number" id="prodPrice" class="mono" step="any" min="0" required placeholder="120">
            </div>
            <div>
              <label class="field-label" for="prodExpiry">Date de péremption (date_peremption)</label>
              <input type="date" id="prodExpiry" class="mono">
            </div>
            <div>
              <label class="field-label" for="prodCategory">Catégorie</label>
              <input type="text" id="prodCategory" placeholder="Alimentaire, Frais, Boissons...">
            </div>
          </div>

          <div class="row-wrap spacer-top">
            <label for="prodPhotoInput" class="btn-soft btn-sm btn-label">Ajouter une photo</label>
            <input id="prodPhotoInput" class="sr-file" type="file" accept="image/*">
            <span id="prodPhotoStatus" class="muted">Aucune photo sélectionnée</span>
            <button type="button" id="clearPhotoBtn" class="btn-soft btn-sm hidden">Retirer</button>
          </div>

          <div class="row-wrap spacer-top">
            <button type="submit" class="btn-primary">Enregistrer le produit</button>
            <button type="button" id="cancelEditBtn" class="btn-soft hidden">Annuler</button>
          </div>
        </form>

        <div id="catalogueFeedback" class="notice hidden" role="status"></div>
      </div>

      <div class="card">
        <div class="row-wrap" style="justify-content: space-between; margin-bottom: 10px;">
          <div>
            <h2 class="card-title">Catalogue local (<span id="catalogCount">0</span>)</h2>
            <p class="card-sub" style="margin-bottom:0;">Sauvegardé automatiquement sur cet appareil.</p>
          </div>
          <div class="row-wrap">
            <label for="importJsonFile" class="btn-soft btn-sm btn-label">Importer JSON</label>
            <input id="importJsonFile" class="sr-file" type="file" accept=".json,application/json">
            <button type="button" id="exportJsonBtn" class="btn-soft btn-sm">Exporter JSON</button>
            <button type="button" id="togglePasteBtn" class="btn-soft btn-sm">Coller JSON</button>
          </div>
        </div>

        <div id="pasteJsonBox" class="hidden" style="margin-bottom: 12px;">
          <textarea id="pasteJsonInput" class="mono" placeholder='[{"barcode":"6130184003741","nom":"Lait","prix":120}] ou {"6130":{"nom":"Lait","prix":120}}'></textarea>
          <div class="row-wrap spacer-top">
            <button type="button" id="applyPasteJsonBtn" class="btn-primary btn-sm">Importer ce JSON</button>
          </div>
        </div>

        <input type="text" id="catalogSearch" placeholder="Rechercher par nom, code-barres ou réf...">
        <div id="catalogList" class="catalog-list"></div>
      </div>
    </div>
  </section>

  <section id="tab-historique" class="hidden">
    <div class="card">
      <div class="row-wrap" style="justify-content: space-between; margin-bottom: 10px;">
        <div>
          <h2 class="card-title">Historique des ventes locales (<span id="salesCount">0</span>)</h2>
          <p class="card-sub" style="margin-bottom:0;">Enregistrées hors ligne dans ce navigateur.</p>
        </div>
        <div class="row-wrap">
          <button type="button" id="exportSalesExcelBtn" class="btn-soft btn-sm">Exporter Excel</button>
          <button type="button" id="exportSalesJsonBtn" class="btn-soft btn-sm">Exporter JSON</button>
          <button type="button" id="clearSalesBtn" class="btn-danger btn-sm">Effacer</button>
        </div>
      </div>
      <div id="historyFeedback" class="notice hidden" role="status"></div>
      <div id="salesList"></div>
    </div>
  </section>

  <p class="footer-note">Fichier autonome hors ligne — enregistrable dans /sdcard/Download/caisse.html sur Android.</p>
</main>

<script>
(function () {
  var CONFIG = ${jsonConfig};
  var STORAGE_CAT = 'monCatalogue';
  var STORAGE_SALES = 'monHistoriqueVentes';
  var CURRENCY = CONFIG.currency || 'DA';
  var ALIASES = CONFIG.aliases || {};

  var state = {
    catalogue: {},
    cart: [],
    cartRows: {},
    runningTotal: 0,
    sales: [],
    soundEnabled: true,
    editingPhoto: null,
    clearSalesArmed: false,
    clearSalesTimer: null,
    audioCtx: null
  };

  function isSafeImg(url) {
    return typeof url === 'string' && /^data:image\\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url.trim());
  }

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
      return true;
    } catch (e) {
      return false;
    }
  }

  function normalizeProductRecord(rawCode, obj) {
    if (!obj || typeof obj !== 'object') return null;
    var code = String(obj.barcode || obj.code_barre || rawCode || '').trim();
    if (!code) return null;
    var nom = String(obj.nom || obj.produit || obj.name || ('Produit ' + code)).trim();
    var rawPrice = obj.prix !== undefined ? obj.prix : (obj.prix_unitaire !== undefined ? obj.prix_unitaire : obj.price);
    var parsedPrice = Number(String(rawPrice === undefined || rawPrice === null ? 0 : rawPrice).replace(',', '.'));
    var prix = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
    var rawStock = obj.stock_actuel !== undefined ? obj.stock_actuel : obj.stock;
    var parsedStock = Number(rawStock);
    var stock = Number.isFinite(parsedStock) && parsedStock >= 0 ? Math.floor(parsedStock) : 0;
    var ref = obj.ref ? String(obj.ref).trim() : (obj.id ? String(obj.id).trim() : ('prod_' + code));
    var expiry = obj.date_peremption || obj.date_expiration || obj.expiry_date || obj.expiryDate || null;
    var imageCandidate = obj.image || obj.photo_ref || obj.photoRef || null;
    return {
      ref: ref,
      barcode: code,
      nom: nom,
      prix: prix,
      stock: stock,
      categorie: String(obj.categorie || obj.category || 'Général').trim() || 'Général',
      date_peremption: expiry ? String(expiry).trim() : null,
      image: isSafeImg(imageCandidate) ? imageCandidate.trim() : null
    };
  }

  function loadInitialData() {
    var merged = {};
    var seed = CONFIG.seedCatalogue || {};
    Object.keys(seed).forEach(function (k) {
      var norm = normalizeProductRecord(k, seed[k]);
      if (norm) merged[norm.barcode] = norm;
    });

    var savedRaw = safeStorageGet(STORAGE_CAT);
    if (savedRaw) {
      try {
        var parsed = JSON.parse(savedRaw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.keys(parsed).forEach(function (k) {
            var norm = normalizeProductRecord(k, parsed[k]);
            if (norm) merged[norm.barcode] = norm;
          });
        }
      } catch (e) {}
    }
    state.catalogue = merged;
    persistCatalogue();

    var salesRaw = safeStorageGet(STORAGE_SALES);
    if (salesRaw) {
      try {
        var parsedSales = JSON.parse(salesRaw);
        if (Array.isArray(parsedSales)) state.sales = parsedSales;
      } catch (e) {}
    }
  }

  function persistCatalogue() {
    var ok = safeStorageSet(STORAGE_CAT, JSON.stringify(state.catalogue));
    if (!ok) {
      var slim = {};
      Object.keys(state.catalogue).forEach(function (k) {
        var p = state.catalogue[k];
        slim[k] = {
          ref: p.ref,
          barcode: p.barcode,
          nom: p.nom,
          prix: p.prix,
          stock: p.stock,
          categorie: p.categorie,
          date_peremption: p.date_peremption,
          image: null
        };
      });
      safeStorageSet(STORAGE_CAT, JSON.stringify(slim));
    }
  }

  function persistSales() {
    safeStorageSet(STORAGE_SALES, JSON.stringify(state.sales));
  }

  function fmtMoney(val) {
    var num = Number(val) || 0;
    if (CURRENCY === 'DA' && Math.abs(num - Math.round(num)) < 0.001) {
      return Math.round(num).toString();
    }
    return num.toFixed(2);
  }

  function playBeep(ok) {
    if (!state.soundEnabled) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.audioCtx) state.audioCtx = new Ctx();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
      var osc = state.audioCtx.createOscillator();
      var gain = state.audioCtx.createGain();
      osc.type = ok ? 'sine' : 'square';
      osc.frequency.value = ok ? 920 : 280;
      gain.gain.value = 0.06;
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start();
      osc.stop(state.audioCtx.currentTime + (ok ? 0.08 : 0.18));
    } catch (e) {}
  }

  function showNotice(elId, text, type) {
    var el = document.getElementById(elId);
    if (!el) return;
    if (!text) {
      el.className = 'notice hidden';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'notice ' + (type === 'ok' ? 'notice-ok' : type === 'err' ? 'notice-err' : 'notice-info');
  }

  function findProductByCode(rawCode) {
    var cleaned = String(rawCode || '').trim();
    if (!cleaned) return null;
    if (state.catalogue[cleaned]) return state.catalogue[cleaned];
    var lower = cleaned.toLowerCase();
    var alias = ALIASES[lower];
    if (alias && state.catalogue[alias]) return state.catalogue[alias];
    var keys = Object.keys(state.catalogue);
    for (var i = 0; i < keys.length; i++) {
      var p = state.catalogue[keys[i]];
      if (keys[i].toLowerCase() === lower || (alias && keys[i].toLowerCase() === alias.toLowerCase())) {
        return p;
      }
      if (p.ref && p.ref.toLowerCase() === lower) {
        return p;
      }
    }
    return null;
  }

  function getCartTotal() {
    var sum = 0;
    for (var i = 0; i < state.cart.length; i++) {
      sum += state.cart[i].prix * state.cart[i].qty;
    }
    return sum;
  }

  function focusBarcode() {
    var input = document.getElementById('barcodeInput');
    if (input) {
      try { input.focus(); } catch (e) {}
    }
  }

  function updateTotalDisplay() {
    var totalEl = document.getElementById('totalValue');
    if (totalEl) totalEl.textContent = fmtMoney(Math.max(0, state.runningTotal));
  }

  function unlockAudioCtx() {
    if (!state.soundEnabled) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.audioCtx) state.audioCtx = new Ctx();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    } catch (e) {}
  }

  function addProductToCart(product) {
    var list = document.getElementById('cartList');
    var empty = document.getElementById('cartEmpty');
    var found = null;
    for (var i = 0; i < state.cart.length; i++) {
      if (state.cart[i].barcode === product.barcode) {
        found = state.cart[i];
        break;
      }
    }
    var price = Number(product.prix) || 0;
    if (found) {
      found.qty += 1;
      state.runningTotal += price;
      var entry = state.cartRows[found.barcode];
      if (entry) {
        entry.qtyEl.textContent = String(found.qty);
        entry.lineTotalEl.textContent = fmtMoney(found.prix * found.qty) + ' ' + CURRENCY;
      } else {
        renderCart();
      }
    } else {
      var item = {
        ref: product.ref,
        barcode: product.barcode,
        nom: product.nom,
        prix: price,
        qty: 1,
        image: product.image || null
      };
      state.cart.push(item);
      state.runningTotal += price;
      if (list && empty) {
        empty.className = 'cart-empty hidden';
        list.className = 'cart-list';
        list.appendChild(createCartRowElement(item));
      } else {
        renderCart();
      }
    }
    updateTotalDisplay();
    playBeep(true);
    showNotice('scanFeedback', 'Ajouté : ' + product.nom + ' (' + fmtMoney(price) + ' ' + CURRENCY + ')', 'ok');
  }

  var pendingUnknownCode = null;
  var pendingQuickPhoto = null;

  function updateQuickPhotoUi() {
    var preview = document.getElementById('quickPhotoPreview');
    var clearBtn = document.getElementById('quickClearPhotoBtn');
    var statusEl = document.getElementById('quickPhotoStatus');
    if (pendingQuickPhoto && isSafeImg(pendingQuickPhoto)) {
      if (preview) {
        preview.src = pendingQuickPhoto;
        preview.className = 'thumb';
      }
      if (clearBtn) clearBtn.className = 'btn-soft btn-sm';
      if (statusEl) statusEl.textContent = 'Photo prête';
    } else {
      if (preview) {
        preview.removeAttribute('src');
        preview.className = 'thumb hidden';
      }
      if (clearBtn) clearBtn.className = 'btn-soft btn-sm hidden';
      if (statusEl) statusEl.textContent = '';
    }
  }

  function hideQuickPriceBox() {
    pendingUnknownCode = null;
    pendingQuickPhoto = null;
    updateQuickPhotoUi();
    var box = document.getElementById('quickPriceBox');
    if (box) box.className = 'hidden spacer-top';
    var priceIn = document.getElementById('quickPriceInput');
    var nameIn = document.getElementById('quickNameInput');
    if (priceIn) priceIn.value = '';
    if (nameIn) nameIn.value = '';
  }

  function showQuickPriceBox(code) {
    pendingUnknownCode = code;
    pendingQuickPhoto = null;
    updateQuickPhotoUi();
    var box = document.getElementById('quickPriceBox');
    var codeEl = document.getElementById('quickPriceCode');
    var priceIn = document.getElementById('quickPriceInput');
    if (codeEl) codeEl.textContent = code;
    if (box) box.className = 'spacer-top';
    if (priceIn) {
      priceIn.value = '';
      try { priceIn.focus(); } catch (e) {}
    }
  }

  function saveQuickPrice() {
    if (!pendingUnknownCode) return;
    var priceIn = document.getElementById('quickPriceInput');
    var nameIn = document.getElementById('quickNameInput');
    var rawPrice = String((priceIn && priceIn.value) || '').replace(',', '.').trim();
    var prix = Number(rawPrice);
    if (!Number.isFinite(prix) || prix <= 0) {
      showNotice('scanFeedback', 'Entrez un prix valide supérieur à 0.', 'err');
      if (priceIn) priceIn.focus();
      return;
    }
    var code = pendingUnknownCode;
    var nom = String((nameIn && nameIn.value) || '').trim() || ('Produit ' + code);
    var rec = {
      ref: 'prod_' + code,
      barcode: code,
      nom: nom,
      prix: prix,
      stock: 0,
      categorie: 'Général',
      date_peremption: null,
      image: (pendingQuickPhoto && isSafeImg(pendingQuickPhoto)) ? pendingQuickPhoto : null
    };
    state.catalogue[code] = rec;
    persistCatalogue();
    renderCatalogue();
    renderShortCodes();
    hideQuickPriceBox();
    addProductToCart(rec);
    showNotice('scanFeedback', 'Prix mémorisé pour ' + code + ' (' + fmtMoney(prix) + ' ' + CURRENCY + ') et ajouté au panier.', 'ok');
    focusBarcode();
  }

  function ajouterArticle(rawCode) {
    var code = String(rawCode || '').trim();
    if (!code) return;
    var product = findProductByCode(code);
    if (product) {
      hideQuickPriceBox();
      addProductToCart(product);
      var inputOk = document.getElementById('barcodeInput');
      if (inputOk) inputOk.value = '';
      focusBarcode();
    } else {
      playBeep(false);
      showNotice('scanFeedback', 'Produit inconnu (« ' + code + ' »). Saisissez son prix ci-dessous pour le mémoriser.', 'info');
      var prodBarcode = document.getElementById('prodBarcode');
      if (prodBarcode && !prodBarcode.value) prodBarcode.value = code;
      var inputErr = document.getElementById('barcodeInput');
      if (inputErr) inputErr.value = '';
      showQuickPriceBox(code);
    }
  }

  function buildThumb(imageUrl, label) {
    if (isSafeImg(imageUrl)) {
      var img = document.createElement('img');
      img.className = 'thumb';
      img.alt = label || 'Produit';
      img.src = imageUrl;
      return img;
    }
    var box = document.createElement('div');
    box.className = 'thumb-empty';
    box.textContent = (label || '?').slice(0, 2).toUpperCase();
    return box;
  }

  function createCartRowElement(item) {
    var li = document.createElement('li');
    li.className = 'cart-item';
    li.setAttribute('data-barcode', item.barcode);

    li.appendChild(buildThumb(item.image, item.nom));

    var main = document.createElement('div');
    main.className = 'item-main';
    var nameEl = document.createElement('div');
    nameEl.className = 'item-name';
    nameEl.textContent = item.nom;
    var metaEl = document.createElement('div');
    metaEl.className = 'item-meta mono';
    metaEl.textContent = item.barcode + ' · ' + fmtMoney(item.prix) + ' ' + CURRENCY;
    main.appendChild(nameEl);
    main.appendChild(metaEl);
    li.appendChild(main);

    var ctrl = document.createElement('div');
    ctrl.className = 'qty-ctrl';
    var qty = document.createElement('span');
    qty.className = 'qty-val mono';
    qty.textContent = String(item.qty);

    var lineTotal = document.createElement('div');
    lineTotal.className = 'line-total mono';
    lineTotal.textContent = fmtMoney(item.prix * item.qty) + ' ' + CURRENCY;

    var minus = document.createElement('button');
    minus.type = 'button';
    minus.className = 'qty-btn';
    minus.textContent = '−';
    minus.addEventListener('click', function () {
      state.runningTotal -= item.prix;
      if (item.qty > 1) {
        item.qty -= 1;
        qty.textContent = String(item.qty);
        lineTotal.textContent = fmtMoney(item.prix * item.qty) + ' ' + CURRENCY;
        updateTotalDisplay();
      } else {
        var idx = state.cart.indexOf(item);
        if (idx !== -1) state.cart.splice(idx, 1);
        delete state.cartRows[item.barcode];
        if (li.parentNode) li.parentNode.removeChild(li);
        updateTotalDisplay();
        if (state.cart.length === 0) renderCart();
      }
    });

    var plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'qty-btn';
    plus.textContent = '+';
    plus.addEventListener('click', function () {
      item.qty += 1;
      state.runningTotal += item.prix;
      qty.textContent = String(item.qty);
      lineTotal.textContent = fmtMoney(item.prix * item.qty) + ' ' + CURRENCY;
      updateTotalDisplay();
    });

    ctrl.appendChild(minus);
    ctrl.appendChild(qty);
    ctrl.appendChild(plus);
    li.appendChild(ctrl);
    li.appendChild(lineTotal);

    state.cartRows[item.barcode] = {li: li, qtyEl: qty, lineTotalEl: lineTotal};
    return li;
  }

  function renderCart() {
    var list = document.getElementById('cartList');
    var empty = document.getElementById('cartEmpty');
    if (!list || !empty) return;

    while (list.firstChild) list.removeChild(list.firstChild);
    state.cartRows = {};
    state.runningTotal = getCartTotal();
    updateTotalDisplay();

    if (state.cart.length === 0) {
      empty.className = 'cart-empty';
      list.className = 'cart-list hidden';
      return;
    }

    empty.className = 'cart-empty hidden';
    list.className = 'cart-list';

    state.cart.forEach(function (item) {
      list.appendChild(createCartRowElement(item));
    });
  }

  function renderShortCodes() {
    var bar = document.getElementById('shortCodesBar');
    if (!bar) return;
    while (bar.firstChild) bar.removeChild(bar.firstChild);
    var keys = Object.keys(ALIASES);
    if (keys.length === 0) return;
    var label = document.createElement('span');
    label.textContent = 'Codes rapides :';
    bar.appendChild(label);
    keys.forEach(function (shortCode) {
      var prod = findProductByCode(shortCode);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shortcut-btn mono';
      btn.textContent = prod ? (shortCode + ' (' + fmtMoney(prod.prix) + ' ' + CURRENCY + ')') : shortCode;
      btn.addEventListener('click', function () { ajouterArticle(shortCode); });
      bar.appendChild(btn);
    });
  }

  function validerVente() {
    var changeBox = document.getElementById('changeResult');
    var cashInput = document.getElementById('cashReceived');
    var total = getCartTotal();

    if (state.cart.length === 0 || total <= 0) {
      if (changeBox) {
        changeBox.textContent = 'Panier vide : scannez au moins un article.';
        changeBox.className = 'change-box err';
      }
      return;
    }

    var rawCash = String(cashInput.value || '').replace(',', '.').trim();
    var recu = rawCash === '' ? NaN : Number(rawCash);
    if (!Number.isFinite(recu) || recu < 0) {
      changeBox.textContent = 'Entrez le montant reçu en ' + CURRENCY + '.';
      changeBox.className = 'change-box err';
      cashInput.focus();
      return;
    }

    if (recu + 0.0001 < total) {
      var manque = total - recu;
      changeBox.textContent = 'Montant insuffisant : Manque ' + fmtMoney(manque) + ' ' + CURRENCY;
      changeBox.className = 'change-box err mono';
      playBeep(false);
      return;
    }

    var rendu = Math.max(0, recu - total);
    changeBox.textContent = 'À rendre : ' + fmtMoney(rendu) + ' ' + CURRENCY;
    changeBox.className = 'change-box mono';
    playBeep(true);

    var sale = {
      id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : ('sale_' + Date.now()),
      date: new Date().toISOString(),
      source: 'Android_HorsLigne',
      items: state.cart.map(function (c) {
        return { ref: c.ref, barcode: c.barcode, nom: c.nom, prix: c.prix, qty: c.qty };
      }),
      total: Number(total.toFixed(2)),
      recu: Number(recu.toFixed(2)),
      rendu: Number(rendu.toFixed(2))
    };
    state.sales.unshift(sale);
    if (state.sales.length > 500) state.sales = state.sales.slice(0, 500);
    persistSales();
    renderSales();
    showNotice('scanFeedback', 'Vente enregistrée localement (' + fmtMoney(total) + ' ' + CURRENCY + ').', 'ok');
  }

  function resetVente() {
    state.cart = [];
    var cashInput = document.getElementById('cashReceived');
    if (cashInput) cashInput.value = '';
    var changeBox = document.getElementById('changeResult');
    if (changeBox) {
      changeBox.className = 'change-box hidden mono';
      changeBox.textContent = '';
    }
    showNotice('scanFeedback', '', 'info');
    renderCart();
    focusBarcode();
  }

  function csvCell(val) {
    var str = String(val === null || val === undefined ? '' : val);
    if (/^[=+\\-@\\t\\r]/.test(str) && !/^-?\\d+([.,]\\d+)?$/.test(str)) {
      str = "'" + str;
    }
    return '"' + str.replace(/"/g, '""') + '"';
  }

  function downloadFile(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportCartExcel() {
    if (state.cart.length === 0) {
      showNotice('scanFeedback', 'Ajoutez au moins un article avant d’exporter en Excel.', 'err');
      return;
    }
    var rows = [['Code-barres', 'Produit', 'Quantité', 'Prix unitaire (' + CURRENCY + ')', 'Total ligne (' + CURRENCY + ')']];
    state.cart.forEach(function (i) {
      rows.push([i.barcode, i.nom, i.qty, fmtMoney(i.prix), fmtMoney(i.prix * i.qty)]);
    });
    rows.push(['', 'TOTAL PANIER', '', '', fmtMoney(getCartTotal())]);
    var csv = '\\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(';'); }).join('\\r\\n');
    downloadFile('panier_caisse_' + new Date().toISOString().slice(0, 10) + '.csv', csv, 'text/csv;charset=utf-8');
    showNotice('scanFeedback', 'Export Excel téléchargé.', 'ok');
  }

  function exportSalesExcel() {
    if (state.sales.length === 0) {
      showNotice('historyFeedback', 'Aucune vente enregistrée à exporter.', 'err');
      return;
    }
    var rows = [['Date', 'Ticket ID', 'Articles', 'Total (' + CURRENCY + ')', 'Reçu (' + CURRENCY + ')', 'Rendu (' + CURRENCY + ')']];
    state.sales.forEach(function (s) {
      var detail = (s.items || []).map(function (i) { return i.nom + ' x' + i.qty; }).join(' | ');
      rows.push([s.date, s.id, detail, fmtMoney(s.total), fmtMoney(s.recu), fmtMoney(s.rendu)]);
    });
    var csv = '\\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(';'); }).join('\\r\\n');
    downloadFile('ventes_caisse_' + new Date().toISOString().slice(0, 10) + '.csv', csv, 'text/csv;charset=utf-8');
    showNotice('historyFeedback', 'Export Excel des ventes téléchargé.', 'ok');
  }

  function renderCatalogue() {
    var listEl = document.getElementById('catalogList');
    var countEl = document.getElementById('catalogCount');
    var searchEl = document.getElementById('catalogSearch');
    if (!listEl || !countEl) return;

    var query = String((searchEl && searchEl.value) || '').trim().toLowerCase();
    var allKeys = Object.keys(state.catalogue);
    countEl.textContent = String(allKeys.length);

    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    var filtered = allKeys
      .map(function (k) { return state.catalogue[k]; })
      .filter(function (p) {
        if (!query) return true;
        return (
          p.nom.toLowerCase().indexOf(query) !== -1 ||
          p.barcode.toLowerCase().indexOf(query) !== -1 ||
          (p.ref && p.ref.toLowerCase().indexOf(query) !== -1)
        );
      })
      .sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });

    if (filtered.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'cart-empty';
      empty.textContent = 'Aucun produit trouvé dans le catalogue local.';
      listEl.appendChild(empty);
      return;
    }

    filtered.forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'catalog-row';
      row.appendChild(buildThumb(p.image, p.nom));

      var info = document.createElement('div');
      info.className = 'catalog-info';
      var title = document.createElement('div');
      title.className = 'item-name';
      title.textContent = p.nom;
      var meta = document.createElement('div');
      meta.className = 'item-meta mono';
      var parts = [p.barcode, fmtMoney(p.prix) + ' ' + CURRENCY];
      if (p.date_peremption) parts.push('DLC ' + p.date_peremption);
      meta.textContent = parts.join(' · ');
      info.appendChild(title);
      info.appendChild(meta);
      row.appendChild(info);

      var actions = document.createElement('div');
      actions.className = 'catalog-actions';

      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn-primary btn-sm';
      addBtn.textContent = '+ Panier';
      addBtn.addEventListener('click', function () {
        addProductToCart(p);
        switchTab('caisse');
      });

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-soft btn-sm';
      editBtn.textContent = 'Modifier';
      editBtn.addEventListener('click', function () { loadProductIntoForm(p); });

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-soft btn-sm';
      delBtn.textContent = 'Suppr.';
      delBtn.addEventListener('click', function () {
        delete state.catalogue[p.barcode];
        persistCatalogue();
        renderCatalogue();
        renderShortCodes();
        showNotice('catalogueFeedback', 'Produit retiré du catalogue local.', 'info');
      });

      actions.appendChild(addBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      row.appendChild(actions);

      listEl.appendChild(row);
    });
  }

  function loadProductIntoForm(p) {
    document.getElementById('prodBarcode').value = p.barcode;
    document.getElementById('prodRef').value = p.ref || '';
    document.getElementById('prodName').value = p.nom;
    document.getElementById('prodPrice').value = String(p.prix);
    document.getElementById('prodExpiry').value = p.date_peremption || '';
    document.getElementById('prodCategory').value = p.categorie || '';
    state.editingPhoto = isSafeImg(p.image) ? p.image : null;
    updatePhotoStatus();
    document.getElementById('cancelEditBtn').className = 'btn-soft';
    document.getElementById('prodName').focus();
  }

  function resetProductForm() {
    document.getElementById('productForm').reset();
    state.editingPhoto = null;
    updatePhotoStatus();
    document.getElementById('cancelEditBtn').className = 'btn-soft hidden';
  }

  function updatePhotoStatus() {
    var status = document.getElementById('prodPhotoStatus');
    var clearBtn = document.getElementById('clearPhotoBtn');
    if (state.editingPhoto) {
      status.textContent = 'Photo prête (miniature enregistrée)';
      clearBtn.className = 'btn-soft btn-sm';
    } else {
      status.textContent = 'Aucune photo sélectionnée';
      clearBtn.className = 'btn-soft btn-sm hidden';
    }
  }

  function importJsonText(rawText) {
    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      showNotice('catalogueFeedback', 'JSON invalide : vérifiez la syntaxe.', 'err');
      return;
    }

    var count = 0;
    function ingest(rawCode, item) {
      var norm = normalizeProductRecord(rawCode, item);
      if (norm) {
        state.catalogue[norm.barcode] = norm;
        count += 1;
      }
    }

    if (Array.isArray(parsed)) {
      parsed.forEach(function (item) { ingest('', item); });
    } else if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.produits)) {
        parsed.produits.forEach(function (item) { ingest('', item); });
      } else if (parsed.barcode || parsed.code_barre) {
        ingest('', parsed);
      } else {
        Object.keys(parsed).forEach(function (k) {
          ingest(k, parsed[k]);
        });
      }
    }

    if (count === 0) {
      showNotice('catalogueFeedback', 'Aucun produit valide trouvé (attendu : barcode / code_barre, nom, prix).', 'err');
      return;
    }
    persistCatalogue();
    renderCatalogue();
    renderShortCodes();
    showNotice('catalogueFeedback', count + ' produit(s) importé(s) dans le catalogue local.', 'ok');
  }

  function renderSales() {
    var listEl = document.getElementById('salesList');
    var countEl = document.getElementById('salesCount');
    if (!listEl || !countEl) return;
    countEl.textContent = String(state.sales.length);
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    if (state.sales.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'cart-empty';
      empty.textContent = 'Aucune vente validée hors ligne pour le moment.';
      listEl.appendChild(empty);
      return;
    }

    state.sales.forEach(function (s) {
      var row = document.createElement('div');
      row.className = 'sale-row';

      var left = document.createElement('div');
      var dateStr = '';
      try { dateStr = new Date(s.date).toLocaleString('fr-FR'); } catch (e) { dateStr = String(s.date || ''); }
      var top = document.createElement('div');
      top.className = 'item-name mono';
      top.textContent = dateStr;
      var itemsText = (s.items || []).map(function (i) { return i.nom + ' x' + i.qty; }).join(', ');
      var sub = document.createElement('div');
      sub.className = 'item-meta';
      sub.textContent = itemsText || '—';
      left.appendChild(top);
      left.appendChild(sub);

      var right = document.createElement('div');
      right.style.textAlign = 'right';
      var total = document.createElement('div');
      total.className = 'line-total mono';
      total.textContent = fmtMoney(s.total) + ' ' + CURRENCY;
      var detail = document.createElement('div');
      detail.className = 'muted mono';
      detail.textContent = 'Reçu ' + fmtMoney(s.recu) + ' · Rendu ' + fmtMoney(s.rendu);
      right.appendChild(total);
      right.appendChild(detail);

      row.appendChild(left);
      row.appendChild(right);
      listEl.appendChild(row);
    });
  }

  function switchTab(tabId) {
    ['caisse', 'catalogue', 'historique'].forEach(function (id) {
      var sec = document.getElementById('tab-' + id);
      if (sec) sec.className = (id === tabId) ? (id === 'caisse' ? 'grid grid-caisse' : '') : 'hidden';
    });
    var btns = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      if (btn.getAttribute('data-tab') === tabId) btn.classList.add('active');
      else btn.classList.remove('active');
    }
    if (tabId === 'caisse') focusBarcode();
  }

  function createThumbnail(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 240;
        var ratio = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        cb(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { cb(null); };
      img.src = reader.result;
    };
    reader.onerror = function () { cb(null); };
    reader.readAsDataURL(file);
  }

  function handleCameraFileScan(file) {
    if (!file) return;
    if (!('BarcodeDetector' in window)) {
      showNotice('scanFeedback', 'Lecture photo non prise en charge par ce navigateur. Utilisez le champ code-barres ou Chrome Android récent.', 'err');
      return;
    }
    showNotice('scanFeedback', 'Analyse du code-barres sur la photo...', 'info');
    var detector = new window.BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code']
    });
    var img = new Image();
    var objUrl = URL.createObjectURL(file);
    img.onload = function () {
      detector.detect(img).then(function (codes) {
        URL.revokeObjectURL(objUrl);
        if (!codes || codes.length === 0 || !codes[0].rawValue) {
          showNotice('scanFeedback', 'Aucun code-barres détecté sur cette image.', 'err');
          playBeep(false);
          return;
        }
        ajouterArticle(codes[0].rawValue);
      }).catch(function () {
        URL.revokeObjectURL(objUrl);
        showNotice('scanFeedback', 'Impossible de lire le code-barres sur cette image.', 'err');
        playBeep(false);
      });
    };
    img.onerror = function () {
      URL.revokeObjectURL(objUrl);
      showNotice('scanFeedback', 'Image illisible.', 'err');
    };
    img.src = objUrl;
  }

  function bindEvents() {
    var tabBtns = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    }

    var barcodeInput = document.getElementById('barcodeInput');
    barcodeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        ajouterArticle(barcodeInput.value);
      }
    });
    document.getElementById('addBarcodeBtn').addEventListener('click', function () {
      ajouterArticle(barcodeInput.value);
    });

    document.getElementById('toggleSoundBtn').addEventListener('click', function () {
      state.soundEnabled = !state.soundEnabled;
      this.textContent = state.soundEnabled ? 'Son : ON' : 'Son : OFF';
    });

    document.getElementById('cameraFileInput').addEventListener('change', function () {
      if (this.files && this.files[0]) handleCameraFileScan(this.files[0]);
      this.value = '';
    });

    document.getElementById('exportCartExcelBtn').addEventListener('click', exportCartExcel);
    document.getElementById('exportSalesExcelBtn').addEventListener('click', exportSalesExcel);
    document.getElementById('quickSavePriceBtn').addEventListener('click', saveQuickPrice);
    document.getElementById('quickCancelPriceBtn').addEventListener('click', function () {
      hideQuickPriceBox();
      focusBarcode();
    });
    document.getElementById('quickPriceInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveQuickPrice();
      }
    });
    document.getElementById('quickPhotoInput').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      createThumbnail(file, function (dataUrl) {
        if (dataUrl && isSafeImg(dataUrl)) {
          pendingQuickPhoto = dataUrl;
          updateQuickPhotoUi();
        }
      });
      this.value = '';
    });
    document.getElementById('quickClearPhotoBtn').addEventListener('click', function () {
      pendingQuickPhoto = null;
      updateQuickPhotoUi();
    });
    document.getElementById('quickNameInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveQuickPrice();
      }
    });

    document.getElementById('billExactBtn').addEventListener('click', function () {
      var total = getCartTotal();
      document.getElementById('cashReceived').value = total > 0 ? fmtMoney(total) : '';
    });
    var billBtns = document.querySelectorAll('[data-bill]');
    for (var j = 0; j < billBtns.length; j++) {
      billBtns[j].addEventListener('click', function () {
        document.getElementById('cashReceived').value = this.getAttribute('data-bill');
      });
    }

    document.getElementById('cashReceived').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        validerVente();
      }
    });
    document.getElementById('validateSaleBtn').addEventListener('click', validerVente);
    document.getElementById('resetSaleBtn').addEventListener('click', resetVente);

    document.getElementById('prodPhotoInput').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      createThumbnail(file, function (dataUrl) {
        if (dataUrl && isSafeImg(dataUrl)) {
          state.editingPhoto = dataUrl;
          updatePhotoStatus();
        }
      });
      this.value = '';
    });
    document.getElementById('clearPhotoBtn').addEventListener('click', function () {
      state.editingPhoto = null;
      updatePhotoStatus();
    });

    document.getElementById('productForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = document.getElementById('prodBarcode').value.trim();
      var nom = document.getElementById('prodName').value.trim();
      var prixRaw = Number(String(document.getElementById('prodPrice').value || '0').replace(',', '.'));
      if (!code || !nom || !Number.isFinite(prixRaw) || prixRaw < 0) {
        showNotice('catalogueFeedback', 'Renseignez un code-barres, un nom et un prix valide.', 'err');
        return;
      }
      var rec = {
        ref: document.getElementById('prodRef').value.trim() || ('prod_' + code),
        barcode: code,
        nom: nom,
        prix: prixRaw,
        stock: (state.catalogue[code] && state.catalogue[code].stock) || 0,
        categorie: document.getElementById('prodCategory').value.trim() || 'Général',
        date_peremption: document.getElementById('prodExpiry').value || null,
        image: state.editingPhoto || null
      };
      state.catalogue[code] = rec;
      persistCatalogue();
      renderCatalogue();
      renderShortCodes();
      resetProductForm();
      showNotice('catalogueFeedback', 'Produit enregistré : ' + rec.nom + ' (' + fmtMoney(rec.prix) + ' ' + CURRENCY + ').', 'ok');
    });

    document.getElementById('cancelEditBtn').addEventListener('click', resetProductForm);
    document.getElementById('catalogSearch').addEventListener('input', renderCatalogue);

    document.getElementById('importJsonFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { importJsonText(String(reader.result || '')); };
      reader.readAsText(file);
      this.value = '';
    });

    document.getElementById('togglePasteBtn').addEventListener('click', function () {
      var box = document.getElementById('pasteJsonBox');
      box.className = box.className === 'hidden' ? '' : 'hidden';
    });
    document.getElementById('applyPasteJsonBtn').addEventListener('click', function () {
      importJsonText(document.getElementById('pasteJsonInput').value);
      document.getElementById('pasteJsonInput').value = '';
      document.getElementById('pasteJsonBox').className = 'hidden';
    });

    document.getElementById('exportJsonBtn').addEventListener('click', function () {
      var arr = Object.keys(state.catalogue).map(function (k) { return state.catalogue[k]; });
      downloadFile('catalogue_' + CONFIG.roomId + '.json', JSON.stringify(arr, null, 2), 'application/json;charset=utf-8');
      showNotice('catalogueFeedback', 'Catalogue JSON exporté.', 'ok');
    });

    document.getElementById('exportSalesJsonBtn').addEventListener('click', function () {
      downloadFile('ventes_' + CONFIG.roomId + '.json', JSON.stringify(state.sales, null, 2), 'application/json;charset=utf-8');
      showNotice('historyFeedback', 'Historique des ventes exporté en JSON.', 'ok');
    });

    document.getElementById('clearSalesBtn').addEventListener('click', function () {
      var btn = this;
      if (!state.clearSalesArmed) {
        state.clearSalesArmed = true;
        btn.textContent = 'Confirmer ?';
        state.clearSalesTimer = setTimeout(function () {
          state.clearSalesArmed = false;
          btn.textContent = 'Effacer';
        }, 4000);
        return;
      }
      if (state.clearSalesTimer) clearTimeout(state.clearSalesTimer);
      state.clearSalesArmed = false;
      btn.textContent = 'Effacer';
      state.sales = [];
      persistSales();
      renderSales();
      showNotice('historyFeedback', 'Historique local effacé.', 'info');
    });

    // Pre-unlock Web Audio on first gesture for zero-latency scan beep
    document.addEventListener('pointerdown', unlockAudioCtx, {once: true, passive: true});
    document.addEventListener('keydown', unlockAudioCtx, {once: true, passive: true});

    // Global hardware barcode/QR wedge listener (USB / Bluetooth douchette)
    var wedgeBuf = '';
    var wedgeLast = 0;
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      var tag = t && t.tagName ? t.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      var caisseTab = document.getElementById('tab-caisse');
      if (caisseTab && caisseTab.className.indexOf('hidden') !== -1) return;

      var now = Date.now();
      if (now - wedgeLast > 120) wedgeBuf = '';
      wedgeLast = now;

      if (e.key === 'Enter') {
        var code = wedgeBuf.trim();
        wedgeBuf = '';
        if (code.length >= 2) {
          e.preventDefault();
          unlockAudioCtx();
          ajouterArticle(code);
        }
        return;
      }
      if (e.key && e.key.length === 1) {
        wedgeBuf += e.key;
      }
    });
  }

  loadInitialData();
  bindEvents();
  renderShortCodes();
  renderCart();
  renderCatalogue();
  renderSales();
  focusBarcode();
})();
</script>
</body>
</html>`;
}
