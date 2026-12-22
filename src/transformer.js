/**
 * Transformer module to map SAP B1 Service Layer responses
 * into the required Ingestion API payloads.
 */

/**
 * Normalizes boolean/yes-no values.
 * Supports SAP Service Layer enums ('tYES', 'tNO'), standard DB flags ('Y', 'N'),
 * boolean true/false, numbers (1/0), and Spanish variations ('S', 'TSI').
 * 
 * @param {*} val - Input value to normalize
 * @param {string} [format='Y_N'] - Output format: 'Y_N' ('Y'/'N') or 'tYES'/'tNO' ('tYES'/'tNO')
 * @returns {string} Normalized string
 */
function toYesNo(val, format = 'Y_N') {
  const isTFormat = (
    String(format).toUpperCase() === 'TYES' || 
    String(format).toUpperCase() === 'TNO' || 
    String(format).toUpperCase() === 'TYES_TNO'
  );

  if (val === undefined || val === null) {
    return isTFormat ? 'tNO' : 'N';
  }

  const str = String(val).trim().toUpperCase();
  const isYes = (str === 'TYES' || str === 'Y' || str === 'TRUE' || str === '1' || str === 'S' || str === 'TSI');

  if (isTFormat) {
    return isYes ? 'tYES' : 'tNO';
  }
  return isYes ? 'Y' : 'N';
}

function toTYesNo(val) {
  return toYesNo(val, 'tYES');
}

function toStringOrNull(val) {
  if (val === undefined || val === null || val === '') return null;
  return String(val);
}

function toNumberOrNull(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : num;
}

function mapCardType(val) {
  if (!val) return 'C';
  if (val === 'cCustomer') return 'C';
  if (val === 'cSupplier') return 'S';
  if (val === 'cLid') return 'L';
  return String(val).charAt(0).toUpperCase();
}

/**
 * Transforms BusinessPartners Service Layer object into Ingestion OC_RD payload
 * @param {Object} bp - SAP B1 BusinessPartners Service Layer JSON object
 * @returns {Object} Target ingestion payload
 */
function transformBusinessPartner(bp) {
  if (!bp) {
    throw new Error('BusinessPartner data is null or empty');
  }

  return {
    CardCode: bp.CardCode || '',
    CardName: bp.CardName || '',
    GroupCode: toNumberOrNull(bp.GroupCode),
    GroupNum: toNumberOrNull(bp.PayTermsGrpCode ?? bp.GroupNum),
    LicTradNum: toStringOrNull(bp.FederalTaxID ?? bp.LicTradNum),
    ListNum: toNumberOrNull(bp.PriceListNum ?? bp.ListNum),
    SlpCode: toNumberOrNull(bp.SalesPersonCode ?? bp.SlpCode),
    // Mapping Service Layer Properties3..7 (QryGroup3..7 in OCRD) to QryLunes..Viernes
    QryLunes: toYesNo(bp.Properties3 ?? bp.QryGroup3 ?? bp.QryLunes),
    QryMartes: toYesNo(bp.Properties4 ?? bp.QryGroup4 ?? bp.QryMartes),
    QryMiercoles: toYesNo(bp.Properties5 ?? bp.QryGroup5 ?? bp.QryMiercoles),
    QryJueves: toYesNo(bp.Properties6 ?? bp.QryGroup6 ?? bp.QryJueves),
    QryViernes: toYesNo(bp.Properties7 ?? bp.QryGroup7 ?? bp.QryViernes),
    AgentCode: toStringOrNull(bp.AgentCode),
    U_Latitud: toStringOrNull(bp.U_Latitud),
    U_Longitud: toStringOrNull(bp.U_Longitud),
    U_jCANAL: toStringOrNull(bp.U_jCANAL),
    U_jSUBCANAL: toStringOrNull(bp.U_jSUBCANAL),
    AliasName: toStringOrNull(bp.AliasName),
    CardType: mapCardType(bp.CardType),
    Currency: toStringOrNull(bp.Currency) || 'GS',
    Phone1: toStringOrNull(bp.Phone1),
    Cellular: toStringOrNull(bp.Cellular),
    E_Mail: toStringOrNull(bp.EmailAddress ?? bp.E_Mail),
    validFor: toYesNo(bp.Valid ?? bp.validFor),
    frozenFor: toYesNo(bp.Frozen ?? bp.frozenFor),
    GlblLocNum: toStringOrNull(bp.GlobalLocationNumber ?? bp.GlblLocNum),
    U_SubCanal: toStringOrNull(bp.U_SubCanal),
    U_Repositor: toStringOrNull(bp.U_Repositor)
  };
}

