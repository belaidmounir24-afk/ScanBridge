import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Html5Qrcode, Html5QrcodeSupportedFormats} from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  Flashlight,
  History,
  ImagePlus,
  KeyRound,
  Link2,
  Monitor,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {Product, RoomState, ScanEvent} from '../types';
import type {SocketStatus} from '../hooks/useRoomSocket';
import {formatMoney, formatTime, playTone} from '../utils/audio';
import {exportDailyReportCsv, type DailyReportOperation} from '../utils/excelExport';
import {isImageDataUrl, parseProductJsonInput} from '../utils/productJson';
import {createImageThumbnailDataUrl} from '../utils/imageThumbnail';
import {PWAInstallButton} from './PWAInstallButton';
import {useSecretOwnerTrigger} from '../hooks/useSecretOwnerTrigger';
import {
  neutralizeVideoHandlers,
  observeAndNeutralizeVideoHandlers,
  safeDetachVideoSurface,
  waitForVideoSurfaceSettled,
} from '../utils/safeCameraCleanup';

const DAILY_OPS_STORAGE_KEY = 'scanbridge_mobile_daily_ops_v1';
const BARCODE_PRICES_STORAGE_KEY = 'scanbridge_barcode_prices_v1';

const SHORT_CODE_ALIASES: Record<string, string> = {
  '6130': '6130184003741',
  '6132': '6130001001029',
  '1234': '6130001001036',
};

interface MemorizedBarcodePrice {
  barcode: string;
  price: number;
  label?: string;
  photoRef?: string;
  updatedAt: string;
}

type BarcodePriceMap = Record<string, MemorizedBarcodePrice>;

interface SaleBoxEntry {
  id: string;
  barcode: string;
  label: string;
  amount: string;
  photoRef?: string;
}

