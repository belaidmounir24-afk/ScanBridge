import {useCallback, useEffect, useState} from 'react';
import {MobileScanner} from './components/MobileScanner';
import {PcWorkstation} from './components/PcWorkstation';
import {OfflineIndicator} from './components/PWAInstallButton';
import {
  LICENSE_LOCK_ENABLED_KEY,
  LICENSE_STORAGE_KEY,
  LicenseLockGate,
  LicenseOwnerModal,
  TRIAL_DAYS,
  TRIAL_DURATION_MS,
  TRIAL_START_STORAGE_KEY,
  calculateTrialEndDate,
  verifyLicenseCodeOnServer,
  type ActiveLicenseInfo,
  type TrialStatus,
} from './components/LicenseOwnerModal';
import {useRoomSocket} from './hooks/useRoomSocket';
import type {DeviceRole, SaleRecord, ScanEvent} from './types';
import {generateRoomCode, playTone} from './utils/audio';

function getInitialConfig(): {mode: DeviceRole; roomId: string} {
  if (typeof window === 'undefined') {
    return {mode: 'pc', roomId: 'DEMO01'};
  }

  const params = new URLSearchParams(window.location.search);
  const urlMode = params.get('mode');
  const urlRoom = params.get('room');

  let mode: DeviceRole;
  if (urlMode === 'scanner' || urlMode === 'mobile') {
    mode = 'mobile';
  } else if (urlMode === 'pc') {
    mode = 'pc';
  } else {
    const isMobileViewport =
      window.innerWidth < 768 ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    mode = isMobileViewport ? 'mobile' : 'pc';
  }

  const storedRoom = localStorage.getItem('scanbridge_room_id');
  const rawRoom = urlRoom || storedRoom || generateRoomCode();
  const roomId = rawRoom.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'DEMO01';

  return {mode, roomId};
}

function getInitialTrialStatus(): TrialStatus {
  const now = Date.now();
  const buildStatus = (startMs: number): TrialStatus => {
    const trialStart = new Date(startMs).toISOString();
    const trialEnd = calculateTrialEndDate(startMs);
    const remainingMs = startMs + TRIAL_DURATION_MS - now;
    const expired = remainingMs <= 0;
    const daysRemaining = expired ? 0 : Math.ceil(remainingMs / 86_400_000);
    return {
      daysRemaining,
      expired,
      trialActive: !expired,
      trialStart,
      trialEnd,
    };
  };

  if (typeof window === 'undefined') return buildStatus(now);
  try {
    const raw = window.localStorage.getItem(TRIAL_START_STORAGE_KEY);
    let firstRun = raw ? Number(raw) : NaN;
    if (!Number.isFinite(firstRun) || firstRun <= 0 || firstRun > now + 86_400_000) {
      firstRun = now;
      window.localStorage.setItem(TRIAL_START_STORAGE_KEY, String(firstRun));
    }
    return buildStatus(firstRun);
  } catch {
    return buildStatus(now);
  }
}