/**
 * Maps SAP Service Layer AddressType to Ingestion AdresType ('B' / 'S')
 */
function mapAdresType(type) {
  if (!type) return 'S';
  const str = String(type).trim();
  if (str === 'bo_ShipTo' || str.toUpperCase() === 'S' || str.toUpperCase() === 'SHIPTO') return 'S';
  if (str === 'bo_BillTo' || str.toUpperCase() === 'B' || str.toUpperCase() === 'BILLTO') return 'B';
  return str;
}

/**
 * Transforms BusinessPartners BPAddresses line into Ingestion tbl_crd1 payload
 * @param {string} cardCode
 * @param {Object} addr - SAP B1 BPAddresses object
 * @returns {Object} Target CRD1 payload
 */
function transformAddress(cardCode, addr) {
  return {
    CardCode: String(cardCode || '').trim(),
    Address: toStringOrNull(addr.AddressName ?? addr.Address) || '',
    Street: toStringOrNull(addr.Street) || null,
    AdresType: mapAdresType(addr.AddressType ?? addr.AdresType)
  };
}

/**
 * Transforms Items Service Layer object into Ingestion tbl_oitm payload
 * Matching the updated Ingestion API schema:
 * {
 *   "ItemCode": "A0001",
 *   "ItemName": "Artículo de ejemplo",
 *   "ArTaxCode": "IVA_10",
 *   "ItemsGroupCode": "100.000000",
 *   "Properties3": "tYES",
 *   "SalesUnitWeight": "1.250000",
 *   "DefaultWarehouse": "ITG-HAM",
 *   "Valid": "tYES",
 *   "Frozen": "tNO",
 *   "U_ItemQty": "12.000000",
 *   "U_beas_vg": "2"
 * }
 * @param {Object} item - SAP B1 Items Service Layer JSON object
 * @param {Object} [options={}] - Options or bodyTemplate
 * @returns {Object} Target ingestion payload for tbl_oitm
 */
function transformItem(item, options = {}) {
  if (!item) {
    throw new Error('Item data is null or empty');
  }

  // 1. ItemCode & ItemName
  const itemCode = String(item.ItemCode || '').trim();
  const itemName = String(item.ItemName || '').trim();

  // 2. ArTaxCode (ej: 'IVA_10')
  let arTaxCode = 'IVA_10';
  if (item.ArTaxCode !== undefined && item.ArTaxCode !== null && String(item.ArTaxCode).trim() !== '') {
    arTaxCode = String(item.ArTaxCode).trim();
  } else if (item.TaxCodeAR !== undefined && item.TaxCodeAR !== null) {
    const strTax = String(item.TaxCodeAR).trim();
    arTaxCode = strTax.startsWith('IVA_') ? strTax : (strTax === '10' || strTax === '5' ? `IVA_${strTax}` : strTax);
  }

  // 3. ItemsGroupCode (ej: '100.000000', string numérico con 6 decimales)
  const rawGrpCode = item.ItemsGroupCode ?? item.ItmsGrpCod ?? 100;
  const numGrpCode = Number(rawGrpCode);
  const itemsGroupCode = !isNaN(numGrpCode) ? numGrpCode.toFixed(6) : '100.000000';

  // 4. Properties3 (ej: 'tYES' o 'tNO')
  const rawProperties3 = item.Properties3 ?? item.properties3 ?? item.Properties_3 ?? item.QryGroup3 ?? item.qrygroup3 ?? item.QryInventario ?? item.qryinventario ?? item.InventoryItem;
  const properties3 = toYesNo(rawProperties3 ?? 'tNO', 'tYES');

  // 5. SalesUnitWeight (ej: '1.250000', string numérico con 6 decimales)
  const rawWeight = item.SalesUnitWeight !== undefined ? item.SalesUnitWeight : (item.SWeight1 !== undefined ? item.SWeight1 : 0);
  const numWeight = Number(rawWeight);
  const salesUnitWeight = !isNaN(numWeight) ? numWeight.toFixed(6) : '0.000000';

  // 6. DefaultWarehouse (ej: 'ITG-HAM' o '01')
  const defaultWarehouse = toStringOrNull(item.DefaultWarehouse ?? item.DfltWH) || '01';

  // 7. Valid ('tYES' / 'tNO')
  const valid = toYesNo(item.Valid ?? item.validFor ?? item.validfor ?? item.valid ?? 'tYES', 'tYES');

  // 8. Frozen ('tNO' / 'tYES')
  const frozen = toYesNo(item.Frozen ?? item.frozenFor ?? item.frozenfor ?? item.frozen ?? 'tNO', 'tYES');

  // 9. U_ItemQty (ej: '12.000000', string numérico con 6 decimales)
  const rawQty = item.U_ItemQty !== undefined && item.U_ItemQty !== null ? item.U_ItemQty : 1;
  const numQty = Number(rawQty);
  const uItemQty = !isNaN(numQty) ? numQty.toFixed(6) : '1.000000';

  // 10. U_beas_vg (ej: '2' o '1')
  const uBeasVg = item.U_beas_vg !== undefined && item.U_beas_vg !== null && String(item.U_beas_vg).trim() !== ''
    ? String(item.U_beas_vg).trim()
    : '1';

  return {
    ItemCode: itemCode,
    ItemName: itemName,
    ArTaxCode: arTaxCode,
    ItemsGroupCode: itemsGroupCode,
    Properties3: properties3,
    SalesUnitWeight: salesUnitWeight,
    DefaultWarehouse: defaultWarehouse,
    Valid: valid,
    Frozen: frozen,
    U_ItemQty: uItemQty,
    U_beas_vg: uBeasVg
  };
}

