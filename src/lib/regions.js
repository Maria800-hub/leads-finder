'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '../../config/regions.json');

// wholesaler / distributor / supplier in each language (buyer words only; the product text stays as typed)
const LOCAL_TERMS = {
  ar: ['تاجر جملة', 'موزع', 'مورد'], es: ['mayorista', 'distribuidor', 'proveedor'], fr: ['grossiste', 'distributeur', 'fournisseur'],
  de: ['Großhändler', 'Distributor', 'Lieferant'], pt: ['atacadista', 'distribuidor', 'fornecedor'], tr: ['toptancı', 'distribütör', 'tedarikçi'],
  ru: ['оптовик', 'дистрибьютор', 'поставщик'], it: ['grossista', 'distributore', 'fornitore'], nl: ['groothandel', 'distributeur', 'leverancier'],
  zh: ['批发商', '经销商', '供应商'], ja: ['卸売業者', '販売代理店', 'サプライヤー'], ko: ['도매업체', '유통업체', '공급업체'],
  id: ['grosir', 'distributor', 'pemasok'], vi: ['nhà bán buôn', 'nhà phân phối', 'nhà cung cấp'], th: ['ผู้ค้าส่ง', 'ผู้จัดจำหน่าย', 'ซัพพลายเออร์'],
  hi: ['थोक विक्रेता', 'वितरक', 'आपूर्तिकर्ता'], pl: ['hurtownia', 'dystrybutor', 'dostawca'], ro: ['angrosist', 'distribuitor', 'furnizor'],
  cs: ['velkoobchod', 'distributor', 'dodavatel'], hu: ['nagykereskedő', 'forgalmazó', 'beszállító']
};

let cache = null;
const load = () => (cache || (cache = JSON.parse(fs.readFileSync(FILE, 'utf8'))));

const listRegions = () => load().regions.map((r) => ({ id: r.id, label: r.label, countries: r.countries }));
const getRegion = (id) => load().regions.find((r) => r.id === id) || null;

module.exports = { listRegions, getRegion, LOCAL_TERMS };
