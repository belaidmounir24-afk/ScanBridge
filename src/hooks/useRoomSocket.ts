import {useCallback, useEffect, useRef, useState} from 'react';
import type {
  ClientMessage,
  CurrencyCode,
  DeviceRole,
  Product,
  RoomState,
  SaleRecord,
  ScanEvent,
  ServerMessage,
} from '../types';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting';

interface UseRoomSocketOptions {
  roomId: string;
  role: DeviceRole;
  onScanReceived?: (scan: ScanEvent) => void;
  onSaleCompleted?: (sale: SaleRecord) => void;
}

export function useRoomSocket({
  roomId,
  role,
  onScanReceived,
  onSaleCompleted,
}: UseRoomSocketOptions) {
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [lastScan, setLastScan] = useState<ScanEvent | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingQueueRef = useRef<ClientMessage[]>([]);
  const reconnectTimerRef = useRef<number | null>(null);
  const onScanRef = useRef(onScanReceived);
  const onSaleRef = useRef(onSaleCompleted);

  onScanRef.current = onScanReceived;
  onSaleRef.current = onSaleCompleted;

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      pendingQueueRef.current.push(msg);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let attempt = 0;

    function connect() {
      if (!active) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('connected');
        ws.send(JSON.stringify({type: 'room:join', roomId, role} satisfies ClientMessage));

        while (pendingQueueRef.current.length > 0) {
          const queued = pendingQueueRef.current.shift();
          if (queued) ws.send(JSON.stringify(queued));
        }
      };

      ws.onmessage = (event) => {
        if (!active) return;
        let data: ServerMessage;
        try {
          data = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        if (data.type === 'room:state') {
          setRoomState(data.state);
        } else if (data.type === 'scan:new') {
          setRoomState(data.state);
          setLastScan(data.scan);
          onScanRef.current?.(data.scan);
        } else if (data.type === 'sale:completed') {
          setRoomState(data.state);
          onSaleRef.current?.(data.sale);
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setStatus('reconnecting');
        attempt += 1;
        const delay = Math.min(4000, 500 * attempt);
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      active = false;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomId, role]);

  const emitScan = useCallback(
    (code: string, format = 'QR / Code-barres') => {
      const clean = code.trim();
      if (!clean) return;
      const scanId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      send({type: 'scan:emit', scanId, code: clean, format, source: role});
    },
    [role, send]
  );

  const addToCart = useCallback(
    (productId: string, quantity = 1) => {
      send({type: 'cart:add', productId, quantity});
    },
    [send]
  );

  const updateCartQty = useCallback(
    (productId: string, delta: number) => {
      send({type: 'cart:updateQty', productId, delta});
    },
    [send]
  );

  const removeFromCart = useCallback(
    (productId: string) => {
      send({type: 'cart:remove', productId});
    },
    [send]
  );

  const clearCart = useCallback(() => {
    send({type: 'cart:clear'});
  }, [send]);

  const checkoutSale = useCallback(
    (
      amountPaid: number,
      paymentMethod: 'Espèces' | 'Carte' | 'Mobile',
      source?: 'Android' | 'PC'
    ) => {
      send({type: 'sale:checkout', amountPaid, paymentMethod, source});
    },
    [send]
  );

  const upsertProduct = useCallback(
    (product: Omit<Product, 'id'> & {id?: string}) => {
      send({type: 'product:upsert', product});
    },
    [send]
  );

  const importProductsJson = useCallback(
    (items: Array<Omit<Product, 'id'> & {id?: string}>) => {
      send({type: 'product:importJson', items});
    },
    [send]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      send({type: 'product:delete', productId});
    },
    [send]
  );

  const updateSettings = useCallback(
    (settings: {currency?: CurrencyCode; autoAddToCart?: boolean}) => {
      send({type: 'settings:update', ...settings});
    },
    [send]
  );

  const clearScans = useCallback(() => {
    send({type: 'scans:clear'});
  }, [send]);

  return {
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
  };
}