/**
 * Transforms JCANAL (Canales de Venta / JCALES) Service Layer object into Ingestion tbl_jcanales payload
 * Validates and converts Code to numeric integer as required by Ingestion API.
 * @param {Object} data - SAP B1 JCANAL Service Layer JSON object
 * @returns {Object} Target ingestion payload with numeric Code and trimmed string Name
 */
function transformJCanal(data) {
  if (!data) {
    throw new Error('JCANAL data is null or empty');
  }

  // Service Layer returns Code as string (e.g. "4"), Ingestion API requires integer number (e.g. 4)
  let code = data.Code ?? data.EntryKey ?? data.DocEntry;
  if (code !== undefined && code !== null) {
    const parsed = parseInt(String(code).trim(), 10);
    if (!isNaN(parsed)) {
      code = parsed;
    }
  }

  return {
    Code: code,
    Name: toStringOrNull(data.Name) || ''
  };
}

/**
 * Transforms PriceLists (OPLN / ObjectType 6) Service Layer object into Ingestion tbl_opln payload
 * @param {Object} data - SAP B1 PriceLists Service Layer JSON object
 * @returns {Object} Target ingestion payload { ListNum, ListName }
 */
function transformPriceList(data) {
  if (!data) {
    throw new Error('PriceList data is null or empty');
  }

  const rawNum = data.PriceListNo ?? data.ListNum ?? data.EntryKey;
  const listNum = rawNum !== undefined && rawNum !== null ? parseInt(String(rawNum).trim(), 10) : null;
  const listName = toStringOrNull(data.PriceListName ?? data.ListName) || '';

  return {
    ListNum: listNum,
    ListName: listName
  };
}

/**
 * Transforms ItemGroups (OITB / ObjectType 52) Service Layer object into Ingestion tbl_oitb payload
 * @param {Object} data - SAP B1 ItemGroups Service Layer JSON object
 * @returns {Object} Target ingestion payload { Number, GroupName }
 */
function transformItemGroup(data) {
  if (!data) {
    throw new Error('ItemGroup data is null or empty');
  }

  const rawNum = data.Number ?? data.ItmsGrpCod ?? data.GroupCode ?? data.EntryKey;
  const num = rawNum !== undefined && rawNum !== null ? parseInt(String(rawNum).trim(), 10) : null;
  const groupName = toStringOrNull(data.GroupName ?? data.ItmsGrpNam ?? data.Name) || '';

  return {
    Number: num,
    GroupName: groupName
  };
}

/**
/**
 * Normalizes SAP date formats (YYYYMMDD, ISO datetime, YYYY-MM-DD) to YYYY-MM-DD
 */
