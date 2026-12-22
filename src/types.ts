export type DeviceRole = 'pc' | 'mobile';
export type CurrencyCode = 'DA' | 'EUR' | 'USD';

export interface ProduitSchemaJson {
  id: string;
  ref?: string;
  nom: string;
  code_barre: string;
  prix_unitaire: number;
  stock_actuel: number;
  photo_ref?: string;
}

export interface VenteSchemaJson {
  id: string;
  items: string[];
  total: number;
  date: string;
  source: 'Android' | 'PC';
}

export interface Product {
  id: string;
  ref?: string;
  barcode: string;
  name: string;
  brand?: string;
  category: string;
  price: number;
  stock: number;
  dateAdded?: string;
  expiryDate?: string;
  photoRef?: string;
  status?: string;
}

export interface CartItem {
  productId: string;
  barcode: string;
  name: string;
  unitPrice: number;
  quantity: number;
  addedBy?: DeviceRole;
}

export interface ScanEvent {
  id: string;
  code: string;
  format: string;
  source: DeviceRole;
  timestamp: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  matchedPrice: number | null;
  addedToCart: boolean;
}

export interface SaleRecord {
  id: string;
  receiptNumber: string;
  timestamp: string;
  items: CartItem[];
  total: number;
  amountPaid: number;
  changeDue: number;
  paymentMethod: 'Espèces' | 'Carte' | 'Mobile';
  currency: CurrencyCode;
  source: 'Android' | 'PC';
}

export interface RoomPresence {
  pcCount: number;
  mobileCount: number;
}

export interface RoomState {
  roomId: string;
  currency: CurrencyCode;
  autoAddToCart: boolean;
  products: Product[];
  cart: CartItem[];
  scans: ScanEvent[];
  sales: SaleRecord[];
  presence: RoomPresence;
}

export type ClientMessage =
  | { type: 'room:join'; roomId: string; role: DeviceRole }
  | { type: 'scan:emit'; scanId: string; code: string; format?: string; source: DeviceRole }
  | { type: 'cart:add'; productId: string; quantity?: number }
  | { type: 'cart:updateQty'; productId: string; delta: number }
  | { type: 'cart:remove'; productId: string }
  | { type: 'cart:clear' }
  | {
      type: 'sale:checkout';
      amountPaid: number;
      paymentMethod: 'Espèces' | 'Carte' | 'Mobile';
      source?: 'Android' | 'PC';
    }
  | { type: 'product:upsert'; product: Omit<Product, 'id'> & { id?: string } }
  | { type: 'product:importJson'; items: Array<Omit<Product, 'id'> & { id?: string }> }
  | { type: 'product:delete'; productId: string }
  | { type: 'settings:update'; currency?: CurrencyCode; autoAddToCart?: boolean }
  | { type: 'scans:clear' };

export type ServerMessage =
  | { type: 'room:state'; state: RoomState }
  | { type: 'scan:new'; scan: ScanEvent; state: RoomState }
  | { type: 'sale:completed'; sale: SaleRecord; state: RoomState }
  | { type: 'error'; message: string };
