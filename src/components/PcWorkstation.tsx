import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Html5Qrcode, Html5QrcodeSupportedFormats} from 'html5-qrcode';
import {
  Barcode,
  Camera,
  CameraOff,
  Check,
  ClipboardCopy,
  Download,
  FileJson,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  Monitor,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Search,
  ShoppingCart,
  Smartphone,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  Product,
  RoomState,
  SaleRecord,
  ScanEvent,
} from '../types';
import type {SocketStatus} from '../hooks/useRoomSocket';
import {formatMoney, formatTime, unlockAudio} from '../utils/audio';
import {exportCartToExcelCsv, exportSalesToExcelCsv} from '../utils/excelExport';
import {createImageThumbnailDataUrl} from '../utils/imageThumbnail';
import {PWAInstallButton} from './PWAInstallButton';
import {useSecretOwnerTrigger} from '../hooks/useSecretOwnerTrigger';
import {
  isImageDataUrl,
  parseProductJsonInput,
  productToFrenchJson,
  productToProduitSchema,
  saleToVenteSchema,
} from '../utils/productJson';
import {
  neutralizeVideoHandlers,
  observeAndNeutralizeVideoHandlers,
  safeDetachVideoSurface,
  waitForVideoSurfaceSettled,
} from '../utils/safeCameraCleanup';
import {QrCodeCanvas} from './QrCodeCanvas';

type PcTab = 'caisse' | 'catalogue' | 'pont' | 'historique';

interface PcWorkstationProps {
  roomId: string;
  roomState: RoomState | null;
  status: SocketStatus;
  lastScan: ScanEvent | null;
  lastCompletedSale: SaleRecord | null;
  autoCopyClipboard: boolean;
  onToggleAutoCopy: (val: boolean) => void;
  onSwitchToScanner: () => void;
  onChangeRoom: (newRoomId: string) => void;
  onEmitScan: (code: string, format?: string) => void;
  onAddToCart: (productId: string, quantity?: number) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onClearCart: () => void;
  onCheckoutSale: (
    amountPaid: number,
    paymentMethod: 'Espèces' | 'Carte' | 'Mobile',
    source?: 'Android' | 'PC'
  ) => void;
  onUpsertProduct: (product: Omit<Product, 'id'> & {id?: string}) => void;
  onImportProductsJson: (items: Array<Omit<Product, 'id'> & {id?: string}>) => void;
  onDeleteProduct: (productId: string) => void;
  onUpdateSettings: (settings: {currency?: CurrencyCode; autoAddToCart?: boolean}) => void;
  onClearScans: () => void;
  onOpenClientActivation?: () => void;
  onOpenOwnerSpace?: () => void;
}