export default function App() {
  const initial = getInitialConfig();
  const [role, setRole] = useState<DeviceRole>(initial.mode);
  const [roomId, setRoomId] = useState<string>(initial.roomId);
  const [autoCopyClipboard, setAutoCopyClipboard] = useState<boolean>(false);
  const [lastCompletedSale, setLastCompletedSale] = useState<SaleRecord | null>(null);
  const [licenseModalOpen, setLicenseModalOpen] = useState<boolean>(false);
  const [licenseInitialTab, setLicenseInitialTab] = useState<'client' | 'owner'>('client');
  const [showOwnerTab, setShowOwnerTab] = useState<boolean>(false);
  const [lockEnabled, setLockEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(LICENSE_LOCK_ENABLED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [activeLicense, setActiveLicense] = useState<ActiveLicenseInfo | null>(null);
  const [licenseCheckDone, setLicenseCheckDone] = useState<boolean>(false);
  const [licenseReason, setLicenseReason] = useState<string>('');
  const [trialStatus] = useState<TrialStatus>(() => getInitialTrialStatus());

  useEffect(() => {
    let saved = '';
    try {
      saved = window.localStorage.getItem(LICENSE_STORAGE_KEY) || '';
    } catch {
      saved = '';
    }
    if (!saved) {
      setLicenseCheckDone(true);
      return;
    }
    let cancelled = false;
    verifyLicenseCodeOnServer(saved).then((res) => {
      if (cancelled) return;
      if (res.ok && res.expMs && res.expireLe) {
        setActiveLicense({code: saved.toUpperCase(), expMs: res.expMs, expireLe: res.expireLe});
        setLicenseReason('');
      } else {
        setActiveLicense(null);
        setLicenseReason(res.reason || '');
      }
      setLicenseCheckDone(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleLockEnabled = useCallback((next: boolean) => {
    setLockEnabled(next);
    try {
      window.localStorage.setItem(LICENSE_LOCK_ENABLED_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('scanbridge_room_id', roomId);
    const url = new URL(window.location.href);
    url.searchParams.set('mode', role === 'mobile' ? 'scanner' : 'pc');
    url.searchParams.set('room', roomId);
    window.history.replaceState({}, '', url.toString());
  }, [role, roomId]);

  const handleScanReceived = useCallback(
    (scan: ScanEvent) => {
      if (role === 'pc') {
        playTone(scan.matchedProductId ? 'scan' : 'error');
        if (autoCopyClipboard && scan.source === 'mobile') {
          navigator.clipboard?.writeText(scan.code).catch(() => {});
        }
      }
    },
    [role, autoCopyClipboard]
  );

  const handleSaleCompleted = useCallback((sale: SaleRecord) => {
    setLastCompletedSale(sale);
    playTone('success');
  }, []);

  const {
    roomState,
    status,
    lastScan,
    emitScan,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    checkoutSale,
    upsertProduct,
    importProductsJson,
    deleteProduct,
    updateSettings,
    clearScans,
  } = useRoomSocket({
    roomId,
    role,
    onScanReceived: handleScanReceived,
    onSaleCompleted: handleSaleCompleted,
  });

  const showLockGate =
    licenseCheckDone && !activeLicense && (trialStatus.expired || lockEnabled);

  const openClientActivation = useCallback(() => {
    setShowOwnerTab(false);
    setLicenseInitialTab('client');
    setLicenseModalOpen(true);
  }, []);

  const openOwnerSpace = useCallback(() => {
    setShowOwnerTab(true);
    setLicenseInitialTab('owner');
    setLicenseModalOpen(true);
  }, []);

  const closeLicenseModal = useCallback(() => {
    setLicenseModalOpen(false);
    setShowOwnerTab(false);
  }, []);

  if (role === 'mobile') {
    return (
      <>
        <MobileScanner
          roomId={roomId}
          roomState={roomState}
          status={status}
          lastScan={lastScan}
          onSwitchToPc={() => setRole('pc')}
          onChangeRoom={(next) => setRoomId(next)}
          onEmitScan={emitScan}
          onImportProductsJson={importProductsJson}
          onOpenClientActivation={openClientActivation}
          onOpenOwnerSpace={openOwnerSpace}
        />
        {showLockGate && (
          <LicenseLockGate
            initialMessage={licenseReason}
            variant={trialStatus.expired ? 'trial_expired' : 'license'}
            onActivated={(info) => {
              setActiveLicense(info);
              setLicenseReason('');
            }}
            onOpenOwnerSpace={openOwnerSpace}
          />
        )}
        <LicenseOwnerModal
          open={licenseModalOpen}
          onClose={closeLicenseModal}
          initialTab={licenseInitialTab}
          showOwnerTab={showOwnerTab}
          activeLicense={activeLicense}
          trialStatus={trialStatus}
          lockEnabled={lockEnabled}
          onToggleLockEnabled={handleToggleLockEnabled}
          onLicenseActivated={(info) => {
            setActiveLicense(info);
            if (info) setLicenseReason('');
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <PcWorkstation
        roomId={roomId}
        roomState={roomState}
        status={status}
        lastScan={lastScan}
        lastCompletedSale={lastCompletedSale}
        autoCopyClipboard={autoCopyClipboard}
        onToggleAutoCopy={setAutoCopyClipboard}
        onSwitchToScanner={() => setRole('mobile')}
        onChangeRoom={(next) => setRoomId(next)}
        onEmitScan={emitScan}
        onAddToCart={addToCart}
        onUpdateCartQty={updateCartQty}
        onRemoveFromCart={removeFromCart}
        onClearCart={clearCart}
        onCheckoutSale={checkoutSale}
        onUpsertProduct={upsertProduct}
        onImportProductsJson={importProductsJson}
        onDeleteProduct={deleteProduct}
        onUpdateSettings={updateSettings}
        onClearScans={clearScans}
        onOpenClientActivation={openClientActivation}
        onOpenOwnerSpace={openOwnerSpace}
      />
      {showLockGate && (
        <LicenseLockGate
          initialMessage={licenseReason}
          variant={trialStatus.expired ? 'trial_expired' : 'license'}
          onActivated={(info) => {
            setActiveLicense(info);
            setLicenseReason('');
          }}
          onOpenOwnerSpace={openOwnerSpace}
        />
      )}
      <LicenseOwnerModal
        open={licenseModalOpen}
        onClose={closeLicenseModal}
        initialTab={licenseInitialTab}
        showOwnerTab={showOwnerTab}
        activeLicense={activeLicense}
        trialStatus={trialStatus}
        lockEnabled={lockEnabled}
        onToggleLockEnabled={handleToggleLockEnabled}
        onLicenseActivated={(info) => {
          setActiveLicense(info);
          if (info) setLicenseReason('');
        }}
      />
      <OfflineIndicator />
    </>
  );
}