function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeSaleBoxId(): string {
  return `box_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptySaleBoxes(): SaleBoxEntry[] {
  return [
    {id: makeSaleBoxId(), barcode: '', label: '', amount: ''},
    {id: makeSaleBoxId(), barcode: '', label: '', amount: ''},
  ];
}

function normalizeBarcodeKey(raw: string): string {
  return raw.trim().toLowerCase();
}

function loadBarcodePrices(): BarcodePriceMap {
  try {
    const raw = window.localStorage.getItem(BARCODE_PRICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: BarcodePriceMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const barcode = typeof rec.barcode === 'string' && rec.barcode.trim() ? rec.barcode.trim() : k;
      const price = Number(rec.price);
      const validPrice = Number.isFinite(price) && price > 0 ? price : 0;
      const photoRef =
        typeof rec.photoRef === 'string' && isImageDataUrl(rec.photoRef)
          ? rec.photoRef
          : undefined;
      if (!barcode || (validPrice <= 0 && !photoRef)) continue;
      clean[normalizeBarcodeKey(barcode)] = {
        barcode,
        price: validPrice,
        label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : undefined,
        photoRef,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
      };
    }
    return clean;
  } catch {
    return {};
  }
}

function saveBarcodePrices(map: BarcodePriceMap): void {
  try {
    window.localStorage.setItem(BARCODE_PRICES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function parseBoxAmount(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function loadMemorizedOps(): DailyReportOperation[] {
  try {
    const raw = window.localStorage.getItem(DAILY_OPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (op): op is DailyReportOperation =>
        Boolean(op) &&
        typeof op.id === 'string' &&
        typeof op.timestamp === 'string' &&
        typeof op.dateKey === 'string' &&
        Array.isArray(op.items) &&
        typeof op.total === 'number'
    );
  } catch {
    return [];
  }
}

function saveMemorizedOps(ops: DailyReportOperation[]): void {
  try {
    window.localStorage.setItem(DAILY_OPS_STORAGE_KEY, JSON.stringify(ops.slice(0, 1000)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

type MobileTab = 'scanner' | 'historique' | 'liaison';

interface MobileScannerProps {
  roomId: string;
  roomState: RoomState | null;
  status: SocketStatus;
  lastScan: ScanEvent | null;
  onSwitchToPc: () => void;
  onChangeRoom: (newRoomId: string) => void;
  onEmitScan: (code: string, format?: string) => void;
  onImportProductsJson: (items: Array<Omit<Product, 'id'> & {id?: string}>) => void;
  onOpenClientActivation?: () => void;
  onOpenOwnerSpace?: () => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
];

export function MobileScanner({
  roomId,
  roomState,
  status,
  lastScan,
  onSwitchToPc,
  onChangeRoom,
  onEmitScan,
  onImportProductsJson,
  onOpenClientActivation,
  onOpenOwnerSpace,
}: MobileScannerProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>('scanner');
  const handleSecretTap = useSecretOwnerTrigger(() => onOpenOwnerSpace?.());
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [continuousMode, setContinuousMode] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [cameras, setCameras] = useState<Array<{id: string; label: string}>>([]);
  const [selectedCameraIndex, setSelectedCameraIndex] = useState<number>(0);

  const [manualInput, setManualInput] = useState<string>('');
  const [roomCodeInput, setRoomCodeInput] = useState<string>(roomId);
  const [pausedAfterSingleScan, setPausedAfterSingleScan] = useState<boolean>(false);

  const [saleBoxes, setSaleBoxes] = useState<SaleBoxEntry[]>(() => createEmptySaleBoxes());
  const [barcodePrices, setBarcodePrices] = useState<BarcodePriceMap>(() => loadBarcodePrices());
  const [memorizedOps, setMemorizedOps] = useState<DailyReportOperation[]>(() => loadMemorizedOps());
  const [reportDateKey, setReportDateKey] = useState<string>(() => getLocalDateKey());
  const [saleFeedback, setSaleFeedback] = useState<string | null>(null);
  const [confirmClearDay, setConfirmClearDay] = useState<boolean>(false);
  const [pendingDeleteOpId, setPendingDeleteOpId] = useState<string | null>(null);
  const [pendingDeleteBarcodeKey, setPendingDeleteBarcodeKey] = useState<string | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const videoObserverCleanupRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saleBoxPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const pendingPhotoTargetRef = useRef<
    {type: 'box'; id: string} | {type: 'memorized'; key: string} | null
  >(null);
  const boxAmountRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const lastAddedBoxIdRef = useRef<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const clearDayTimerRef = useRef<number | null>(null);
  const deleteOpTimerRef = useRef<number | null>(null);
  const deleteBarcodeTimerRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{code: string; at: number}>({code: '', at: 0});
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const continuousModeRef = useRef<boolean>(continuousMode);
  const mountedRef = useRef<boolean>(true);
  const cameraSessionIdRef = useRef<number>(0);
  const cameraQueueRef = useRef<Promise<void>>(Promise.resolve());

  soundEnabledRef.current = soundEnabled;
  continuousModeRef.current = continuousMode;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setRoomCodeInput(roomId);
  }, [roomId]);

  const currency = roomState?.currency ?? 'DA';
  const products = roomState?.products ?? [];
  const cart = roomState?.cart ?? [];
  const scans = roomState?.scans ?? [];
  const presence = roomState?.presence ?? {pcCount: 0, mobileCount: 0};

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [cart]
  );
  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const filledSaleItems = useMemo(() => {
    return saleBoxes
      .map((box, index) => {
        const cleanBarcode = box.barcode.trim();
        return {
          barcode: cleanBarcode || undefined,
          label: box.label.trim() || (cleanBarcode ? `Code ${cleanBarcode}` : `Case ${index + 1}`),
          amount: parseBoxAmount(box.amount),
        };
      })
      .filter((item) => item.amount > 0);
  }, [saleBoxes]);

  const quickSaleTotal = useMemo(
    () => filledSaleItems.reduce((sum, item) => sum + item.amount, 0),
    [filledSaleItems]
  );

  const todayKey = getLocalDateKey();
  const todayOps = useMemo(
    () => memorizedOps.filter((op) => op.dateKey === todayKey),
    [memorizedOps, todayKey]
  );
  const todayTotal = useMemo(
    () => todayOps.reduce((sum, op) => sum + op.total, 0),
    [todayOps]
  );

  const selectedDayOps = useMemo(
    () => memorizedOps.filter((op) => op.dateKey === reportDateKey),
    [memorizedOps, reportDateKey]
  );
  const selectedDayTotal = useMemo(
    () => selectedDayOps.reduce((sum, op) => sum + op.total, 0),
    [selectedDayOps]
  );
  const selectedDayAvg = selectedDayOps.length > 0 ? selectedDayTotal / selectedDayOps.length : 0;

  const sortedMemorizedBarcodes = useMemo(
    () =>
      Object.values(barcodePrices).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      ),
    [barcodePrices]
  );

  useEffect(() => {
    saveMemorizedOps(memorizedOps);
  }, [memorizedOps]);

  useEffect(() => {
    saveBarcodePrices(barcodePrices);
  }, [barcodePrices]);

  useEffect(() => {
    if (lastAddedBoxIdRef.current) {
      const target = boxAmountRefs.current[lastAddedBoxIdRef.current];
      lastAddedBoxIdRef.current = null;
      if (target) target.focus();
    }
  }, [saleBoxes]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
      if (clearDayTimerRef.current !== null) window.clearTimeout(clearDayTimerRef.current);
      if (deleteOpTimerRef.current !== null) window.clearTimeout(deleteOpTimerRef.current);
      if (deleteBarcodeTimerRef.current !== null) window.clearTimeout(deleteBarcodeTimerRef.current);
    };
  }, []);

  const flashSaleFeedback = useCallback((message: string) => {
    setSaleFeedback(message);
    if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setSaleFeedback(null);
      feedbackTimerRef.current = null;
    }, 3800);
  }, []);

  const lookupRememberedBarcode = useCallback(
    (
      rawCode: string
    ): {barcode: string; price: number; label?: string; photoRef?: string} | null => {
      const clean = rawCode.trim();
      if (!clean) return null;
      const key = normalizeBarcodeKey(clean);
      const aliasTarget = SHORT_CODE_ALIASES[key];
      const aliasKey = aliasTarget ? normalizeBarcodeKey(aliasTarget) : null;

      const localEntry = barcodePrices[key] ?? (aliasKey ? barcodePrices[aliasKey] : undefined);
      const catalogMatch =
        products.find((p) => normalizeBarcodeKey(p.barcode) === key) ??
        (aliasKey ? products.find((p) => normalizeBarcodeKey(p.barcode) === aliasKey) : undefined);

      const resolvedPhoto = isImageDataUrl(localEntry?.photoRef)
        ? localEntry?.photoRef
        : isImageDataUrl(catalogMatch?.photoRef)
          ? catalogMatch?.photoRef
          : undefined;

      if (localEntry && (localEntry.price > 0 || resolvedPhoto)) {
        return {
          barcode: localEntry.barcode,
          price: localEntry.price > 0 ? localEntry.price : (catalogMatch?.price ?? 0),
          label: localEntry.label ?? catalogMatch?.name,
          photoRef: resolvedPhoto,
        };
      }
      if (catalogMatch && (catalogMatch.price > 0 || resolvedPhoto)) {
        return {
          barcode: catalogMatch.barcode,
          price: catalogMatch.price,
          label: catalogMatch.name,
          photoRef: resolvedPhoto,
        };
      }
      return null;
    },
    [barcodePrices, products]
  );

  const fillOrAppendBarcodeBox = useCallback(
    (rawCode: string): {matched: boolean; price?: number} => {
      const clean = rawCode.trim();
      if (!clean) return {matched: false};
      const remembered = lookupRememberedBarcode(clean);
      const priceText =
        remembered && remembered.price > 0
          ? String(
              Number.isInteger(remembered.price)
                ? remembered.price
                : Number(remembered.price.toFixed(2))
            )
          : '';
      const labelText = remembered?.label ?? '';
      const photoRef = remembered?.photoRef;

      setSaleBoxes((prev) => {
        const emptyIdx = prev.findIndex(
          (b) => !b.barcode.trim() && !b.amount.trim() && !b.label.trim() && !b.photoRef
        );
        if (emptyIdx !== -1) {
          const target = prev[emptyIdx];
          if (!priceText) lastAddedBoxIdRef.current = target.id;
          return prev.map((b, i) =>
            i === emptyIdx
              ? {...b, barcode: clean, label: labelText, amount: priceText, photoRef}
              : b
          );
        }
        const id = makeSaleBoxId();
        if (!priceText) lastAddedBoxIdRef.current = id;
        return [...prev, {id, barcode: clean, label: labelText, amount: priceText, photoRef}];
      });

      if (remembered && remembered.price > 0) {
        flashSaleFeedback(
          `Prix rappelé pour ${clean} : ${formatMoney(remembered.price, currency)}${
            remembered.label ? ` (${remembered.label})` : ''
          }`
        );
        return {matched: true, price: remembered.price};
      }
      if (photoRef) {
        flashSaleFeedback(`Photo rappelée pour ${clean} — saisissez le prix pour le mémoriser.`);
        return {matched: false};
      }
      flashSaleFeedback(`Code ${clean} ajouté — saisissez le prix pour le mémoriser.`);
      return {matched: false};
    },
    [currency, flashSaleFeedback, lookupRememberedBarcode]
  );

  const handleAddSaleBox = useCallback(() => {
    const id = makeSaleBoxId();
    lastAddedBoxIdRef.current = id;
    setSaleBoxes((prev) => [...prev, {id, barcode: '', label: '', amount: ''}]);
  }, []);

  const syncSingleBarcodeToPc = useCallback(
    (rawCode: string, rawPrice: number, rawLabel?: string, rawPhotoRef?: string) => {
      const cleanBarcode = rawCode.trim();
      if (!cleanBarcode) return;
      const key = normalizeBarcodeKey(cleanBarcode);
      const existingCatalog = products.find((p) => normalizeBarcodeKey(p.barcode) === key);
      const validPhoto = isImageDataUrl(rawPhotoRef) ? rawPhotoRef : undefined;
      const effectivePrice = rawPrice > 0 ? rawPrice : (existingCatalog?.price ?? 0);
      if (effectivePrice <= 0 && !validPhoto) return;
      const cleanLabel = rawLabel?.trim();
      onImportProductsJson([
        {
          id: existingCatalog?.id,
          ref: existingCatalog?.ref,
          barcode: existingCatalog?.barcode ?? cleanBarcode,
          name: cleanLabel || existingCatalog?.name || `Produit ${cleanBarcode}`,
          brand: existingCatalog?.brand,
          category: existingCatalog?.category || 'À classer',
          price: Number(effectivePrice.toFixed(2)),
          stock: existingCatalog?.stock ?? 1,
          dateAdded: existingCatalog?.dateAdded ?? getLocalDateKey(),
          expiryDate: existingCatalog?.expiryDate,
          photoRef: validPhoto || existingCatalog?.photoRef,
          status: existingCatalog?.status ?? 'en_stock',
        },
      ]);
    },
    [onImportProductsJson, products]
  );

  const openPhotoPicker = useCallback(
    (target: {type: 'box'; id: string} | {type: 'memorized'; key: string}) => {
      pendingPhotoTargetRef.current = target;
      saleBoxPhotoInputRef.current?.click();
    },
    []
  );

  const handleSaleBoxPhotoSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      const target = pendingPhotoTargetRef.current;
      pendingPhotoTargetRef.current = null;
      if (!file || !target) return;

      try {
        const dataUrl = await createImageThumbnailDataUrl(file);
        if (!isImageDataUrl(dataUrl)) {
          flashSaleFeedback('Format image non pris en charge.');
          return;
        }
        const nowIso = new Date().toISOString();

        if (target.type === 'box') {
          const currentBox = saleBoxes.find((b) => b.id === target.id);
          setSaleBoxes((prev) =>
            prev.map((b) => (b.id === target.id ? {...b, photoRef: dataUrl} : b))
          );
          if (currentBox && currentBox.barcode.trim()) {
            const cleanBarcode = currentBox.barcode.trim();
            const key = normalizeBarcodeKey(cleanBarcode);
            const price = parseBoxAmount(currentBox.amount);
            const existingLocal = barcodePrices[key];
            const existingCatalog = products.find(
              (p) => normalizeBarcodeKey(p.barcode) === key
            );
            setBarcodePrices((prevMap) => ({
              ...prevMap,
              [key]: {
                barcode: cleanBarcode,
                price:
                  price > 0
                    ? Number(price.toFixed(2))
                    : (existingLocal?.price ?? existingCatalog?.price ?? 0),
                label:
                  currentBox.label.trim() ||
                  existingLocal?.label ||
                  existingCatalog?.name ||
                  undefined,
                photoRef: dataUrl,
                updatedAt: nowIso,
              },
            }));
            syncSingleBarcodeToPc(cleanBarcode, price, currentBox.label, dataUrl);
            flashSaleFeedback(`Photo liée au code ${cleanBarcode}.`);
          } else {
            flashSaleFeedback('Photo ajoutée — saisissez le code-barres pour la mémoriser.');
          }
        } else {
          const existing = barcodePrices[target.key];
          if (!existing) return;
          setBarcodePrices((prevMap) => {
            const current = prevMap[target.key];
            if (!current) return prevMap;
            return {
              ...prevMap,
              [target.key]: {...current, photoRef: dataUrl, updatedAt: nowIso},
            };
          });
          syncSingleBarcodeToPc(existing.barcode, existing.price, existing.label, dataUrl);
          flashSaleFeedback(`Photo enregistrée pour ${existing.barcode}.`);
        }
      } catch {
        flashSaleFeedback('Impossible de lire la photo du produit.');
      }
    },
    [barcodePrices, flashSaleFeedback, products, saleBoxes, syncSingleBarcodeToPc]
  );

  const handleRemoveSaleBoxPhoto = useCallback((id: string) => {
    setSaleBoxes((prev) =>
      prev.map((box) => (box.id === id ? {...box, photoRef: undefined} : box))
    );
  }, []);

  const handleUpdateSaleBox = useCallback(
    (id: string, field: 'barcode' | 'label' | 'amount', value: string) => {
      const current = saleBoxes.find((b) => b.id === id);

      if (field === 'barcode') {
        const remembered = lookupRememberedBarcode(value);
        if (remembered && (remembered.price > 0 || remembered.photoRef)) {
          const formattedPrice =
            remembered.price > 0
              ? String(
                  Number.isInteger(remembered.price)
                    ? remembered.price
                    : Number(remembered.price.toFixed(2))
                )
              : '';
          setSaleBoxes((prev) =>
            prev.map((box) =>
              box.id === id
                ? {
                    ...box,
                    barcode: value,
                    amount: formattedPrice || box.amount,
                    label: box.label.trim() ? box.label : (remembered.label ?? ''),
                    photoRef: remembered.photoRef ?? box.photoRef,
                  }
                : box
            )
          );
          return;
        }
        setSaleBoxes((prev) =>
          prev.map((box) => (box.id === id ? {...box, barcode: value} : box))
        );
        return;
      }

      if (current) {
        const cleanBarcode = current.barcode.trim();
        const nextPrice =
          field === 'amount' ? parseBoxAmount(value) : parseBoxAmount(current.amount);
        const nextLabel = field === 'label' ? value.trim() : current.label.trim();
        if (cleanBarcode && (nextPrice > 0 || current.photoRef)) {
          const key = normalizeBarcodeKey(cleanBarcode);
          const nowIso = new Date().toISOString();
          setBarcodePrices((prevMap) => ({
            ...prevMap,
            [key]: {
              barcode: cleanBarcode,
              price: nextPrice > 0 ? Number(nextPrice.toFixed(2)) : (prevMap[key]?.price ?? 0),
              label: nextLabel || prevMap[key]?.label || undefined,
              photoRef: current.photoRef ?? prevMap[key]?.photoRef,
              updatedAt: nowIso,
            },
          }));
        }
      }

      setSaleBoxes((prev) =>
        prev.map((box) => (box.id === id ? {...box, [field]: value} : box))
      );
    },
    [lookupRememberedBarcode, saleBoxes]
  );

  const handleApplyBarcodeLookup = useCallback(
    (id: string, rawCode: string) => {
      const clean = rawCode.trim();
      if (!clean) return;
      const remembered = lookupRememberedBarcode(clean);
      if (!remembered) return;
      setSaleBoxes((prev) =>
        prev.map((box) => {
          if (box.id !== id) return box;
          const nextAmount =
            box.amount.trim() || remembered.price <= 0
              ? box.amount
              : String(
                  Number.isInteger(remembered.price)
                    ? remembered.price
                    : Number(remembered.price.toFixed(2))
                );
          const nextLabel = box.label.trim() ? box.label : (remembered.label ?? '');
          const nextPhoto = box.photoRef ?? remembered.photoRef;
          return {...box, barcode: clean, amount: nextAmount, label: nextLabel, photoRef: nextPhoto};
        })
      );
      if (remembered.price > 0) {
        flashSaleFeedback(
          `Prix rappelé pour ${clean} : ${formatMoney(remembered.price, currency)}`
        );
      } else if (remembered.photoRef) {
        flashSaleFeedback(`Photo rappelée pour ${clean}.`);
      }
    },
    [currency, flashSaleFeedback, lookupRememberedBarcode]
  );

  const handleCommitBoxPriceToPc = useCallback(
    (box: SaleBoxEntry) => {
      const cleanBarcode = box.barcode.trim();
      const price = parseBoxAmount(box.amount);
      if (!cleanBarcode || (price <= 0 && !box.photoRef)) return;
      syncSingleBarcodeToPc(cleanBarcode, price, box.label, box.photoRef);
    },
    [syncSingleBarcodeToPc]
  );

  const handleRemoveSaleBox = useCallback((id: string) => {
    setSaleBoxes((prev) =>
      prev.length <= 1
        ? [{id: makeSaleBoxId(), barcode: '', label: '', amount: ''}]
        : prev.filter((box) => box.id !== id)
    );
  }, []);

  const handleResetAndMemorize = useCallback(() => {
    if (filledSaleItems.length > 0 && quickSaleTotal > 0) {
      const now = new Date();
      const nowIso = now.toISOString();

      // Memorize every barcode -> price (+ optional photo) link entered during this sale
      const nextPrices: BarcodePriceMap = {...barcodePrices};
      const productsToSync: Array<Omit<Product, 'id'> & {id?: string}> = [];
      let memorizedPriceCount = 0;

      for (const box of saleBoxes) {
        const cleanBarcode = box.barcode.trim();
        const price = parseBoxAmount(box.amount);
        const validBoxPhoto = isImageDataUrl(box.photoRef) ? box.photoRef : undefined;
        if (!cleanBarcode || (price <= 0 && !validBoxPhoto)) continue;
        const key = normalizeBarcodeKey(cleanBarcode);
        const existingLocal = nextPrices[key];
        const existingCatalog = products.find(
          (p) => normalizeBarcodeKey(p.barcode) === key
        );
        const label =
          box.label.trim() ||
          existingLocal?.label ||
          existingCatalog?.name ||
          undefined;
        const photoRef =
          validBoxPhoto ||
          (isImageDataUrl(existingLocal?.photoRef) ? existingLocal?.photoRef : undefined) ||
          (isImageDataUrl(existingCatalog?.photoRef) ? existingCatalog?.photoRef : undefined);
        const effectivePrice =
          price > 0
            ? Number(price.toFixed(2))
            : (existingLocal?.price ?? existingCatalog?.price ?? 0);

        nextPrices[key] = {
          barcode: cleanBarcode,
          price: effectivePrice,
          label,
          photoRef,
          updatedAt: nowIso,
        };
        memorizedPriceCount += 1;

        productsToSync.push({
          id: existingCatalog?.id,
          ref: existingCatalog?.ref,
          barcode: existingCatalog?.barcode ?? cleanBarcode,
          name: box.label.trim() || existingCatalog?.name || `Produit ${cleanBarcode}`,
          brand: existingCatalog?.brand,
          category: existingCatalog?.category || 'À classer',
          price: effectivePrice,
          stock: existingCatalog?.stock ?? 1,
          dateAdded: existingCatalog?.dateAdded ?? getLocalDateKey(now),
          expiryDate: existingCatalog?.expiryDate,
          photoRef,
          status: existingCatalog?.status ?? 'en_stock',
        });
      }

      if (memorizedPriceCount > 0) {
        setBarcodePrices(nextPrices);
        onImportProductsJson(productsToSync);
      }

      const newOp: DailyReportOperation = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `op_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowIso,
        dateKey: getLocalDateKey(now),
        currency,
        items: filledSaleItems,
        total: Number(quickSaleTotal.toFixed(2)),
      };
      setMemorizedOps((prev) => [newOp, ...prev]);
      setReportDateKey(newOp.dateKey);
      if (soundEnabledRef.current) playTone('success');
      flashSaleFeedback(
        memorizedPriceCount > 0
          ? `Vente mémorisée (${formatMoney(newOp.total, currency)}) · ${memorizedPriceCount} prix lié(s) au code-barres.`
          : `Opération mémorisée (${formatMoney(newOp.total, currency)}) et cases réinitialisées.`
      );
    } else {
      flashSaleFeedback('Cases réinitialisées.');
    }
    setSaleBoxes(createEmptySaleBoxes());
  }, [
    barcodePrices,
    currency,
    filledSaleItems,
    flashSaleFeedback,
    onImportProductsJson,
    products,
    quickSaleTotal,
    saleBoxes,
  ]);

  const handleDeleteMemorizedBarcode = useCallback(
    (key: string) => {
      if (pendingDeleteBarcodeKey !== key) {
        setPendingDeleteBarcodeKey(key);
        if (deleteBarcodeTimerRef.current !== null) {
          window.clearTimeout(deleteBarcodeTimerRef.current);
        }
        deleteBarcodeTimerRef.current = window.setTimeout(() => {
          setPendingDeleteBarcodeKey(null);
          deleteBarcodeTimerRef.current = null;
        }, 3500);
        return;
      }
      if (deleteBarcodeTimerRef.current !== null) {
        window.clearTimeout(deleteBarcodeTimerRef.current);
        deleteBarcodeTimerRef.current = null;
      }
      setPendingDeleteBarcodeKey(null);
      setBarcodePrices((prev) => {
        const next = {...prev};
        delete next[key];
        return next;
      });
    },
    [pendingDeleteBarcodeKey]
  );

  const handleDeleteMemorizedOp = useCallback((opId: string) => {
    if (pendingDeleteOpId !== opId) {
      setPendingDeleteOpId(opId);
      if (deleteOpTimerRef.current !== null) window.clearTimeout(deleteOpTimerRef.current);
      deleteOpTimerRef.current = window.setTimeout(() => {
        setPendingDeleteOpId(null);
        deleteOpTimerRef.current = null;
      }, 3500);
      return;
    }
    if (deleteOpTimerRef.current !== null) {
      window.clearTimeout(deleteOpTimerRef.current);
      deleteOpTimerRef.current = null;
    }
    setPendingDeleteOpId(null);
    setMemorizedOps((prev) => prev.filter((op) => op.id !== opId));
  }, [pendingDeleteOpId]);

  const handleClearSelectedDay = useCallback(() => {
    if (!confirmClearDay) {
      setConfirmClearDay(true);
      if (clearDayTimerRef.current !== null) window.clearTimeout(clearDayTimerRef.current);
      clearDayTimerRef.current = window.setTimeout(() => {
        setConfirmClearDay(false);
        clearDayTimerRef.current = null;
      }, 4000);
      return;
    }
    if (clearDayTimerRef.current !== null) {
      window.clearTimeout(clearDayTimerRef.current);
      clearDayTimerRef.current = null;
    }
    setConfirmClearDay(false);
    setMemorizedOps((prev) => prev.filter((op) => op.dateKey !== reportDateKey));
  }, [confirmClearDay, reportDateKey]);

  const enqueueCameraOp = useCallback((op: () => Promise<void>) => {
    cameraQueueRef.current = cameraQueueRef.current.then(op, op);
    return cameraQueueRef.current;
  }, []);

  const stopCameraInternal = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (videoObserverCleanupRef.current) {
      videoObserverCleanupRef.current();
      videoObserverCleanupRef.current = null;
    }
    neutralizeVideoHandlers('qr-reader-region');
    if (inst) {
      try {
        await waitForVideoSurfaceSettled('qr-reader-region');
        neutralizeVideoHandlers('qr-reader-region');
        if (inst.isScanning) {
          await inst.stop();
        }
      } catch {
        // Ignore stop errors when unmounting or already stopped
      }
      safeDetachVideoSurface('qr-reader-region');
      try {
        inst.clear();
      } catch {
        // Ignore clear errors
      }
    } else {
      safeDetachVideoSurface('qr-reader-region');
    }
    if (mountedRef.current) {
      setCameraActive(false);
      setTorchOn(false);
      setTorchSupported(false);
    }
  }, []);

  const stopCamera = useCallback(() => {
    cameraSessionIdRef.current += 1;
    return enqueueCameraOp(stopCameraInternal);
  }, [enqueueCameraOp, stopCameraInternal]);

  const handleDecodedValue = useCallback(
    (decodedText: string, formatName = 'Caméra') => {
      const clean = decodedText.trim();
      if (!clean) return;

      // Check if user scanned a ScanBridge pairing QR URL
      try {
        if (clean.startsWith('http://') || clean.startsWith('https://')) {
          const parsed = new URL(clean);
          const scannedRoom = parsed.searchParams.get('room');
          if (scannedRoom) {
            onChangeRoom(scannedRoom);
            if (soundEnabledRef.current) playTone('success');
            if ('vibrate' in navigator) navigator.vibrate(60);
            return;
          }
        }
      } catch {
        // Not a URL, proceed as normal barcode/QR
      }

      // Check if scanned QR or manual input is a JSON product payload
      const jsonItems = parseProductJsonInput(clean);
      if (jsonItems.length > 0) {
        onImportProductsJson(jsonItems);
        const firstBarcode = jsonItems[0].barcode;
        if (soundEnabledRef.current) playTone('scan');
        if ('vibrate' in navigator) navigator.vibrate(45);
        onEmitScan(firstBarcode, 'JSON Produit');
        if (!continuousModeRef.current) {
          setPausedAfterSingleScan(true);
          void stopCamera();
        }
        return;
      }

      const now = Date.now();
      if (
        lastDecodedRef.current.code === clean &&
        now - lastDecodedRef.current.at < 1800
      ) {
        return;
      }
      lastDecodedRef.current = {code: clean, at: now};

      const {matched} = fillOrAppendBarcodeBox(clean);
      if (soundEnabledRef.current) playTone(matched ? 'success' : 'scan');
      if ('vibrate' in navigator) navigator.vibrate(45);

      onEmitScan(clean, formatName);

      if (!continuousModeRef.current) {
        setPausedAfterSingleScan(true);
        void stopCamera();
      }
    },
    [fillOrAppendBarcodeBox, onChangeRoom, onEmitScan, onImportProductsJson, stopCamera]
  );

  const startCamera = useCallback(
    (camIdx?: number) => {
      const sessionId = ++cameraSessionIdRef.current;
      if (mountedRef.current) {
        setCameraError(null);
        setPausedAfterSingleScan(false);
      }

      return enqueueCameraOp(async () => {
        await stopCameraInternal();

        if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
          return;
        }

        const regionEl = document.getElementById('qr-reader-region');
        if (!regionEl) return;

        try {
          const available = await Html5Qrcode.getCameras();
          if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
            return;
          }
          setCameras(available);

          if (!document.getElementById('qr-reader-region')) {
            return;
          }

          const inst = new Html5Qrcode('qr-reader-region', {
            formatsToSupport: SUPPORTED_FORMATS,
            verbose: false,
          });
          scannerRef.current = inst;
          if (videoObserverCleanupRef.current) {
            videoObserverCleanupRef.current();
          }
          videoObserverCleanupRef.current = observeAndNeutralizeVideoHandlers('qr-reader-region');

          const targetIndex =
            typeof camIdx === 'number'
              ? camIdx
              : available.findIndex((c) => /back|rear|environment/i.test(c.label));
          const resolvedIdx = targetIndex >= 0 ? targetIndex : 0;
          setSelectedCameraIndex(resolvedIdx);

          const cameraConfig =
            available.length > 0 && available[resolvedIdx]
              ? available[resolvedIdx].id
              : {facingMode: 'environment'};

          await inst.start(
            cameraConfig,
            {
              fps: 12,
              qrbox: {width: 240, height: 170},
              aspectRatio: 1.333,
            },
            (decodedText, result) => {
              const fmt = result?.result?.format?.formatName ?? 'QR / Code-barres';
              handleDecodedValue(decodedText, fmt);
            },
            () => {
              // Frame without code — ignore
            }
          );
          neutralizeVideoHandlers('qr-reader-region');

          if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
            await stopCameraInternal();
            return;
          }

          setCameraActive(true);

          try {
            const caps = inst.getRunningTrackCameraCapabilities();
            const torchFeature = caps.torchFeature();
            setTorchSupported(torchFeature.isSupported());
          } catch {
            setTorchSupported(false);
          }
        } catch (err) {
          await stopCameraInternal();
          if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
            return;
          }
          const message =
            err instanceof Error && /permission|denied|NotAllowed/i.test(err.message)
              ? 'Accès caméra refusé. Autorisez la caméra dans Chrome ou utilisez l’import photo / saisie manuelle.'
              : 'Caméra indisponible sur cet appareil. Utilisez l’import photo ou la saisie manuelle ci-dessous.';
          setCameraError(message);
          setCameraActive(false);
        }
      });
    },
    [enqueueCameraOp, handleDecodedValue, stopCameraInternal]
  );

  useEffect(() => {
    if (activeTab !== 'scanner' || pausedAfterSingleScan) {
      void stopCamera();
      return;
    }

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 120);

    return () => {
      window.clearTimeout(timer);
      void stopCamera();
    };
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleTorch = async () => {
    const inst = scannerRef.current;
    if (!inst || !cameraActive || !torchSupported) return;
    try {
      const next = !torchOn;
      await inst.getRunningTrackCameraCapabilities().torchFeature().apply(next);
      setTorchOn(next);
    } catch {
      // Torch toggle not supported on active track
    }
  };

  const handleSwitchCamera = () => {
    if (cameras.length <= 1) return;
    const nextIdx = (selectedCameraIndex + 1) % cameras.length;
    startCamera(nextIdx);
  };

  const handleFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError(null);
    await stopCamera();

    let tempScanner: Html5Qrcode | null = null;
    try {
      tempScanner = new Html5Qrcode('qr-file-temp', {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      const text = await tempScanner.scanFile(file, false);
      handleDecodedValue(text, 'Photo');
    } catch {
      setCameraError('Aucun QR code ou code-barres détecté dans cette image.');
      if (soundEnabled) playTone('error');
    } finally {
      try {
        tempScanner?.clear();
      } catch {
        // Ignore temp scanner clear errors
      }
    }
  };

  const handleSwitchToPc = () => {
    void stopCamera().finally(() => {
      if (mountedRef.current) {
        onSwitchToPc();
      }
    });
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedValue(manualInput.trim(), 'Saisie mobile');
    setManualInput('');
  };

  const handleRoomJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned) {
      onChangeRoom(cleaned);
      setActiveTab('scanner');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col pb-20">
      {/* Hidden container for file decoding */}
      <div id="qr-file-temp" className="hidden" />

      {/* Mobile Top App Bar (56px height) */}
      <header className="sticky top-0 z-30 h-14 px-4 bg-slate-950/90 backdrop-blur-md border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleSecretTap}
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 select-none cursor-default focus:outline-none"
          >
            ScanBridge
          </button>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="font-mono-num text-xs text-sky-400 whitespace-nowrap shrink-0">
            {roomId}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span className="hidden sm:inline">
              {presence.pcCount > 0 ? `${presence.pcCount} PC relié` : 'En attente PC'}
            </span>
          </span>

          <PWAInstallButton variant="dark" />

          <button
            type="button"
            onClick={handleSwitchToPc}
            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Vue PC</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto p-4">
        <div
          className={
            activeTab === 'scanner'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
              : 'hidden'
          }
        >
            {/* Viewfinder Column */}
            <section className="lg:col-span-7 space-y-3">
              <div className="relative bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden aspect-[4/3] flex items-center justify-center">
                <div id="qr-reader-region" className="w-full h-full" />

                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900/95 space-y-3">
                    <QrCode className="w-10 h-10 text-sky-400" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-white">
                        {pausedAfterSingleScan
                          ? 'Code envoyé au PC'
                          : 'Caméra prête pour le scan'}
                      </p>
                      <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                        {cameraError ??
                          'Visez un code QR ou un code-barres produit (EAN-13, Code128).'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startCamera()}
                      className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-xl transition-colors inline-flex items-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{pausedAfterSingleScan ? 'Scanner un autre code' : 'Activer la caméra'}</span>
                    </button>
                  </div>
                )}

                {cameraActive && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-60 h-40 rounded-2xl border-2 border-sky-400/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)]" />
                  </div>
                )}
              </div>

              {/* Camera Controls Row (44px+ touch targets) */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => (cameraActive ? stopCamera() : startCamera())}
                  className="min-h-[44px] px-2 py-2 text-xs font-medium bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-100 rounded-xl flex items-center justify-center gap-1.5"
                >
                  {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                  <span>{cameraActive ? 'Pause' : 'Caméra'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setContinuousMode((prev) => !prev)}
                  className={`min-h-[44px] px-2 py-2 text-xs font-medium border rounded-xl flex items-center justify-center gap-1.5 ${
                    continuousMode
                      ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                      : 'bg-slate-900 border-slate-800 text-slate-300'
                  }`}
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{continuousMode ? 'Continu' : 'Unique'}</span>
                </button>

                <button
                  type="button"
                  disabled={!torchSupported && cameras.length <= 1}
                  onClick={torchSupported ? handleToggleTorch : handleSwitchCamera}
                  className="min-h-[44px] px-2 py-2 text-xs font-medium bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-40 text-slate-100 rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Flashlight className="w-4 h-4" />
                  <span>{torchSupported ? (torchOn ? 'Torche ON' : 'Torche') : 'Pivoter'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  className="min-h-[44px] px-2 py-2 text-xs font-medium bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-100 rounded-xl flex items-center justify-center gap-1.5"
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>{soundEnabled ? 'Son ON' : 'Muet'}</span>
                </button>
              </div>
            </section>

            {/* Thumb-Zone Controls & Live PC Relay Feedback */}
            <section className="lg:col-span-5 space-y-4">
              {/* Last Scan Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Dernier envoi vers PC</span>
                  <span className="font-mono-num">
                    {presence.pcCount > 0 ? `${presence.pcCount} PC connecté` : 'Aucun PC ouvert'}
                  </span>
                </div>

                {lastScan ? (() => {
                  const localMatch = lookupRememberedBarcode(lastScan.code);
                  const displayPrice =
                    localMatch && localMatch.price > 0 ? localMatch.price : lastScan.matchedPrice;
                  const displayName =
                    localMatch?.label ?? lastScan.matchedProductName ?? 'Code transmis au PC';
                  const displayPhoto = localMatch?.photoRef;
                  return (
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isImageDataUrl(displayPhoto) && (
                          <img
                            src={displayPhoto}
                            alt={displayName}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>{displayName}</span>
                          </div>
                          <div className="text-xs font-mono-num text-slate-400 mt-0.5">
                            {lastScan.code} · {formatTime(lastScan.timestamp)}
                          </div>
                        </div>
                      </div>
                      {displayPrice !== null && displayPrice > 0 && (
                        <span className="text-sm font-bold font-mono-num text-emerald-400 shrink-0">
                          {formatMoney(displayPrice, currency)}
                        </span>
                      )}
                    </div>
                  );
                })() : (
                  <p className="text-sm text-slate-300 pt-1">
                    En attente du premier scan. Tout code lu ici s’affiche instantanément sur le PC.
                  </p>
                )}
              </div>

              {/* Manual Entry + Photo Scan */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <form onSubmit={handleManualSubmit} className="flex gap-2">
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Saisir code-barres ou QR..."
                    className="flex-1 min-h-[44px] px-3.5 text-sm font-mono-num bg-slate-950 border border-slate-800 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="submit"
                    aria-label="Envoyer le code au PC"
                    className="min-h-[44px] px-4 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm rounded-xl inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>Envoyer</span>
                  </button>
                </form>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileScan}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[44px] px-3 py-2.5 text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <ImagePlus className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Lire code photo</span>
                </button>
              </div>

              {/* Dynamic On-Demand Sale Boxes with Total & Memorize/Reset */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white">Opération de vente</span>
                  <span className="font-mono-num text-slate-400">
                    Ticket PC : {cartCount} art. · {formatMoney(cartTotal, currency)}
                  </span>
                </div>

                <input
                  ref={saleBoxPhotoInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleSaleBoxPhotoSelected}
                  className="hidden"
                />

                <div className="grid grid-cols-2 gap-2">
                  {saleBoxes.map((box, idx) => {
                    const isLinked =
                      Boolean(box.barcode.trim()) && parseBoxAmount(box.amount) > 0;
                    const hasPhoto = isImageDataUrl(box.photoRef);
                    return (
                      <div
                        key={box.id}
                        className={`bg-slate-950 border rounded-xl p-2.5 space-y-1.5 transition-colors ${
                          isLinked ? 'border-emerald-500/45' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <input
                            type="text"
                            value={box.label}
                            onChange={(e) => handleUpdateSaleBox(box.id, 'label', e.target.value)}
                            onBlur={() => handleCommitBoxPriceToPc(box)}
                            placeholder={`Case ${idx + 1}`}
                            aria-label={`Libellé case ${idx + 1}`}
                            className="w-full min-w-0 bg-transparent text-[11px] font-medium text-slate-300 placeholder:text-slate-500 focus:outline-none"
                          />
                          {saleBoxes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSaleBox(box.id)}
                              aria-label={`Supprimer case ${idx + 1}`}
                              className="p-0.5 text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {hasPhoto ? (
                            <div className="relative shrink-0">
                              <button
                                type="button"
                                onClick={() => openPhotoPicker({type: 'box', id: box.id})}
                                aria-label={`Changer la photo case ${idx + 1}`}
                                className="block rounded-lg overflow-hidden border border-slate-700 hover:border-sky-400 transition-colors"
                              >
                                <img
                                  src={box.photoRef}
                                  alt={box.label || `Produit ${box.barcode || idx + 1}`}
                                  className="w-10 h-10 object-cover"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveSaleBoxPhoto(box.id)}
                                aria-label={`Retirer la photo case ${idx + 1}`}
                                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-rose-400 flex items-center justify-center"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPhotoPicker({type: 'box', id: box.id})}
                              aria-label={`Ajouter photo produit case ${idx + 1}`}
                              className="w-10 h-10 rounded-lg border border-dashed border-slate-700 hover:border-sky-400 text-slate-400 hover:text-sky-300 flex flex-col items-center justify-center gap-0.5 shrink-0 transition-colors"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span className="text-[9px] leading-none">Photo</span>
                            </button>
                          )}
                          <input
                            type="text"
                            value={box.barcode}
                            onChange={(e) => handleUpdateSaleBox(box.id, 'barcode', e.target.value)}
                            onBlur={() => {
                              handleApplyBarcodeLookup(box.id, box.barcode);
                              handleCommitBoxPriceToPc(box);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleApplyBarcodeLookup(box.id, box.barcode);
                                boxAmountRefs.current[box.id]?.focus();
                              }
                            }}
                            placeholder="Code-barres"
                            aria-label={`Code-barres case ${idx + 1}`}
                            className="w-full min-w-0 bg-transparent text-[11px] font-mono-num text-sky-400 placeholder:text-slate-600 focus:outline-none"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 border-t border-slate-800/80 pt-1.5">
                          <input
                            ref={(el) => {
                              boxAmountRefs.current[box.id] = el;
                            }}
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            value={box.amount}
                            onChange={(e) => handleUpdateSaleBox(box.id, 'amount', e.target.value)}
                            onBlur={() => handleCommitBoxPriceToPc(box)}
                            placeholder="0"
                            aria-label={`Prix case ${idx + 1}`}
                            className="w-full min-w-0 bg-transparent text-base font-bold font-mono-num text-white placeholder:text-slate-600 focus:outline-none"
                          />
                          <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                            {currency}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleAddSaleBox}
                  className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold text-sky-300 bg-slate-950 hover:bg-slate-800 border border-dashed border-slate-700 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ajouter une case</span>
                </button>

                {/* Total / Prix de vente box */}
                <div className="bg-slate-950 border border-emerald-500/40 rounded-xl px-3.5 py-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                      Total (prix de vente)
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {filledSaleItems.length} case(s) renseignée(s)
                    </div>
                  </div>
                  <div className="text-xl font-bold font-mono-num text-emerald-400 shrink-0">
                    {formatMoney(quickSaleTotal, currency)}
                  </div>
                </div>

                {/* Reset & Memorize button */}
                <button
                  type="button"
                  onClick={handleResetAndMemorize}
                  className={`w-full min-h-[44px] px-3 py-2.5 text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 ${
                    quickSaleTotal > 0
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>
                    {quickSaleTotal > 0
                      ? 'Réinitialiser & mémoriser la vente'
                      : 'Réinitialiser les cases'}
                  </span>
                </button>

                {saleFeedback && (
                  <div className="text-xs text-emerald-300 bg-emerald-950/60 border border-emerald-500/30 rounded-xl px-3 py-2">
                    {saleFeedback}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <div className="text-slate-400 tabular-nums">
                    Jour : <strong className="text-white">{todayOps.length}</strong> op. ·{' '}
                    <strong className="font-mono-num text-emerald-400">
                      {formatMoney(todayTotal, currency)}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReportDateKey(todayKey);
                      setActiveTab('historique');
                    }}
                    className="text-xs font-semibold text-sky-400 hover:text-sky-300 transition-colors"
                  >
                    Compte rendu
                  </button>
                </div>
              </div>
            </section>
          </div>

        {activeTab === 'historique' && (
          <div className="space-y-4">
            {/* Daily Report Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Compte rendu journalier</h2>
                  <p className="text-[11px] text-slate-400">
                    Toutes les opérations mémorisées depuis la réinitialisation
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={reportDateKey}
                    onChange={(e) => setReportDateKey(e.target.value || todayKey)}
                    aria-label="Date du compte rendu"
                    className="min-h-[36px] px-2.5 text-xs font-mono-num bg-slate-950 border border-slate-800 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {reportDateKey !== todayKey && (
                    <button
                      type="button"
                      onClick={() => setReportDateKey(todayKey)}
                      className="min-h-[36px] px-2.5 text-[11px] font-medium text-sky-300 bg-slate-950 border border-slate-800 rounded-lg"
                    >
                      Auj.
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Opérations</div>
                  <div className="text-base font-bold font-mono-num text-white mt-0.5">
                    {selectedDayOps.length}
                  </div>
                </div>
                <div className="bg-slate-950 border border-emerald-500/30 rounded-xl p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Total jour</div>
                  <div className="text-base font-bold font-mono-num text-emerald-400 mt-0.5">
                    {formatMoney(selectedDayTotal, currency)}
                  </div>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Moyenne</div>
                  <div className="text-base font-bold font-mono-num text-sky-300 mt-0.5">
                    {formatMoney(selectedDayAvg, currency)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={selectedDayOps.length === 0}
                  onClick={() => exportDailyReportCsv(selectedDayOps, reportDateKey, currency)}
                  className="flex-1 min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exporter Excel</span>
                </button>
                <button
                  type="button"
                  disabled={selectedDayOps.length === 0}
                  onClick={handleClearSelectedDay}
                  className="min-h-[40px] px-3 py-2 text-xs font-semibold text-rose-300 bg-rose-950/50 hover:bg-rose-900/50 disabled:opacity-40 border border-rose-500/30 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{confirmClearDay ? 'Confirmer ?' : 'Effacer le jour'}</span>
                </button>
              </div>

              <div className="divide-y divide-slate-800 border-t border-slate-800">
                {selectedDayOps.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    Aucune opération mémorisée pour cette date.
                  </div>
                ) : (
                  selectedDayOps.map((op) => (
                    <div key={op.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-mono-num text-slate-300">
                          {formatTime(op.timestamp)} · {op.items.length} case(s)
                        </div>
                        <div className="text-xs text-slate-400 break-words">
                          {op.items
                            .map((i) =>
                              i.barcode
                                ? `${i.label} [${i.barcode}] (${formatMoney(i.amount, op.currency)})`
                                : `${i.label} (${formatMoney(i.amount, op.currency)})`
                            )
                            .join(' + ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold font-mono-num text-emerald-400">
                          {formatMoney(op.total, op.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteMemorizedOp(op.id)}
                          aria-label="Supprimer cette opération"
                          className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium transition-colors inline-flex items-center justify-center ${
                            pendingDeleteOpId === op.id
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-500 hover:text-rose-400 bg-slate-950'
                          }`}
                        >
                          {pendingDeleteOpId === op.id ? 'OK ?' : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Memorized barcode -> price list */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Prix mémorisés par code-barres ({sortedMemorizedBarcodes.length})
                </h2>
                <p className="text-[11px] text-slate-400">
                  Rappelés automatiquement au prochain scan ou saisie du code-barres
                </p>
              </div>
              {sortedMemorizedBarcodes.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400 border-t border-slate-800">
                  Aucun prix lié à un code-barres pour le moment. Scannez un code, saisissez son
                  prix et validez la vente.
                </div>
              ) : (
                <div className="divide-y divide-slate-800 border-t border-slate-800">
                  {sortedMemorizedBarcodes.map((entry) => {
                    const key = normalizeBarcodeKey(entry.barcode);
                    const hasPhoto = isImageDataUrl(entry.photoRef);
                    return (
                      <div key={key} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {hasPhoto ? (
                            <button
                              type="button"
                              onClick={() => openPhotoPicker({type: 'memorized', key})}
                              aria-label={`Changer la photo pour ${entry.barcode}`}
                              className="rounded-lg overflow-hidden border border-slate-700 hover:border-sky-400 shrink-0 transition-colors"
                            >
                              <img
                                src={entry.photoRef}
                                alt={entry.label || entry.barcode}
                                className="w-10 h-10 object-cover"
                              />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPhotoPicker({type: 'memorized', key})}
                              aria-label={`Ajouter une photo pour ${entry.barcode}`}
                              className="w-10 h-10 rounded-lg border border-dashed border-slate-700 hover:border-sky-400 text-slate-400 hover:text-sky-300 flex items-center justify-center shrink-0 transition-colors"
                            >
                              <ImagePlus className="w-4 h-4" />
                            </button>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-mono-num text-sky-400 truncate">
                              {entry.barcode}
                            </div>
                            {entry.label && (
                              <div className="text-xs text-slate-300 truncate">{entry.label}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-bold font-mono-num text-emerald-400">
                            {entry.price > 0 ? formatMoney(entry.price, currency) : '—'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteMemorizedBarcode(key)}
                            aria-label={`Oublier le prix pour ${entry.barcode}`}
                            className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium transition-colors inline-flex items-center justify-center ${
                              pendingDeleteBarcodeKey === key
                                ? 'bg-rose-600 text-white'
                                : 'text-slate-500 hover:text-rose-400 bg-slate-950'
                            }`}
                          >
                            {pendingDeleteBarcodeKey === key ? (
                              'OK ?'
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">Ticket actif sur le PC</div>
                <div className="text-lg font-bold font-mono-num text-white mt-0.5">
                  {formatMoney(cartTotal, currency)}
                </div>
              </div>
              <div className="text-xs text-slate-400 tabular-nums">{cartCount} articles</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">
              {scans.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Aucun scan enregistré dans ce salon.
                </div>
              ) : (
                scans.map((s) => {
                  const localMatch = lookupRememberedBarcode(s.code);
                  const displayPrice =
                    localMatch && localMatch.price > 0 ? localMatch.price : s.matchedPrice;
                  const displayName = localMatch?.label ?? s.matchedProductName ?? s.code;
                  const displayPhoto = localMatch?.photoRef;
                  return (
                    <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isImageDataUrl(displayPhoto) && (
                          <img
                            src={displayPhoto}
                            alt={displayName}
                            className="w-9 h-9 rounded-lg object-cover border border-slate-700 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">
                            {displayName}
                          </div>
                          <div className="text-xs text-slate-400 font-mono-num mt-0.5">
                            {s.code} · {formatTime(s.timestamp)}
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-semibold font-mono-num text-sky-400 shrink-0">
                        {displayPrice !== null && displayPrice > 0
                          ? formatMoney(displayPrice, currency)
                          : 'Relais'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'liaison' && (
          <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">Lier ce téléphone à un poste PC</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Entrez le code salon affiché en haut de votre écran PC, ou scannez directement le
                code QR d’appairage du PC avec l’onglet Scanner.
              </p>
            </div>

            <form onSubmit={handleRoomJoin} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Code salon PC</label>
                <input
                  type="text"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  maxLength={8}
                  className="w-full min-h-[44px] px-3.5 text-base font-mono-num uppercase tracking-wider bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-xl transition-colors"
              >
                Connecter au salon PC
              </button>
            </form>

            <div className="pt-4 border-t border-slate-800 text-xs text-slate-400 space-y-1">
              <div>
                État WebSocket :{' '}
                <strong className="text-slate-200">
                  {status === 'connected' ? 'Connecté en temps réel' : 'Reconnexion en cours'}
                </strong>
              </div>
              <div>
                Appareils dans le salon {roomId} : {presence.pcCount} PC · {presence.mobileCount}{' '}
                téléphone(s)
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">Caisse hors ligne (Android)</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Téléchargez le fichier autonome pré-rempli avec le catalogue actuel (enregistré
                  dans <span className="font-mono-num text-slate-300">/sdcard/Download/caisse.html</span>
                  ) pour encaisser sans connexion dans Chrome.
                </p>
              </div>
              <a
                href={`/api/offline-caisse/${roomId}`}
                download="caisse.html"
                className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger caisse.html</span>
              </a>
            </div>

            {onOpenClientActivation && (
              <div className="pt-4 border-t border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={onOpenClientActivation}
                  className="w-full min-h-[42px] py-2 px-4 text-xs font-semibold text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4 text-sky-400" />
                  <span>Activation client</span>
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Fixed Mobile Bottom Tab Bar (64px height) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-3 items-center">
        {(
          [
            {id: 'scanner', label: 'Scanner', Icon: QrCode},
            {id: 'historique', label: 'Historique', Icon: History},
            {id: 'liaison', label: 'Liaison PC', Icon: Link2},
          ] as const
        ).map(({id, label, Icon}) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === id ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="text-[11px] font-medium tracking-tight">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
