import React, {useCallback, useEffect, useState} from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import {useSecretOwnerTrigger} from '../hooks/useSecretOwnerTrigger';

export const SCANBRIDGE_APP_ID = 'SCANBRIDGE_V1';
export const LICENSE_STORAGE_KEY = `app_license_${SCANBRIDGE_APP_ID}`;
export const LICENSE_LOCK_ENABLED_KEY = 'scanbridge_license_gate_enabled';
export const TRIAL_START_STORAGE_KEY = 'app_install_date';
export const TRIAL_DAYS = 30;
export const TRIAL_DURATION_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;
export const PHI = 1.6180339887;

export function calculateTrialEndDate(startMs: number = Date.now()): string {
  return new Date(startMs + TRIAL_DURATION_MS).toISOString();
}

export const SELLER_SUPPORT = {
  whatsappNumber: '+213697296059',
  whatsappDisplay: '+213 697 296 059',
  whatsappUrl:
    "https://wa.me/213697296059?text=Bonjour%2C%20je%20souhaite%20obtenir%20un%20code%20d'activation%20annuel%20ScanBridge.",
  email: 'belaidmounir24@gmail.com',
  emailUrl:
    'mailto:belaidmounir24@gmail.com?subject=Licence%20ScanBridge%20-%20Demande%20de%20cl%C3%A9',
} as const;

const SellerSupportBlock: React.FC = () => (
  <div className="secondary-actions pt-3 border-t border-slate-800 space-y-2.5 text-left">
    <p className="text-[11px] font-medium text-slate-400 text-center">
      Obtenir un code d’activation annuel :
    </p>
    <div className="grid grid-cols-1 gap-2">
      <a
        href={SELLER_SUPPORT.whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="w-full min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span>WhatsApp · {SELLER_SUPPORT.whatsappDisplay}</span>
      </a>
      <a
        href={SELLER_SUPPORT.emailUrl}
        className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors break-all"
      >
        <Mail className="w-4 h-4 shrink-0 text-sky-400" />
        <span>{SELLER_SUPPORT.email}</span>
      </a>
    </div>
  </div>
);

export interface TrialStatus {
  daysRemaining: number;
  expired: boolean;
  trialActive: boolean;
  trialStart: string;
  trialEnd: string;
}

interface ActivationCardProps {
  isTrial: boolean;
  trialDate?: string;
  daysRemaining?: number;
  trialExpired?: boolean;
  activeLicense: ActiveLicenseInfo | null;
  onClearLicense: () => void;
  children: React.ReactNode;
}

const ActivationCard: React.FC<ActivationCardProps> = ({
  isTrial,
  trialDate,
  daysRemaining = 0,
  trialExpired = false,
  activeLicense,
  onClearLicense,
  children,
}) => {
  const [showEarlyForm, setShowEarlyForm] = useState(false);
  const progressPercent = Math.max(0, Math.min(100, Math.round((daysRemaining / TRIAL_DAYS) * 100)));

  if (activeLicense) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-slate-950 p-[1.618rem] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Licence ScanBridge active</div>
              <div className="text-xs text-slate-400 font-mono-num">
                Valide jusqu’au {activeLicense.expireLe}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearLicense}
            className="text-xs text-rose-400 hover:underline shrink-0"
          >
            Retirer
          </button>
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-[1.618rem] space-y-4">
      {isTrial && trialDate ? (
        <div className="space-y-3">
          <div>
            <h3 className="activation-title font-bold text-white leading-tight">
              Période d’essai active
            </h3>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-400 font-mono-num">
                Expire le : {new Date(trialDate).toLocaleDateString('fr-FR')}
              </p>
              <span className="text-xs font-semibold font-mono-num text-sky-400 shrink-0">
                {daysRemaining} / {TRIAL_DAYS} j
              </span>
            </div>
          </div>

          <progress
            value={progressPercent}
            max={100}
            aria-label="Progression de la période d’essai"
            className="block w-full h-[0.809rem] rounded-full overflow-hidden appearance-none bg-slate-800 [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-gradient-to-r [&::-webkit-progress-value]:from-sky-500 [&::-webkit-progress-value]:to-emerald-400 [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-sky-500 [&::-moz-progress-bar]:rounded-full"
          />

          <button
            type="button"
            onClick={() => setShowEarlyForm((prev) => !prev)}
            className="text-xs font-medium text-sky-400 hover:text-sky-300 underline-offset-2 hover:underline"
          >
            {showEarlyForm ? 'Masquer le formulaire' : 'J’ai déjà un code d’activation'}
          </button>

          {showEarlyForm && <div className="pt-2 border-t border-slate-800 space-y-3">{children}</div>}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <h3 className="activation-title font-bold text-white leading-tight flex items-center gap-2">
              <Lock className={`w-5 h-5 shrink-0 ${trialExpired ? 'text-rose-400' : 'text-slate-400'}`} />
              <span>{trialExpired ? 'Version d’essai expirée' : 'Activation requise'}</span>
            </h3>
            <p className="text-xs text-rose-400 font-mono-num">
              {trialExpired
                ? `Vos ${TRIAL_DAYS} jours gratuits sont terminés`
                : 'App ID : SCANBRIDGE_V1'}
            </p>
          </div>
          {children}
        </div>
      )}
    </div>
  );
};