function formatDateISO(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  if (!str) return null;
  if (/^\d{8}$/.test(str)) {
    return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`;
  }
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }
  return str;
}

/**
 * Coerces a raw value from SAP to match the target type of a template sample value.
 * Preserves null when SAP returns null/undefined/empty string (never injects dummy placeholder text).
 */
function coerceDocumentValue(val, sampleVal) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string' && val.trim() === '') return null;

  if (sampleVal === null || sampleVal === undefined) {
    return typeof val === 'string' ? val.trim() : val;
  }

  if (typeof sampleVal === 'number') {
    const num = Number(val);
    if (isNaN(num)) return null;
    return Number.isInteger(sampleVal) ? Math.round(num) : num;
  }

  if (typeof sampleVal === 'boolean') {
    return toYesNo(val) === 'Y';
  }

  if (typeof sampleVal === 'string') {
    const sampleTrim = sampleVal.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(sampleTrim)) {
      return formatDateISO(val);
    }
    return String(val).trim();
  }

  return val;
}

/**
 * Transforms flat joined SQLQueryResult rows (header + Linea* detail columns)
 * into a nested document payload matching BodyTemplate shapes like:
 * { documentos: [ { ...headerFields, lineas: [ { ...lineFields } ] } ] }
 * Supports both 'Linea*' and 'Liena*' (typo-tolerant) column prefixes from SAP SQLQueries.
 */
function transformNestedDocumentTemplate(rawData, bodyTemplate) {
  const rows = (rawData && Array.isArray(rawData.value))
    ? rawData.value
    : (Array.isArray(rawData) ? rawData : (rawData ? [rawData] : []));

  const rootEntries = Object.entries(bodyTemplate);
  const arrayEntry = rootEntries.find(([, v]) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null);
  if (!arrayEntry) return null;

  const [rootArrayKey, rootArrayVal] = arrayEntry;
  const docTemplate = rootArrayVal[0];

  if (rows.length === 0) {
    return { [rootArrayKey]: [] };
  }

  // Detect nested line array key inside docTemplate (e.g. "lineas")
  const nestedArrayEntry = Object.entries(docTemplate).find(([, v]) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null);
  const lineArrayKey = nestedArrayEntry ? nestedArrayEntry[0] : null;
  const lineTemplate = nestedArrayEntry ? nestedArrayEntry[1][0] : null;

  // Group flat rows by document identity (obj_type + doc_entry)
  const grouped = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const keys = Object.keys(row);
    const docEntryKey = keys.find(k => k.toLowerCase() === 'doc_entry' || k.toLowerCase() === 'docentry');
    const objTypeKey = keys.find(k => k.toLowerCase() === 'obj_type' || k.toLowerCase() === 'objtype');
    const groupKey = docEntryKey !== undefined
      ? `${objTypeKey ? row[objTypeKey] : ''}|${row[docEntryKey]}`
      : 'single';
    if (!grouped.has(groupKey)) {
      grouped.set(groupKey, []);
    }
    grouped.get(groupKey).push(row);
  }

  const normalizeKey = (k) => String(k || '').toLowerCase().replace(/_/g, '');

  const findRowValue = (row, fieldKey, isLine = false) => {
    const lower = fieldKey.toLowerCase();
    const norm = normalizeKey(fieldKey);
    const rowKeys = Object.keys(row);
    if (isLine) {
      const exactCandidates = [
        `linea${lower}`,
        `liena${lower}`,
        `linea_${lower}`,
        `liena_${lower}`,
        lower
      ];
      for (const cand of exactCandidates) {
        const match = rowKeys.find(k => k.toLowerCase() === cand);
        if (match !== undefined) return { found: true, value: row[match], prefixed: cand !== lower };
      }
      // Underscore-insensitive fallback (e.g., Linealinenum -> line_num, Lineaitemcode -> item_code)
      const normCandidates = [`linea${norm}`, `liena${norm}`, norm];
      for (const cand of normCandidates) {
        const match = rowKeys.find(k => normalizeKey(k) === cand);
        if (match !== undefined) return { found: true, value: row[match], prefixed: cand !== norm };
      }
      return { found: false, value: undefined, prefixed: false };
    } else {
      const exactMatch = rowKeys.find(k => k.toLowerCase() === lower);
      if (exactMatch !== undefined) return { found: true, value: row[exactMatch] };
      // Underscore-insensitive fallback (e.g., docentry -> doc_entry, doctype -> doc_type, objtype -> obj_type)
      const normMatch = rowKeys.find(k => normalizeKey(k) === norm);
      if (normMatch !== undefined) return { found: true, value: row[normMatch] };
      return { found: false, value: undefined };
    }
  };

  const documentos = [];
  for (const docRows of grouped.values()) {
    const firstRow = docRows[0];
    const docObj = {};

    for (const [docKey, sampleVal] of Object.entries(docTemplate)) {
      if (docKey === lineArrayKey) {
        continue;
      }
      const { found, value } = findRowValue(firstRow, docKey, false);
      docObj[docKey] = found ? coerceDocumentValue(value, sampleVal) : null;
    }

    if (lineArrayKey && lineTemplate) {
      const lineas = [];
      for (const row of docRows) {
        const lineObj = {};
        let hasAnyLineValue = false;

        for (const [lineKey, lineSampleVal] of Object.entries(lineTemplate)) {
          const { found, value } = findRowValue(row, lineKey, true);
          const coerced = found ? coerceDocumentValue(value, lineSampleVal) : null;
          lineObj[lineKey] = coerced;
          if (coerced !== null && coerced !== undefined) {
            hasAnyLineValue = true;
          }
        }

        // Avoid emitting a ghost line from LEFT OUTER JOIN when key line identifiers are all null
        const hasLineIdentityKeys = ('line_num' in lineObj) || ('item_code' in lineObj) || ('cuenta' in lineObj) || ('descripcion' in lineObj);
        const isRealLine = hasLineIdentityKeys
          ? (lineObj.line_num !== null || lineObj.item_code !== null || lineObj.cuenta !== null || lineObj.descripcion !== null)
          : hasAnyLineValue;

        if (isRealLine) {
          lineas.push(lineObj);
        }
      }
      docObj[lineArrayKey] = lineas;
    }

    documentos.push(docObj);
  }

  return { [rootArrayKey]: documentos };
}

/**
 * Intelligent transformer using BodyTemplate from PostgreSQL configuration
 * Ensures data types match the template (e.g., numeric Code, boolean, string)
 * Also supports nested document + lines structures (e.g., { documentos: [ { ..., lineas: [...] } ] })
 */
function transformByTemplate(rawData, bodyTemplate) {
  if (!rawData || !bodyTemplate || typeof bodyTemplate !== 'object') {
    return rawData;
  }

  // 0. Detect nested array-of-documents template (e.g., Tressia { documentos: [ { ..., lineas: [...] } ] })
  const hasNestedDocArray = Object.values(bodyTemplate).some(
    v => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null
  );
  if (hasNestedDocArray) {
    const nestedResult = transformNestedDocumentTemplate(rawData, bodyTemplate);
    if (nestedResult) {
      return nestedResult;
    }
  }

  // 1. Unwrap OData collection or SQLQueryResult { value: [ ... ] } or array [ ... ]
  let source = rawData;
  if (rawData && rawData.value && Array.isArray(rawData.value)) {
    source = rawData.value[0] || {};
  } else if (Array.isArray(rawData)) {
    source = rawData[0] || {};
  }

  const ALIASES = {
    listnum: ['pricelistno', 'pricelistnum', 'listnum'],
    listname: ['pricelistname', 'listname'],
    number: ['number', 'itmsgrpcod', 'groupcode', 'code'],
    groupname: ['groupname', 'itmsgrpnam', 'name', 'descr', 'description'],
    code: ['code', 'docentry', 'number', 'agentcode', 'groupnumber'],
    name: ['name', 'descr', 'description', 'groupname', 'agentname', 'paymenttermsgroupname'],
    agentcode: ['agentcode', 'code', 'number', 'id', 'entrykey'],
    agentname: ['agentname', 'name', 'descr', 'description'],
    memo: ['memo', 'description', 'comments'],
    qryinventario: ['properties3', 'properties_3', 'qrygroup3', 'qryinventario', 'inventoryitem'],
    validfor: ['valid', 'validfor'],
    frozenfor: ['frozen', 'frozenfor']
  };

  const result = {};

  for (const [key, sampleVal] of Object.entries(bodyTemplate)) {
    const keyLower = key.toLowerCase();
    const candidateKeys = ALIASES[keyLower] || [keyLower];

    // Find matching key in source (case-insensitive and alias-aware)
    const rawKey = Object.keys(source).find(k => candidateKeys.includes(k.toLowerCase()));
    const val = rawKey ? source[rawKey] : undefined;

    if (val === undefined || val === null) {
      // Avoid injecting dummy template placeholder text into real payloads
      if (typeof sampleVal === 'string' && /ejemplo|zona centro|sup01|test/i.test(sampleVal)) {
        result[key] = '';
      } else {
        result[key] = sampleVal;
      }
      continue;
    }

    // Type coercion matching sampleVal in bodyTemplate
    if (typeof sampleVal === 'number') {
      const num = Number(val);
      result[key] = isNaN(num) ? 0 : (Number.isInteger(sampleVal) ? Math.round(num) : num);
    } else if (typeof sampleVal === 'boolean') {
      result[key] = toYesNo(val) === 'Y';
    } else if (typeof sampleVal === 'string') {
      const sampleTrim = sampleVal.trim();
      if (/^t(yes|no)$/i.test(sampleTrim)) {
        result[key] = toYesNo(val, 'tYES');
      } else if (/^[yn]$/i.test(sampleTrim) && /^(validfor|frozenfor|qryinventario|qrylunes|qrymartes|qrymiercoles|qryjueves|qryviernes)$/i.test(keyLower)) {
        result[key] = toYesNo(val, 'Y_N');
      } else {
        result[key] = String(val).trim();
      }
    } else {
      result[key] = val;
    }
  }

  // Safety: If 'Code' in result is numeric string, cast to integer
  if (result.Code !== undefined && typeof result.Code === 'string' && /^\d+$/.test(result.Code.trim())) {
    result.Code = parseInt(result.Code.trim(), 10);
  }

  // Safety: If 'ListNum' in result is numeric string, cast to integer
  if (result.ListNum !== undefined && typeof result.ListNum === 'string' && /^\d+$/.test(result.ListNum.trim())) {
    result.ListNum = parseInt(result.ListNum.trim(), 10);
  }

  // Safety: If 'Number' in result is numeric string, cast to integer
  if (result.Number !== undefined && typeof result.Number === 'string' && /^\d+$/.test(result.Number.trim())) {
    result.Number = parseInt(result.Number.trim(), 10);
  }

  return result;
}

/**
 * Transforms Agent (OAGP - ObjectType 177) data from Service Layer
 * @param {Object} data - Service Layer SQLQueryResult or entity object
 * @returns {Object} Target payload { AgentCode, AgentName, Memo }
 */
function transformAgent(data) {
  let source = data;
  if (data && data.value && Array.isArray(data.value)) {
    source = data.value[0] || {};
  } else if (Array.isArray(data)) {
    source = data[0] || {};
  }

  return {
    AgentCode: String(source.AgentCode ?? source.Code ?? source.EntryKey ?? '').trim(),
    AgentName: String(source.AgentName ?? source.Name ?? source.AgentCode ?? '').trim(),
    Memo: toStringOrNull(source.Memo ?? source.Description ?? '') || ''
  };
}

/**
 * Extensible dispatcher for different SAP ObjectTypes
 * '2' = OCRD (Socios de Negocios)
 * '4' = OITM (Artículos)
 * '6' = OPLN (Listas de Precios)
 * '52' = OITB (Grupos de Artículos)
 * '177' = OAGP (Agentes de Venta / Routing Agents)
 * 'JCANAL' / 'JCALES' = Canales de Venta
 */
function transformByObjectType(objectType, rawData, bodyTemplate = null) {
  const typeStr = String(objectType || '').trim().toUpperCase();
  switch (typeStr) {
    case '2':
    case 'OCRD':
    case 'BUSINESSPARTNERS':
      return transformBusinessPartner(rawData);
    case '4':
    case 'OITM':
    case 'ITEMS':
      return transformItem(rawData, bodyTemplate);
    case '6':
    case 'OPLN':
    case 'PRICELISTS':
    case 'PRICELIST':
      return transformPriceList(rawData);
    case '52':
    case 'OITB':
    case 'ITEMGROUPS':
    case 'ITEMGROUP':
      return transformItemGroup(rawData);
    case '177':
    case 'OAGP':
    case 'AGENTS':
    case 'AGENT':
      return transformAgent(rawData);
    case 'JCANAL':
    case 'JCALES':
    case 'TBL_JCANALES':
    case 'CANALES':
      return transformJCanal(rawData);
    case '13':
    case 'OINV':
    case 'INVOICE':
    case 'INVOICES':
      if (bodyTemplate && typeof bodyTemplate === 'object') {
        return transformByTemplate(rawData, bodyTemplate);
      }
      return { facturaSap: true };
    default:
      if (bodyTemplate && typeof bodyTemplate === 'object') {
        return transformByTemplate(rawData, bodyTemplate);
      }
      return rawData;
  }
}

module.exports = {
  transformBusinessPartner,
  transformAddress,
  mapAdresType,
  transformItem,
  transformPriceList,
  transformItemGroup,
  transformAgent,
  transformJCanal,
  transformByTemplate,
  transformByObjectType,
  toYesNo,
  toTYesNo,
  mapCardType
};
