import type {
  Product,
  ProduitSchemaJson,
  SaleRecord,
  VenteSchemaJson,
} from '../types';

export function isImageDataUrl(value?: string): boolean {
  if (!value) return false;
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value.trim());
}

export function parseProductJsonInput(
  raw: string
): Array<Omit<Product, 'id'> & {id?: string}> {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }

  const rawList = Array.isArray(parsed) ? parsed : [parsed];
  const expandedList: Array<Record<string, unknown>> = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    if (obj.produit && typeof obj.produit === 'object' && !Array.isArray(obj.produit)) {
      expandedList.push(obj.produit as Record<string, unknown>);
    } else if (Array.isArray(obj.produits)) {
      for (const p of obj.produits) {
        if (p && typeof p === 'object') {
          expandedList.push(p as Record<string, unknown>);
        }
      }
    } else if (
      !('code_barre' in obj) &&
      !('barcode' in obj) &&
      !('code' in obj) &&
      !('ean' in obj)
    ) {
      // Support dictionary format: { "6132004000015": { "nom": "Lait", "prix": 1.5 } }
      for (const [key, val] of Object.entries(obj)) {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          const nested = val as Record<string, unknown>;
          expandedList.push({
            code_barre: nested.code_barre ?? nested.barcode ?? key,
            ...nested,
          });
        }
      }
    } else {
      expandedList.push(obj);
    }
  }

  const results: Array<Omit<Product, 'id'> & {id?: string}> = [];

  for (const obj of expandedList) {
    const rawBarcode = obj.code_barre ?? obj.barcode ?? obj.code ?? obj.ean;
    if (!rawBarcode) continue;

    const barcode = String(rawBarcode).trim();
    if (!barcode) continue;

    const rawName =
      (typeof obj.produit === 'string' ? obj.produit : undefined) ??
      obj.nom ??
      obj.product_name ??
      obj.name ??
      'Nom_A_Completer';
    const name = String(rawName).trim() || 'Nom_A_Completer';
    const rawRef = obj.ref ?? obj.reference;
    const ref = rawRef ? String(rawRef).trim() : undefined;
    const rawBrand = obj.marque ?? obj.brand;
    const brand = rawBrand ? String(rawBrand).trim() : undefined;
    const category = String(obj.categorie ?? obj.category ?? 'À classer').trim() || 'À classer';
    const price = Math.max(
      0,
      Number(obj.prix_unitaire ?? obj.prix ?? obj.price ?? 0) || 0
    );
    const stock = Math.max(
      0,
      Math.round(Number(obj.stock_actuel ?? obj.stock ?? 1) || 0)
    );
    const dateAdded = obj.date_ajout ?? obj.dateAdded;
    const expiryDate =
      obj.date_peremption ?? obj.date_expiration ?? obj.expiry_date ?? obj.expiryDate;
    const photoRef = obj.image ?? obj.photo_ref ?? obj.photoRef;
    const status = obj.statut ?? obj.status;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;

    results.push({
      ...(id ? {id} : {}),
      ...(ref ? {ref} : {}),
      barcode,
      name,
      ...(brand ? {brand} : {}),
      category,
      price,
      stock,
      dateAdded: dateAdded ? String(dateAdded).trim() : undefined,
      expiryDate: expiryDate ? String(expiryDate).trim() : undefined,
      photoRef: photoRef ? String(photoRef).trim() : undefined,
      status: status ? String(status).trim() : undefined,
    });
  }

  return results;
}

export function productToProduitSchema(p: Product): ProduitSchemaJson {
  return {
    id: p.id,
    ...(p.ref ? {ref: p.ref} : {}),
    nom: p.name,
    code_barre: p.barcode,
    prix_unitaire: p.price,
    stock_actuel: p.stock,
    ...(p.photoRef ? {photo_ref: p.photoRef} : {}),
  };
}

export function saleToVenteSchema(sale: SaleRecord): VenteSchemaJson {
  return {
    id: sale.id,
    items: sale.items.flatMap((item) =>
      Array.from({length: Math.max(1, item.quantity)}, () => item.productId)
    ),
    total: sale.total,
    date: sale.timestamp,
    source: sale.source,
  };
}

export function productToFrenchJson(p: Product): Record<string, unknown> {
  return {
    id: p.id,
    ...(p.ref ? {ref: p.ref} : {}),
    nom: p.name,
    produit: p.name,
    ...(p.brand ? {marque: p.brand} : {}),
    barcode: p.barcode,
    code_barre: p.barcode,
    categorie: p.category,
    prix: p.price,
    prix_unitaire: p.price,
    stock_actuel: p.stock,
    date_ajout: p.dateAdded ?? new Date().toISOString().slice(0, 10),
    ...(p.expiryDate
      ? {date_peremption: p.expiryDate, date_expiration: p.expiryDate}
      : {}),
    ...(p.photoRef ? {image: p.photoRef, photo_ref: p.photoRef} : {}),
    statut: p.status ?? (p.stock > 0 ? 'en_stock' : 'rupture'),
  };
}
