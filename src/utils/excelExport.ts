import type {CartItem, CurrencyCode, SaleRecord} from '../types';

function escapeCsvCell(value: string | number): string {
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+([.,]\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[;"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadExcelCsv(filename: string, rows: Array<Array<string | number>>): void {
  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csvBody], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface DailyReportItem {
  barcode?: string;
  label: string;
  amount: number;
}

export interface DailyReportOperation {
  id: string;
  timestamp: string;
  dateKey: string;
  currency: CurrencyCode;
  items: DailyReportItem[];
  total: number;
}

export function exportCartToExcelCsv(
  cart: CartItem[],
  currency: CurrencyCode,
  roomId: string
): void {
  const total = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const rows: Array<Array<string | number>> = [
    ['Code-barres', 'Produit', 'Quantite', `Prix unitaire (${currency})`, `Sous-total (${currency})`],
    ...cart.map((item) => [
      item.barcode,
      item.name,
      item.quantity,
      item.unitPrice.toFixed(2),
      (item.unitPrice * item.quantity).toFixed(2),
    ]),
    ['', '', '', 'TOTAL', total.toFixed(2)],
  ];
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadExcelCsv(`caisse_${roomId}_${dateTag}.csv`, rows);
}

export function exportSalesToExcelCsv(sales: SaleRecord[], roomId: string): void {
  const rows: Array<Array<string | number>> = [
    ['Ticket', 'Date', 'Source', 'Mode paiement', 'Articles', 'Total', 'Devise'],
    ...sales.map((sale) => [
      sale.receiptNumber,
      sale.timestamp,
      sale.source,
      sale.paymentMethod,
      sale.items.map((i) => `${i.quantity}x ${i.name}`).join(' | '),
      sale.total.toFixed(2),
      sale.currency,
    ]),
  ];
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadExcelCsv(`ventes_${roomId}_${dateTag}.csv`, rows);
}

export function exportDailyReportCsv(
  operations: DailyReportOperation[],
  dateKey: string,
  currency: CurrencyCode
): void {
  const totalDay = operations.reduce((sum, op) => sum + op.total, 0);
  const rows: Array<Array<string | number>> = [
    ['Date', 'Heure', 'Nb cases', 'Detail operation', `Total (${currency})`],
    ...operations.map((op) => {
      const timeLabel = new Date(op.timestamp).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const detail = op.items
        .map((i) =>
          i.barcode
            ? `${i.label} [${i.barcode}]: ${i.amount.toFixed(2)}`
            : `${i.label}: ${i.amount.toFixed(2)}`
        )
        .join(' | ');
      return [op.dateKey, timeLabel, op.items.length, detail, op.total.toFixed(2)];
    }),
    ['', '', operations.length, 'TOTAL JOURNALIER', totalDay.toFixed(2)],
  ];
  downloadExcelCsv(`compte_rendu_journalier_${dateKey}.csv`, rows);
}