export function PcWorkstation({
  roomId,
  roomState,
  status,
  lastScan,
  lastCompletedSale,
  autoCopyClipboard,
  onToggleAutoCopy,
  onSwitchToScanner,
  onChangeRoom,
  onEmitScan,
  onAddToCart,
  onUpdateCartQty,
  onRemoveFromCart,
  onClearCart,
  onCheckoutSale,
  onUpsertProduct,
  onImportProductsJson,
  onDeleteProduct,
  onUpdateSettings,
  onClearScans,
  onOpenClientActivation,
  onOpenOwnerSpace,
}: PcWorkstationProps) {
  const [activeTab, setActiveTab] = useState<PcTab>('caisse');
  const handleSecretTap = useSecretOwnerTrigger(() => onOpenOwnerSpace?.());
  const [showPairing, setShowPairing] = useState<boolean>(true);
  const [roomInput, setRoomInput] = useState<string>(roomId);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedCmd, setCopiedCmd] = useState<boolean>(false);

  // Caisse state
  const [manualCode, setManualCode] = useState<string>('');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Tous');
  const [paymentMethod, setPaymentMethod] = useState<'Espèces' | 'Carte' | 'Mobile'>('Espèces');
  const [amountPaidInput, setAmountPaidInput] = useState<string>('');

  // Catalogue state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [formRef, setFormRef] = useState<string>('');
  const [formBarcode, setFormBarcode] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formBrand, setFormBrand] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Boissons');
  const [formPrice, setFormPrice] = useState<string>('');
  const [formStock, setFormStock] = useState<string>('20');
  const [formExpiryDate, setFormExpiryDate] = useState<string>('');
  const [formPhotoRef, setFormPhotoRef] = useState<string>('');
  const [formStatus, setFormStatus] = useState<string>('en_stock');
  const [qrPreviewProduct, setQrPreviewProduct] = useState<Product | null>(null);
  const [showJsonImport, setShowJsonImport] = useState<boolean>(false);
  const [jsonImportText, setJsonImportText] = useState<string>('');
  const [jsonImportError, setJsonImportError] = useState<string | null>(null);

  // Product photo thumbnail input
  const formPhotoFileRef = useRef<HTMLInputElement | null>(null);

  // Historique state
  const [historySubTab, setHistorySubTab] = useState<'scans' | 'sales'>('scans');

  // Inline PC Camera state (Caisse)
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const [showChangeBanner, setShowChangeBanner] = useState<boolean>(false);
  const [pcCamOpen, setPcCamOpen] = useState<boolean>(false);
  const [pcCamActive, setPcCamActive] = useState<boolean>(false);
  const [pcCamError, setPcCamError] = useState<string | null>(null);
  const pcCamInstanceRef = useRef<Html5Qrcode | null>(null);
  const pcVideoObserverCleanupRef = useRef<(() => void) | null>(null);
  const pcCamQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pcCamSessionRef = useRef<number>(0);
  const pcLastDecodedRef = useRef<{code: string; at: number}>({code: '', at: 0});
  const pcMountedRef = useRef<boolean>(true);

  const mobileUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?mode=scanner&room=${roomId}`;
  }, [roomId]);

  const wsUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }, []);

  const currency: CurrencyCode = roomState?.currency ?? 'DA';
  const products = useMemo(() => roomState?.products ?? [], [roomState?.products]);
  const cart = roomState?.cart ?? [];
  const scans = roomState?.scans ?? [];
  const sales = roomState?.sales ?? [];
  const presence = roomState?.presence ?? {pcCount: 0, mobileCount: 0};

  // Sync catalog dictionary backup into localStorage (monCatalogue)
  useEffect(() => {
    if (products.length === 0) return;
    try {
      const dict: Record<string, {nom: string; prix: number; ref?: string; stock: number}> = {};
      for (const p of products) {
        dict[p.barcode] = {
          nom: p.name,
          prix: p.price,
          ...(p.ref ? {ref: p.ref} : {}),
          stock: p.stock,
        };
      }
      localStorage.setItem('monCatalogue', JSON.stringify(dict));
    } catch {
      // Ignore storage quota errors (e.g. large base64 payloads)
    }
  }, [products]);

  const stopPcCameraInternal = useCallback(async () => {
    const inst = pcCamInstanceRef.current;
    pcCamInstanceRef.current = null;
    if (pcVideoObserverCleanupRef.current) {
      pcVideoObserverCleanupRef.current();
      pcVideoObserverCleanupRef.current = null;
    }
    neutralizeVideoHandlers('pc-caisse-qr-region');
    if (inst) {
      try {
        await waitForVideoSurfaceSettled('pc-caisse-qr-region');
        neutralizeVideoHandlers('pc-caisse-qr-region');
        if (inst.isScanning) await inst.stop();
      } catch {
        // Ignore stop errors
      }
      safeDetachVideoSurface('pc-caisse-qr-region');
      try {
        inst.clear();
      } catch {
        // Ignore clear errors
      }
    } else {
      safeDetachVideoSurface('pc-caisse-qr-region');
    }
    if (pcMountedRef.current) {
      setPcCamActive(false);
    }
  }, []);

  const stopPcCamera = useCallback(() => {
    pcCamSessionRef.current += 1;
    pcCamQueueRef.current = pcCamQueueRef.current.then(stopPcCameraInternal, stopPcCameraInternal);
    return pcCamQueueRef.current;
  }, [stopPcCameraInternal]);

  const startPcCamera = useCallback(() => {
    const sessionId = ++pcCamSessionRef.current;
    setPcCamError(null);
    pcCamQueueRef.current = pcCamQueueRef.current.then(async () => {
      await stopPcCameraInternal();
      if (!pcMountedRef.current || pcCamSessionRef.current !== sessionId) return;
      if (!document.getElementById('pc-caisse-qr-region')) return;

      try {
        const inst = new Html5Qrcode('pc-caisse-qr-region', {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.UPC_A,
          ],
          verbose: false,
        });
        pcCamInstanceRef.current = inst;
        if (pcVideoObserverCleanupRef.current) {
          pcVideoObserverCleanupRef.current();
        }
        pcVideoObserverCleanupRef.current = observeAndNeutralizeVideoHandlers('pc-caisse-qr-region');
        await inst.start(
          {facingMode: 'environment'},
          {fps: 10, qrbox: {width: 220, height: 140}},
          (decodedText) => {
            const clean = decodedText.trim();
            const now = Date.now();
            if (!clean) return;
            if (pcLastDecodedRef.current.code === clean && now - pcLastDecodedRef.current.at < 1800) {
              return;
            }
            pcLastDecodedRef.current = {code: clean, at: now};
            onEmitScan(clean, 'Caméra PC');
          },
          () => {}
        );
        neutralizeVideoHandlers('pc-caisse-qr-region');
        if (!pcMountedRef.current || pcCamSessionRef.current !== sessionId) {
          await stopPcCameraInternal();
          return;
        }
        setPcCamActive(true);
      } catch {
        await stopPcCameraInternal();
        if (pcMountedRef.current && pcCamSessionRef.current === sessionId) {
          setPcCamError('Webcam indisponible ou accès refusé. Utilisez le scan mobile ou la saisie clavier.');
        }
      }
    });
  }, [onEmitScan, stopPcCameraInternal]);

  useEffect(() => {
    pcMountedRef.current = true;
    return () => {
      pcMountedRef.current = false;
      void stopPcCamera();
    };
  }, [stopPcCamera]);

  useEffect(() => {
    const handleUnlock = () => unlockAudio();
    window.addEventListener('pointerdown', handleUnlock, {passive: true, once: true});
    window.addEventListener('keydown', handleUnlock, {passive: true, once: true});
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'caisse') return;
    let buffer = '';
    let lastKeyAt = 0;

    const handleWedgeKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      if (now - lastKeyAt > 120) {
        buffer = '';
      }
      lastKeyAt = now;

      if (e.key === 'Enter') {
        const clean = buffer.trim();
        buffer = '';
        if (clean.length >= 2) {
          e.preventDefault();
          unlockAudio();
          onEmitScan(clean, 'Douchette clavier');
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleWedgeKey);
    return () => window.removeEventListener('keydown', handleWedgeKey);
  }, [activeTab, onEmitScan]);

  useEffect(() => {
    if (!pcCamOpen || activeTab !== 'caisse') {
      void stopPcCamera();
      return;
    }
    const timer = window.setTimeout(() => {
      void startPcCamera();
    }, 120);
    return () => {
      window.clearTimeout(timer);
      void stopPcCamera();
    };
  }, [pcCamOpen, activeTab, startPcCamera, stopPcCamera]);

  const categories = useMemo(() => {
    const set = new Set<string>(['Tous']);
    products.forEach((p) => set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = categoryFilter === 'Tous' || p.category === categoryFilter;
      const matchesQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  }, [products, catalogSearch, categoryFilter]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [cart]
  );
  const cartItemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );
  const hasAmountEntered = amountPaidInput.trim() !== '';
  const rawEnteredAmount = Number(amountPaidInput);
  const parsedAmountPaid =
    hasAmountEntered && Number.isFinite(rawEnteredAmount) ? rawEnteredAmount : cartTotal;
  const isInsufficientCash =
    paymentMethod === 'Espèces' && cartTotal > 0 && hasAmountEntered && parsedAmountPaid < cartTotal;
  const changeDue = Math.max(0, parsedAmountPaid - cartTotal);
  const missingAmount = isInsufficientCash ? cartTotal - parsedAmountPaid : 0;

  useEffect(() => {
    if (activeTab === 'caisse') {
      barcodeInputRef.current?.focus();
    }
  }, [activeTab]);

  useEffect(() => {
    if (lastCompletedSale) {
      setShowChangeBanner(true);
    }
  }, [lastCompletedSale]);

  const handleCopyMobileUrl = async () => {
    try {
      await navigator.clipboard.writeText(mobileUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyPipCmd = async () => {
    try {
      await navigator.clipboard.writeText('pip install websocket-client pyautogui');
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleManualScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    const jsonItems = parseProductJsonInput(trimmed);
    if (jsonItems.length > 0) {
      onImportProductsJson(jsonItems);
      onEmitScan(jsonItems[0].barcode, 'Import JSON PC');
      setManualCode('');
      return;
    }
    onEmitScan(trimmed, 'Saisie PC');
    setManualCode('');
  };

  const handleRoomSwitch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned) {
      onChangeRoom(cleaned);
    }
  };

  const handleQuickCreateFromScan = (code: string) => {
    setEditingProductId(null);
    setFormRef('');
    setFormBarcode(code);
    setFormName('');
    setFormBrand('');
    setFormCategory('Divers');
    setFormPrice('');
    setFormStock('10');
    setFormExpiryDate('');
    setFormPhotoRef('');
    setFormStatus('en_stock');
    setActiveTab('catalogue');
  };

  const handleStartEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setFormRef(p.ref ?? '');
    setFormBarcode(p.barcode);
    setFormName(p.name);
    setFormBrand(p.brand ?? '');
    setFormCategory(p.category);
    setFormPrice(String(p.price));
    setFormStock(String(p.stock));
    setFormExpiryDate(p.expiryDate ?? '');
    setFormPhotoRef(p.photoRef ?? '');
    setFormStatus(p.status ?? 'en_stock');
  };

  const handleResetProductForm = () => {
    setEditingProductId(null);
    setFormRef('');
    setFormBarcode('');
    setFormName('');
    setFormBrand('');
    setFormCategory('Boissons');
    setFormPrice('');
    setFormStock('20');
    setFormExpiryDate('');
    setFormPhotoRef('');
    setFormStatus('en_stock');
  };

  const handleSubmitProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formBarcode.trim() || !formName.trim()) return;
    onUpsertProduct({
      id: editingProductId ?? undefined,
      ref: formRef.trim() || undefined,
      barcode: formBarcode.trim(),
      name: formName.trim(),
      brand: formBrand.trim() || undefined,
      category: formCategory.trim() || 'Divers',
      price: Math.max(0, Number(formPrice) || 0),
      stock: Math.max(0, Math.round(Number(formStock) || 0)),
      expiryDate: formExpiryDate.trim() || undefined,
      photoRef: formPhotoRef.trim() || undefined,
      status: formStatus,
    });
    handleResetProductForm();
  };

  const handleAttachPhotoThumbnail = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const thumb = await createImageThumbnailDataUrl(file);
      setFormPhotoRef(thumb);
    } catch {
      setFormPhotoRef(file.name);
    }
  };

  const handleImportJsonSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const items = parseProductJsonInput(jsonImportText);
    if (items.length === 0) {
      setJsonImportError('Format JSON invalide ou champ "barcode" / "code_barre" manquant.');
      return;
    }
    onImportProductsJson(items);
    setJsonImportError(null);
    setJsonImportText('');
    setShowJsonImport(false);
  };

  const handleExportCatalogJson = () => {
    const payload = products.map(productToFrenchJson);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalogue_${roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSalesJson = () => {
    const payload = {
      produits: products.map(productToProduitSchema),
      ventes: sales.map(saleToVenteSchema),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ventes_${roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCheckout = () => {
    if (cart.length === 0 || isInsufficientCash) return;
    onCheckoutSale(parsedAmountPaid, paymentMethod);
    setAmountPaidInput('');
    barcodeInputRef.current?.focus();
  };

  const handleResetSale = () => {
    onClearCart();
    setAmountPaidInput('');
    setShowChangeBanner(false);
    barcodeInputRef.current?.focus();
  };

  const handleExportScansCsv = () => {
    const header = 'Horodatage,Code,Format,Source,Produit,Prix,AjouteAuPanier\n';
    const rows = scans
      .map((s) =>
        [
          s.timestamp,
          `"${s.code.replace(/"/g, '""')}"`,
          `"${s.format}"`,
          s.source,
          `"${(s.matchedProductName ?? 'Inconnu').replace(/"/g, '""')}"`,
          s.matchedPrice ?? '',
          s.addedToCart ? 'Oui' : 'Non',
        ].join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scans_${roomId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 sticky top-0 z-30">
        <button
          type="button"
          onClick={handleSecretTap}
          className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 select-none cursor-default focus:outline-none"
        >
          ScanBridge
        </button>

        <nav className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              {id: 'caisse', label: 'Caisse'},
              {id: 'catalogue', label: 'Catalogue'},
              {id: 'pont', label: 'Pont Clavier PC'},
              {id: 'historique', label: 'Historique'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === item.id
                  ? 'border-sky-600 text-slate-950'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onSwitchToScanner}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Smartphone className="w-4 h-4" />
            <span>Mode Scanner</span>
          </button>
        </div>
      </header>

      {/* Workspace Connection Toolbar */}
      <div className="bg-white border-b border-slate-200 px-6 py-3">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center gap-2 font-medium text-slate-800">
              <span
                className={`w-2 h-2 rounded-full ${
                  status === 'connected' ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
              <span>{status === 'connected' ? 'Relais actif' : 'Connexion...'}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-600">
              Salon <strong className="font-mono-num text-slate-950">{roomId}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-600 tabular-nums">
              {presence.mobileCount > 0
                ? `${presence.mobileCount} téléphone connecté`
                : 'Aucun téléphone connecté'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-500 tabular-nums">{presence.pcCount} poste PC</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleRoomSwitch} className="flex items-center gap-1.5">
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                maxLength={8}
                aria-label="Code salon"
                placeholder="Code salon"
                className="w-28 px-2.5 py-1.5 text-xs font-mono-num uppercase bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Rejoindre
              </button>
            </form>

            <PWAInstallButton variant="light" />

            <button
              type="button"
              onClick={handleCopyMobileUrl}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Lien copié' : 'Copier lien Android'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPairing((prev) => !prev)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                showPairing
                  ? 'bg-sky-50 text-sky-700 border border-sky-200'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{showPairing ? 'Masquer QR appairage' : 'Connecter téléphone'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Pairing Panel */}
        {showPairing && (
          <div className="max-w-[1400px] mx-auto mt-3 pt-3 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row items-center gap-5 min-w-0">
              <QrCodeCanvas
                value={mobileUrl}
                size={132}
                alt="QR code d'appairage téléphone Android"
                className="shrink-0 mx-auto"
              />
              <div className="space-y-1.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Connecter votre téléphone Android comme douchette sans fil
                </h2>
                <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                  Scannez ce code QR avec l’appareil photo de votre téléphone Android (ou ouvrez le lien
                  copié dans Chrome). Tous les codes QR et codes-barres scannés apparaîtront
                  instantanément sur ce poste PC.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
                  <span>
                    Code salon : <strong className="font-mono-num text-slate-900">{roomId}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num truncate max-w-md">{mobileUrl}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('pont')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Installer pont clavier PC</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPairing(false)}
                aria-label="Fermer le panneau d'appairage"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto p-6">
        {activeTab === 'caisse' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Scanner Input + Last Scan + Catalog */}
            <div className="lg:col-span-8 space-y-5">
              {/* Scan Input & Quick Settings */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <form onSubmit={handleManualScanSubmit} className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={barcodeInputRef}
                      id="barcodeInput"
                      type="text"
                      autoFocus
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder="Scanner ou taper code-barres (ex: 6130, 6132, 1234)..."
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setPcCamOpen((prev) => !prev)}
                    className={`px-3.5 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 ${
                      pcCamOpen
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {pcCamOpen ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                    <span>{pcCamOpen ? 'Fermer caméra' : 'Caméra PC'}</span>
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Scanner / Ajouter
                  </button>
                </form>

                {pcCamOpen && (
                  <div className="bg-slate-950 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>{pcCamActive ? 'Caméra PC active — visez un code-barres' : 'Démarrage caméra...'}</span>
                      <button
                        type="button"
                        onClick={() => setPcCamOpen(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        Fermer
                      </button>
                    </div>
                    <div
                      id="pc-caisse-qr-region"
                      className="w-full max-w-md mx-auto aspect-[16/9] rounded-lg overflow-hidden bg-slate-900"
                    />
                    {pcCamError && (
                      <p className="text-xs text-amber-400 text-center">{pcCamError}</p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roomState?.autoAddToCart ?? true}
                        onChange={(e) => onUpdateSettings({autoAddToCart: e.target.checked})}
                        className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Ajout automatique au ticket</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoCopyClipboard}
                        onChange={(e) => onToggleAutoCopy(e.target.checked)}
                        className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Copier chaque scan dans le presse-papier</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                    {(['DA', 'EUR', 'USD'] as CurrencyCode[]).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => onUpdateSettings({currency: cur})}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                          currency === cur
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Last Scan Banner */}
              {lastScan && (
                <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        lastScan.matchedProductId
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      <QrCode className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {lastScan.matchedProductName ?? 'Code non référencé dans le catalogue'}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span className="font-mono-num text-slate-700">{lastScan.code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{lastScan.source === 'mobile' ? 'Reçu d’Android' : 'Saisi sur PC'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{formatTime(lastScan.timestamp)}</span>
                      </div>
                    </div>
                  </div>

                  {lastScan.matchedProductId ? (
                    <span className="text-sm font-semibold font-mono-num text-emerald-700 whitespace-nowrap">
                      {formatMoney(lastScan.matchedPrice ?? 0, currency)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleQuickCreateFromScan(lastScan.code)}
                      className="px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Créer ce produit
                    </button>
                  )}
                </div>
              )}

              {/* Catalog Filter & Grid */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          categoryFilter === cat
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="relative sm:w-64 shrink-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Rechercher produit..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <p className="text-sm text-slate-600">Aucun produit ne correspond à votre recherche.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogSearch('');
                        setCategoryFilter('Tous');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 rounded-lg"
                    >
                      Réinitialiser les filtres
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {filteredProducts.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => onAddToCart(product.id, 1)}
                        className="text-left p-3.5 rounded-xl border border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/30 transition-colors flex flex-col justify-between gap-2.5 group"
                      >
                        <div className="flex items-start gap-2.5">
                          {isImageDataUrl(product.photoRef) && (
                            <img
                              src={product.photoRef}
                              alt={product.name}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-slate-900 group-hover:text-sky-900 line-clamp-1">
                              {product.name}
                            </div>
                            <div className="mt-1 text-xs text-slate-500 flex items-center gap-1.5">
                              <span>{product.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">Stock {product.stock}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                          <span className="text-xs font-mono-num text-slate-400">{product.barcode}</span>
                          <span className="text-sm font-bold font-mono-num text-slate-950">
                            {formatMoney(product.price, currency)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Active POS Ticket */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 lg:sticky lg:top-20">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-slate-700" />
                  <h2 className="text-base font-semibold text-slate-950">Ticket en cours</h2>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {cartItemCount} {cartItemCount > 1 ? 'articles' : 'article'}
                </span>
              </div>

              {cart.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700">Le ticket est vide</p>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                    Scannez un code-barres avec votre téléphone Android ou cliquez sur un produit du
                    catalogue pour démarrer l’encaissement.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto pr-1">
                  {cart.map((item) => {
                    const matchedProduct = products.find((p) => p.id === item.productId);
                    const thumbUrl = isImageDataUrl(matchedProduct?.photoRef)
                      ? matchedProduct?.photoRef
                      : undefined;
                    return (
                    <div key={item.productId} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {thumbUrl && (
                          <img
                            src={thumbUrl}
                            alt={item.name}
                            className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
                          <div className="text-xs text-slate-500 font-mono-num">
                            {formatMoney(item.unitPrice, currency)} × {item.quantity}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateCartQty(item.productId, -1)}
                          aria-label="Diminuer quantité"
                          className="w-7 h-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-medium text-slate-700 flex items-center justify-center"
                        >
                          -
                        </button>
                        <span className="w-6 text-center text-xs font-mono-num font-semibold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateCartQty(item.productId, 1)}
                          aria-label="Augmenter quantité"
                          className="w-7 h-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-medium text-slate-700 flex items-center justify-center"
                        >
                          +
                        </button>
                      </div>

                      <div className="text-right shrink-0 w-24">
                        <div className="text-sm font-semibold font-mono-num text-slate-950">
                          {formatMoney(item.unitPrice * item.quantity, currency)}
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveFromCart(item.productId)}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          Retirer
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}

              {/* Totals & Payment */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-medium text-slate-600">Total à payer</span>
                  <span className="text-2xl font-bold font-mono-num text-slate-950">
                    {formatMoney(cartTotal, currency)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(['Espèces', 'Carte', 'Mobile'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`py-2 text-xs font-medium rounded-lg border transition-colors ${
                        paymentMethod === method
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                {paymentMethod === 'Espèces' && cartTotal > 0 && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="cashReceived"
                          className="block text-[11px] text-slate-500 mb-1"
                        >
                          Argent reçu ({currency})
                        </label>
                        <input
                          id="cashReceived"
                          type="number"
                          min={0}
                          step="any"
                          value={amountPaidInput}
                          onChange={(e) => setAmountPaidInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !isInsufficientCash) {
                              e.preventDefault();
                              handleCheckout();
                            }
                          }}
                          placeholder={String(cartTotal)}
                          className={`w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border rounded-lg focus:outline-none focus:ring-2 ${
                            isInsufficientCash
                              ? 'border-rose-300 focus:ring-rose-500'
                              : 'border-slate-200 focus:ring-sky-500'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          {isInsufficientCash ? 'Montant manquant' : 'Monnaie à rendre'}
                        </label>
                        <div
                          className={`px-3 py-2 text-sm font-mono-num font-semibold border rounded-lg ${
                            isInsufficientCash
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : 'bg-slate-100 border-slate-200 text-slate-900'
                          }`}
                        >
                          {formatMoney(isInsufficientCash ? missingAmount : changeDue, currency)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAmountPaidInput(String(cartTotal))}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        Exact
                      </button>
                      {(currency === 'DA' ? [500, 1000, 2000] : [10, 20, 50]).map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          onClick={() => setAmountPaidInput(String(bill))}
                          className="px-2.5 py-1 text-[11px] font-mono-num font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                        >
                          {bill} {currency}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={cart.length === 0 || isInsufficientCash}
                    onClick={handleCheckout}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-lg transition-colors"
                  >
                    Calculer Rendu &amp; Valider
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={cart.length === 0}
                      onClick={() => exportCartToExcelCsv(cart, currency, roomId)}
                      title="Exporter le panier pour Excel"
                      className="flex-1 py-2 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                      <span>Exporter Excel</span>
                    </button>
                    <button
                      type="button"
                      disabled={cart.length === 0 && !showChangeBanner}
                      onClick={handleResetSale}
                      className="flex-1 py-2 px-3 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Nouvelle vente
                    </button>
                  </div>
                </div>
              </div>

              {lastCompletedSale && showChangeBanner && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="text-xs text-emerald-900">
                      <div className="font-semibold">
                        À rendre :{' '}
                        <span className="font-mono-num text-sm">
                          {formatMoney(lastCompletedSale.changeDue, lastCompletedSale.currency)}
                        </span>
                      </div>
                      <div className="text-[11px] text-emerald-700 font-mono-num">
                        {lastCompletedSale.receiptNumber} · Total{' '}
                        {formatMoney(lastCompletedSale.total, lastCompletedSale.currency)} · Reçu{' '}
                        {formatMoney(lastCompletedSale.amountPaid, lastCompletedSale.currency)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-2.5 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 hover:bg-emerald-100 rounded-md inline-flex items-center gap-1 shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Imprimer</span>
                    </button>
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}

        {activeTab === 'catalogue' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add/Edit Product Form */}
            <form
              onSubmit={handleSubmitProduct}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-950">
                  {editingProductId ? 'Modifier le produit' : 'Nouveau produit'}
                </h2>
                {editingProductId && (
                  <button
                    type="button"
                    onClick={handleResetProductForm}
                    className="text-xs text-slate-500 hover:text-slate-900"
                  >
                    Annuler
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Référence (ref)
                    </label>
                    <input
                      type="text"
                      value={formRef}
                      onChange={(e) => setFormRef(e.target.value)}
                      placeholder="produit_001"
                      className="w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Code-barres / QR
                    </label>
                    <input
                      type="text"
                      required
                      value={formBarcode}
                      onChange={(e) => setFormBarcode(e.target.value)}
                      placeholder="6132004000015"
                      className="w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nom du produit
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Ex: Jus Pomme 1L"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Marque</label>
                    <input
                      type="text"
                      value={formBrand}
                      onChange={(e) => setFormBrand(e.target.value)}
                      placeholder="Ex: Ifri, Danone..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                    <input
                      type="text"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="Alimentaire, Hygiène..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Prix ({currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      required
                      value={formPrice}
                      onChange={(e) => setFormPrice(e.target.value)}
                      placeholder="250"
                      className="w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Stock</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={formStock}
                      onChange={(e) => setFormStock(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Péremption (YYYY-MM-DD)
                    </label>
                    <input
                      type="text"
                      value={formExpiryDate}
                      onChange={(e) => setFormExpiryDate(e.target.value)}
                      placeholder="2026-12-30"
                      className="w-full px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                    <select
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="en_stock">en_stock</option>
                      <option value="stock_faible">stock_faible</option>
                      <option value="rupture">rupture</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Photo / Réf. photo (base64 ou fichier)
                  </label>
                  <div className="flex items-center gap-2">
                    {isImageDataUrl(formPhotoRef) && (
                      <img
                        src={formPhotoRef}
                        alt="Aperçu produit"
                        className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    )}
                    <input
                      type="text"
                      value={formPhotoRef}
                      onChange={(e) => setFormPhotoRef(e.target.value)}
                      placeholder="capture_01.jpg ou data:image/jpeg;base64,..."
                      className="flex-1 min-w-0 px-3 py-2 text-sm font-mono-num bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <input
                      ref={formPhotoFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAttachPhotoThumbnail}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => formPhotoFileRef.current?.click()}
                      title="Joindre une photo en base64"
                      className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                    >
                      Photo
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>{editingProductId ? 'Enregistrer les modifications' : 'Ajouter au catalogue'}</span>
              </button>
            </form>

            {/* Product Table */}
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">Catalogue produits</h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {products.length} références synchronisées avec votre téléphone
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-52">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Filtrer par nom ou code..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setJsonImportError(null);
                      setShowJsonImport((prev) => !prev);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Importer JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCatalogJson}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    <span>Exporter JSON</span>
                  </button>
                </div>
              </div>

              {showJsonImport && (
                <form
                  onSubmit={handleImportJsonSubmit}
                  className="px-5 py-4 bg-slate-50 border-b border-slate-200 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-800">
                      Collez un objet ou une liste JSON (ref, barcode / code_barre, nom, prix, date_peremption, image / photo_ref)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowJsonImport(false)}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Fermer
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    value={jsonImportText}
                    onChange={(e) => setJsonImportText(e.target.value)}
                    placeholder={`{\n  "ref": "produit_id_unique",\n  "barcode": "6130184003741",\n  "nom": "Lait",\n  "prix": 120,\n  "date_peremption": "2026-12-30",\n  "image": "data:image/jpeg;base64,..."\n}`}
                    className="w-full p-3 text-xs font-mono-num bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {jsonImportError && (
                    <p className="text-xs text-rose-600">{jsonImportError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                    >
                      Importer dans le catalogue
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Code-barres</th>
                      <th className="py-2.5 px-4">Produit</th>
                      <th className="py-2.5 px-4">Statut / Métadonnées</th>
                      <th className="py-2.5 px-4 text-right">Prix</th>
                      <th className="py-2.5 px-4 text-right">Stock</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredProducts.map((p) => {
                      const needsCompletion = p.name === 'Nom_A_Completer' || p.price === 0;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">{p.barcode}</td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5">
                              {isImageDataUrl(p.photoRef) && (
                                <img
                                  src={p.photoRef}
                                  alt={p.name}
                                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                                />
                              )}
                              <div>
                                <div className="font-medium text-slate-900">{p.name}</div>
                                <div className="text-xs text-slate-500">
                                  {[p.ref, p.brand, p.category].filter(Boolean).join(' · ')}
                                  {needsCompletion && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="text-amber-700 font-medium">À vérifier</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-500">
                            <div className="font-mono-num text-slate-700">
                              {p.status ?? 'en_stock'}
                              {p.expiryDate ? ` · Exp. ${p.expiryDate}` : ''}
                            </div>
                            {(p.dateAdded || (p.photoRef && !isImageDataUrl(p.photoRef)) || isImageDataUrl(p.photoRef)) && (
                              <div className="font-mono-num text-[11px] text-slate-400">
                                {[
                                  p.dateAdded,
                                  p.photoRef
                                    ? isImageDataUrl(p.photoRef)
                                      ? 'Photo base64'
                                      : p.photoRef
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                            {formatMoney(p.price, currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">{p.stock}</td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setQrPreviewProduct(p)}
                                title="Afficher étiquette QR"
                                className="p-1.5 text-slate-500 hover:text-sky-700 rounded-md hover:bg-sky-50"
                              >
                                <QrCode className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditProduct(p)}
                                title="Modifier"
                                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                title="Supprimer"
                                className="p-1.5 text-slate-500 hover:text-rose-600 rounded-md hover:bg-rose-50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'pont' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-950">
                  Pont Clavier PC vers votre logiciel de caisse externe
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Si vous utilisez déjà un logiciel de caisse bureau sur Windows, Mac ou Linux, ce
                  script Python léger écoute ce salon en temps réel et simule la frappe clavier de
                  chaque code scanné depuis votre téléphone Android (comme une douchette USB).
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href={`/api/bridge-script/${roomId}`}
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>Télécharger scanbridge_pc_{roomId}.py</span>
                  </a>

                  <a
                    href={`/api/offline-caisse/${roomId}`}
                    download="caisse.html"
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>Télécharger caisse.html (hors ligne)</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyPipCmd}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    {copiedCmd ? <Check className="w-4 h-4 text-emerald-600" /> : <ClipboardCopy className="w-4 h-4" />}
                    <span>{copiedCmd ? 'Commande copiée' : 'Copier pip install'}</span>
                  </button>
                </div>

                <p className="text-xs text-slate-500">
                  Le fichier <span className="font-mono-num text-slate-700">caisse.html</span>{' '}
                  embarque votre catalogue actuel ({products.length} produits) et fonctionne sans
                  internet — idéal à copier dans{' '}
                  <span className="font-mono-num text-slate-700">/sdcard/Download/caisse.html</span>{' '}
                  sur Android.
                </p>

                <div className="bg-slate-950 text-slate-100 rounded-xl p-4 font-mono-num text-xs space-y-2 overflow-x-auto">
                  <div className="text-slate-400">1. Installer les dépendances sur votre PC :</div>
                  <div className="text-sky-300">pip install websocket-client pyautogui</div>
                  <div className="text-slate-400 pt-2">2. Lancer le pont clavier relié à votre salon :</div>
                  <div className="text-emerald-300">python scanbridge_pc_{roomId}.py</div>
                  <div className="text-slate-400 pt-2">Serveur WebSocket configuré :</div>
                  <div className="text-slate-200 break-all">{wsUrl}</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Monitor className="w-5 h-5 text-slate-700" />
                <h2 className="text-base font-semibold text-slate-950">
                  Afficher et piloter l’écran Android sur PC (scrcpy)
                </h2>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">
                Pour voir l’écran de votre téléphone directement sur votre moniteur PC sans latence
                et cliquer à la souris :
              </p>

              <ol className="space-y-2.5 text-sm text-slate-700 list-decimal list-inside">
                <li>
                  Sur Android : activez les <strong>Options pour les développeurs</strong> puis{' '}
                  <strong>Débogage USB</strong>.
                </li>
                <li>
                  Téléchargez <strong>scrcpy</strong> sur votre PC depuis le dépôt officiel GitHub
                  Genymobile.
                </li>
                <li>
                  Branchez le téléphone en USB (ou en Wi-Fi avec{' '}
                  <code className="font-mono-num text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                    adb tcpip 5555
                  </code>
                  ) et lancez{' '}
                  <code className="font-mono-num text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                    scrcpy
                  </code>
                  .
                </li>
                <li>
                  Gardez l’onglet <strong>Mode Scanner</strong> ouvert sur le téléphone : vos scans
                  partent vers le PC tout en restant visibles à l’écran.
                </li>
              </ol>
            </div>

            {onOpenClientActivation && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-slate-900">Activation client</h3>
                  <p className="text-xs text-slate-500">
                    Saisissez votre code d’abonnement annuel pour activer ScanBridge sur ce poste.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenClientActivation}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                  <span>Activer ma licence</span>
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'historique' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('scans')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    historySubTab === 'scans'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Journal des scans ({scans.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('sales')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    historySubTab === 'sales'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tickets encaissés ({sales.length})
                </button>
              </div>

              {historySubTab === 'scans' && scans.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportScansCsv}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exporter CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearScans}
                    className="px-3 py-1.5 text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg"
                  >
                    Effacer
                  </button>
                </div>
              )}

              {historySubTab === 'sales' && sales.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportSalesToExcelCsv(sales, roomId)}
                    className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Exporter Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSalesJson}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    <span>Exporter JSON (Ventes)</span>
                  </button>
                </div>
              )}
            </div>

            {historySubTab === 'scans' ? (
              scans.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Aucun code scanné pour le moment dans ce salon.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Heure</th>
                        <th className="py-2.5 px-4">Code scanné</th>
                        <th className="py-2.5 px-4">Source</th>
                        <th className="py-2.5 px-4">Produit associé</th>
                        <th className="py-2.5 px-4 text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {scans.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono-num text-xs text-slate-500">
                            {formatTime(s.timestamp)}
                          </td>
                          <td className="py-2.5 px-4 font-mono-num font-medium text-slate-900">
                            {s.code}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {s.source === 'mobile' ? 'Téléphone Android' : 'Poste PC'}
                          </td>
                          <td className="py-2.5 px-4 text-sm text-slate-800">
                            {s.matchedProductName ?? 'Code non référencé'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                            {s.matchedPrice !== null ? formatMoney(s.matchedPrice, currency) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : sales.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Aucun ticket encaissé pour le moment.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Ticket</th>
                      <th className="py-2.5 px-4">Heure</th>
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4">Articles</th>
                      <th className="py-2.5 px-4">Paiement</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {sales.map((sale) => (
                      <tr key={sale.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900 inline-flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-slate-400" />
                          <span>{sale.receiptNumber}</span>
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-xs text-slate-500">
                          {formatTime(sale.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">{sale.source}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {sale.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">{sale.paymentMethod}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-bold text-slate-950">
                          {formatMoney(sale.total, sale.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>

      {/* QR Product Label Modal */}
      {qrPreviewProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-sm w-full text-center space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-950">Étiquette QR Produit</h3>
              <button
                type="button"
                onClick={() => setQrPreviewProduct(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-center">
              <QrCodeCanvas
                value={qrPreviewProduct.barcode}
                size={200}
                alt={`Code QR pour ${qrPreviewProduct.name}`}
              />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900">{qrPreviewProduct.name}</div>
              <div className="text-xs font-mono-num text-slate-500">{qrPreviewProduct.barcode}</div>
              <div className="text-base font-bold font-mono-num text-slate-950">
                {formatMoney(qrPreviewProduct.price, currency)}
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Pointez la caméra de votre téléphone Android vers ce code pour tester l’ajout au ticket.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