export interface ActiveLicenseInfo {
  code: string;
  expMs: number;
  expireLe: string;
}

interface IssuedLicenseRecord {
  id: string;
  date: string;
  appId: 'SCANBRIDGE_V1' | 'CAISSE_POS_V1' | 'LINGUAPULSE_V1';
  client: string;
  price: string;
  days: number;
  code: string;
  expireLe: string;
  expMs: number;
}

const APP_LABELS: Record<IssuedLicenseRecord['appId'], string> = {
  SCANBRIDGE_V1: 'ScanBridge (Scanner Code-Barres)',
  CAISSE_POS_V1: 'Caisse POS (Supérette)',
  LINGUAPULSE_V1: 'LinguaPulse (Jeu Anglais)',
};

export async function verifyLicenseCodeOnServer(
  code: string,
  appId: string = SCANBRIDGE_APP_ID
): Promise<{ok: boolean; reason?: string; expMs?: number; expireLe?: string}> {
  try {
    const res = await fetch('/api/licenses/verify', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({appId, code}),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      reason: typeof data?.reason === 'string' ? data.reason : undefined,
      expMs: typeof data?.expMs === 'number' ? data.expMs : undefined,
      expireLe: typeof data?.expireLe === 'string' ? data.expireLe : undefined,
    };
  } catch {
    return {ok: false, reason: 'Vérification impossible (hors ligne).'};
  }
}

interface LicenseLockGateProps {
  initialMessage?: string;
  variant?: 'license' | 'trial_expired';
  onActivated: (info: ActiveLicenseInfo) => void;
  onOpenOwnerSpace: () => void;
}

