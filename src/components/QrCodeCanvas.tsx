import {useEffect, useState} from 'react';
import QRCode from 'qrcode';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  alt: string;
  className?: string;
}

export function QrCodeCanvas({value, size = 180, alt, className = ''}: QrCodeCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    setFailed(false);
    QRCode.toDataURL(value, {
      width: Math.max(240, size * 2),
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (mounted) setDataUrl(url);
      })
      .catch(() => {
        if (mounted) setFailed(true);
      });
    return () => {
      mounted = false;
    };
  }, [value, size]);

  const containerClass = `flex justify-center items-center p-3.5 bg-white border border-slate-200 rounded-lg w-fit max-w-[90%] overflow-visible ${className}`;

  if (failed) {
    return (
      <div className={containerClass}>
        <div
          style={{width: Math.min(size, 250), height: Math.min(size, 250)}}
          className="flex items-center justify-center rounded bg-slate-50 p-3 text-center text-xs text-slate-500"
        >
          QR indisponible
        </div>
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div className={containerClass}>
        <div
          style={{width: Math.min(size, 250), height: Math.min(size, 250)}}
          className="flex items-center justify-center rounded bg-slate-100 text-xs text-slate-500"
        >
          Génération...
        </div>
      </div>
    );
  }

  return (
    <div className={containerClass}>
      <img
        src={dataUrl}
        alt={alt}
        width={Math.min(size, 250)}
        height={Math.min(size, 250)}
        referrerPolicy="no-referrer"
        className="block max-w-[250px] w-full h-auto"
      />
    </div>
  );
}