export const LicenseLockGate: React.FC<LicenseLockGateProps> = ({
  initialMessage = '',
  variant = 'license',
  onActivated,
  onOpenOwnerSpace,
}) => {
  const isTrialExpired = variant === 'trial_expired';
  const [codeInput, setCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState(initialMessage);
  const [submitting, setSubmitting] = useState(false);
  const handleSecretTap = useSecretOwnerTrigger(onOpenOwnerSpace);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) {
      setErrorMsg('Saisissez votre code d’activation.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    const result = await verifyLicenseCodeOnServer(cleaned, SCANBRIDGE_APP_ID);
    setSubmitting(false);
    if (result.ok && result.expMs && result.expireLe) {
      try {
        window.localStorage.setItem(LICENSE_STORAGE_KEY, cleaned.toUpperCase());
      } catch {
        // Ignore storage errors
      }
      onActivated({
        code: cleaned.toUpperCase(),
        expMs: result.expMs,
        expireLe: result.expireLe,
      });
    } else {
      setErrorMsg(result.reason || 'Code invalide.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#080c17] text-slate-50 flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-[#131c31] border border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
        <button
          type="button"
          onClick={handleSecretTap}
          className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center mx-auto cursor-default focus:outline-none"
        >
          <Lock className="w-6 h-6 text-sky-400" />
        </button>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-white">
            {isTrialExpired ? 'Version d’essai expirée' : 'Activation requise'}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isTrialExpired
              ? `Vos ${TRIAL_DAYS} jours gratuits sont terminés. Entrez votre code d’activation pour continuer.`
              : 'Abonnement annuel actif requis. Contactez le propriétaire pour obtenir votre code d’accès personnel.'}
          </p>
        </div>

        <form onSubmit={handleActivate} className="activation-wrapper">
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX"
            maxLength={16}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-center text-base font-mono-num tracking-widest focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 text-sm transition-colors"
          >
            {submitting
              ? 'Vérification...'
              : isTrialExpired
                ? 'Activer Pro'
                : 'Activer l’application'}
          </button>
        </form>

        {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}

        <SellerSupportBlock />
      </div>
    </div>
  );
};

interface LicenseOwnerModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'client' | 'owner';
  showOwnerTab?: boolean;
  activeLicense: ActiveLicenseInfo | null;
  trialStatus?: TrialStatus;
  lockEnabled: boolean;
  onToggleLockEnabled: (next: boolean) => void;
  onLicenseActivated: (info: ActiveLicenseInfo | null) => void;
}

export const LicenseOwnerModal: React.FC<LicenseOwnerModalProps> = ({
  open,
  onClose,
  initialTab = 'client',
  showOwnerTab = false,
  activeLicense,
  trialStatus,
  lockEnabled,
  onToggleLockEnabled,
  onLicenseActivated,
}) => {
  const [tab, setTab] = useState<'client' | 'owner'>(
    showOwnerTab ? initialTab : 'client'
  );

  // Client activation state
  const [clientCode, setClientCode] = useState('');
  const [clientMsg, setClientMsg] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Owner auth state (Bearer token held purely in React memory)
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envConfigured, setEnvConfigured] = useState(false);
  const [envSecretConfigured, setEnvSecretConfigured] = useState(false);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Generator state
  const [appId, setAppId] = useState<IssuedLicenseRecord['appId']>('SCANBRIDGE_V1');
  const [clientName, setClientName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [daysInput, setDaysInput] = useState('365');
  const [generated, setGenerated] = useState<IssuedLicenseRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [genError, setGenError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [history, setHistory] = useState<IssuedLicenseRecord[]>([]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/licenses/status');
      if (!res.ok) return;
      const data = await res.json();
      setNeedsSetup(Boolean(data?.needsSetup));
      setEnvConfigured(Boolean(data?.envConfigured));
      setEnvSecretConfigured(Boolean(data?.envSecretConfigured));
    } catch {
      // Ignore network errors
    }
  }, []);

  const fetchHistory = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/licenses/history', {
        headers: {Authorization: `Bearer ${token}`},
      });
      if (res.status === 401) {
        setOwnerToken(null);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.logs)) {
        setHistory(data.logs);
      }
    } catch {
      // Ignore network errors
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(showOwnerTab ? initialTab : 'client');
    if (showOwnerTab) {
      void fetchStatus();
      if (ownerToken) {
        void fetchHistory(ownerToken);
      }
    }
  }, [fetchHistory, fetchStatus, initialTab, open, ownerToken, showOwnerTab]);

  if (!open) return null;

  const handleVerifyClientCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = clientCode.trim();
    if (!cleaned) {
      setClientMsg({type: 'err', text: 'Entrez un code au format XXXX-XXXX-XXXX.'});
      return;
    }
    setVerifying(true);
    setClientMsg(null);
    const res = await verifyLicenseCodeOnServer(cleaned, SCANBRIDGE_APP_ID);
    setVerifying(false);
    if (res.ok && res.expMs && res.expireLe) {
      try {
        window.localStorage.setItem(LICENSE_STORAGE_KEY, cleaned.toUpperCase());
      } catch {
        // Ignore storage errors
      }
      onLicenseActivated({
        code: cleaned.toUpperCase(),
        expMs: res.expMs,
        expireLe: res.expireLe,
      });
      setClientCode('');
      setClientMsg({type: 'ok', text: `Licence active jusqu’au ${res.expireLe}.`});
    } else {
      setClientMsg({type: 'err', text: res.reason || 'Code invalide.'});
    }
  };

  const handleClearClientLicense = () => {
    try {
      window.localStorage.removeItem(LICENSE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    onLicenseActivated(null);
    setClientMsg({type: 'ok', text: 'Code retiré de cet appareil.'});
  };

  const handleSetupOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinInput.trim();
    if (pin.length < 4) {
      setPinError('Choisissez un code PIN de 4 caractères minimum.');
      return;
    }
    if (pin !== pinConfirm.trim()) {
      setPinError('Les deux codes PIN ne correspondent pas.');
      return;
    }
    setAuthLoading(true);
    setPinError('');
    try {
      const res = await fetch('/api/licenses/setup', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({pin}),
      });
      const data = await res.json();
      if (!res.ok || !data?.token) {
        setPinError(data?.error || 'Impossible de configurer le PIN.');
        return;
      }
      setNeedsSetup(false);
      setPinInput('');
      setPinConfirm('');
      setOwnerToken(data.token);
      void fetchHistory(data.token);
    } catch {
      setPinError('Erreur réseau.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUnlockOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinInput.trim();
    if (!pin) {
      setPinError('Saisissez votre code PIN.');
      return;
    }
    setAuthLoading(true);
    setPinError('');
    try {
      const res = await fetch('/api/licenses/unlock', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({pin}),
      });
      const data = await res.json();
      if (!res.ok || !data?.token) {
        setPinError(data?.error || 'Code incorrect.');
        return;
      }
      setPinInput('');
      setOwnerToken(data.token);
      void fetchHistory(data.token);
    } catch {
      setPinError('Erreur réseau.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLockOwner = async () => {
    const token = ownerToken;
    setOwnerToken(null);
    setGenerated(null);
    setPinError('');
    if (token) {
      fetch('/api/licenses/lock', {
        method: 'POST',
        headers: {Authorization: `Bearer ${token}`},
      }).catch(() => {});
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerToken) return;
    setGenerating(true);
    setGenError('');
    setCopiedCode(false);
    try {
      const res = await fetch('/api/licenses/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          appId,
          client: clientName.trim() || 'Client',
          price: customPrice.trim() || 'Non précisé',
          days: Number(daysInput) || 365,
        }),
      });
      if (res.status === 401) {
        setOwnerToken(null);
        setPinError('Session expirée. Reconnectez-vous.');
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.record) {
        setGenError(data?.error || 'Erreur lors de la génération.');
        return;
      }
      setGenerated(data.record);
      setHistory((prev) => [data.record, ...prev]);
    } catch {
      setGenError('Erreur réseau.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyCode = async () => {
    if (!generated?.code) return;
    try {
      await navigator.clipboard.writeText(generated.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'registre_licences_proprietaire.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        className={`w-full max-h-[90vh] overflow-y-auto bg-[#0f172a] border border-slate-700 text-slate-50 shadow-2xl ${
          showOwnerTab ? 'max-w-lg rounded-2xl' : 'modal-activation'
        }`}
      >
        {/* Header */}
        <div
          className={`sticky top-0 bg-[#0f172a]/95 backdrop-blur-xs border-b border-slate-800 flex items-center justify-between gap-3 ${
            showOwnerTab ? 'px-5 py-4' : 'pb-[var(--padding-minor)] mb-[var(--padding-minor)]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-bold text-white">
              {showOwnerTab ? 'Licences & Espace Privé' : 'Activation client'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs (Owner tab strictly hidden unless unlocked via secret 5-tap trigger) */}
        {showOwnerTab && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setTab('client')}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  tab === 'client' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Activation client
              </button>
              <button
                type="button"
                onClick={() => setTab('owner')}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  tab === 'owner' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Compte Propriétaire
              </button>
            </div>
          </div>
        )}

        <div className={showOwnerTab ? 'p-5 space-y-4' : 'pt-[var(--padding-minor)]'}>
          {tab === 'client' || !showOwnerTab ? (
            <div className="activation-wrapper">
              <ActivationCard
                isTrial={Boolean(trialStatus?.trialActive)}
                trialDate={trialStatus?.trialEnd}
                daysRemaining={trialStatus?.daysRemaining}
                trialExpired={Boolean(trialStatus?.expired)}
                activeLicense={activeLicense}
                onClearLicense={handleClearClientLicense}
              >
                <form onSubmit={handleVerifyClientCode} className="activation-wrapper">
                  <label className="block text-xs text-slate-400">
                    Entrer un code d’activation annuel
                  </label>
                  <input
                    type="text"
                    value={clientCode}
                    onChange={(e) => setClientCode(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX-XXXX"
                    maxLength={16}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-900 text-white text-center text-base font-mono-num tracking-widest focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="submit"
                    disabled={verifying}
                    className="btn-primary w-full rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 text-sm transition-colors"
                  >
                    {verifying ? 'Vérification...' : 'Vérifier & activer'}
                  </button>
                </form>
              </ActivationCard>

              {clientMsg && (
                <p
                  className={`text-xs rounded-lg px-3 py-2 border ${
                    clientMsg.type === 'ok'
                      ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-950/60 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {clientMsg.text}
                </p>
              )}

              <SellerSupportBlock />

              <label className="flex items-start gap-2.5 pt-3 border-t border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lockEnabled}
                  onChange={(e) => onToggleLockEnabled(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-sky-500 focus:ring-sky-500"
                />
                <span className="text-xs text-slate-300 leading-relaxed">
                  Exiger une licence active au démarrage (écran de verrouillage client).
                </span>
              </label>
            </div>
          ) : !ownerToken ? (
            needsSetup ? (
              <form onSubmit={handleSetupOwnerPin} className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">
                    Configuration initiale du PIN propriétaire
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Créez votre code PIN privé pour générer vos codes d’activation. Il est haché et
                    vérifié uniquement sur le serveur.
                  </p>
                </div>
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Nouveau PIN (min. 4 caractères)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-950 text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value)}
                  placeholder="Confirmer le PIN"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-950 text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full min-h-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm"
                >
                  {authLoading ? 'Enregistrement...' : 'Enregistrer le PIN & ouvrir'}
                </button>
                {pinError && <p className="text-xs text-rose-400">{pinError}</p>}
              </form>
            ) : (
              <form onSubmit={handleUnlockOwner} className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">Accès Restreint</h3>
                  <p className="text-xs text-slate-400">
                    Entrez votre code PIN propriétaire pour accéder au générateur de licences.
                  </p>
                </div>
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-center tracking-widest focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full min-h-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{authLoading ? 'Vérification...' : 'Déverrouiller'}</span>
                </button>
                {pinError && <p className="text-xs text-rose-400">{pinError}</p>}
              </form>
            )
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">Compte Propriétaire</span>
                <button
                  type="button"
                  onClick={handleLockOwner}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
                >
                  Verrouiller
                </button>
              </div>

              {(!envConfigured || !envSecretConfigured) && (
                <div className="text-[11px] text-amber-200 bg-amber-950/50 border border-amber-500/30 rounded-xl p-3 leading-relaxed">
                  Pensez à définir <strong className="font-mono-num">LICENSE_OWNER_PIN</strong> et{' '}
                  <strong className="font-mono-num">LICENSE_MASTER_SECRET</strong> dans{' '}
                  <strong>Settings → Secrets</strong> pour conserver vos codes et votre accès après
                  redémarrage.
                </div>
              )}

              <form onSubmit={handleGenerate} className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Application concernée</label>
                  <select
                    value={appId}
                    onChange={(e) => setAppId(e.target.value as IssuedLicenseRecord['appId'])}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {(Object.keys(APP_LABELS) as IssuedLicenseRecord['appId'][]).map((id) => (
                      <option key={id} value={id}>
                        {APP_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Nom du client / Commerce
                  </label>
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Ex : Supérette El Baraka"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Tarif convenu (privé)
                    </label>
                    <input
                      type="text"
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      placeholder="Ex : 6000 DA"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Durée (jours)</label>
                    <input
                      type="number"
                      min="1"
                      max="3650"
                      value={daysInput}
                      onChange={(e) => setDaysInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-sm font-mono-num text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={generating}
                  className="w-full min-h-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm"
                >
                  {generating ? 'Génération...' : 'Générer le code discret'}
                </button>
                {genError && <p className="text-xs text-rose-400">{genError}</p>}
              </form>

              {generated && (
                <div className="p-4 rounded-xl bg-slate-950 border border-dashed border-sky-400/60 text-center space-y-2">
                  <div className="text-[11px] text-slate-400">
                    Code d’activation ({generated.appId}) :
                  </div>
                  <div className="text-xl font-extrabold font-mono-num tracking-widest text-emerald-400">
                    {generated.code}
                  </div>
                  <div className="text-xs text-slate-400">
                    Valide jusqu’au : {generated.expireLe}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="w-full min-h-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Code copié</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        <span>Copier le code</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">
                    Historique des licences ({history.length})
                  </h3>
                  <button
                    type="button"
                    disabled={history.length === 0}
                    onClick={handleExportBackup}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    <span>Exporter JSON</span>
                  </button>
                </div>

                {history.length === 0 ? (
                  <p className="text-xs text-slate-400">Aucune licence générée.</p>
                ) : (
                  <div className="divide-y divide-slate-800 max-h-48 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950">
                    {history.slice(0, 20).map((item) => (
                      <div key={item.id} className="p-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-white">{item.client}</span>
                          <span className="text-[10px] font-mono-num text-sky-400">
                            {item.appId}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-slate-400">
                          <span className="font-mono-num text-emerald-400">{item.code}</span>
                          <span>
                            {item.price} · Exp : {item.expireLe}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
