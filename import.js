/* Read journey files locally. Only the fields used by the atlas leave the parser. */
(() => {
  'use strict';

  const fold = value => String(value ?? '').trim().toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
  const clean = value => String(value ?? '').trim();
  const part = number => String(number).padStart(2, '0');
  const dayMs = 86400000;
  const clockPattern = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap]m)?$/i;

  function readClock(value) {
    const raw = clean(value);
    if (!raw) return '';
    if (/^0(?:\.\d+)?$/.test(raw)) {
      const minutes = Math.round(Number(raw) * 1440) % 1440;
      return part(Math.floor(minutes / 60)) + ':' + part(minutes % 60);
    }
    const parsed = clockPattern.exec(raw);
    if (!parsed) throw Error('Unrecognized time "' + raw + '".');
    let hour = Number(parsed[1]);
    const minute = Number(parsed[2]);
    if (minute > 59 || Number(parsed[3] || 0) > 59 || hour > 23 ||
        (parsed[4] && (hour < 1 || hour > 12))) throw Error('Invalid time "' + raw + '".');
    if (parsed[4]) hour = hour % 12 + (parsed[4].toLowerCase() === 'pm' ? 12 : 0);
    return part(hour) + ':' + part(minute);
  }

  function readDate(value, time, date1904) {
    const raw = clean(value);
    if (!raw) throw Error('Departure or arrival date is missing.');
    let date, clock = '';
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      const serial = Number(raw);
      if (serial < 1 || serial >= 2957004) throw Error('Invalid Excel date "' + raw + '".');
      const epoch = date1904 ? Date.UTC(1904, 0, 1)
        : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
      const iso = new Date(epoch + Math.round(serial * 1440) * 60000).toISOString();
      date = iso.slice(0, 10);
      // Numeric Excel cells can store exactly midnight or a date without a time.
      if (!Number.isInteger(serial)) clock = iso.slice(11, 16);
    } else {
      const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(.+))?$/i.exec(raw);
      const us = !iso && /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:\s+(.+))?$/.exec(raw);
      if (!iso && !us) throw Error('Unrecognized date "' + raw + '". Use YYYY-MM-DD or M/D/YYYY.');
      let year = Number(iso ? iso[1] : us[3]);
      if (us && us[3].length === 2) year += year < 70 ? 2000 : 1900;
      const month = Number(iso ? iso[2] : us[1]);
      const day = Number(iso ? iso[3] : us[2]);
      const verified = new Date(Date.UTC(year, month - 1, day));
      if (verified.getUTCFullYear() !== year || verified.getUTCMonth() + 1 !== month ||
          verified.getUTCDate() !== day) throw Error('Invalid calendar date "' + raw + '".');
      date = year + '-' + part(month) + '-' + part(day);
      const givenTime = (iso || us)[4];
      if (givenTime) clock = readClock(givenTime.replace(/(?:Z|[+-]\d{2}:?\d{2})$/i, '').trim());
    }
    if (clean(time)) clock = readClock(time);
    return date + (clock ? 'T' + clock : '');
  }

  const zoneNames = {
    gmt: 0, utc: 0, pst: -8, pdt: -7, mst: -7, mdt: -6, cst: -6, cdt: -5,
    est: -5, edt: -4, hst: -10, akst: -9, akdt: -8, hongkongtime: 8,
    hkt: 8, jst: 9, kst: 9, cet: 1, cest: 2
  };
  function offset(value, datetime) {
    let raw = clean(value);
    if (!raw) {
      const suffix = /\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.exec(clean(datetime));
      if (!suffix) return null;
      raw = suffix[1] === 'Z' ? 'UTC' : suffix[1];
    }
    if (Object.hasOwn(zoneNames, fold(raw))) return zoneNames[fold(raw)];
    raw = raw.replace(/^(UTC|GMT)\s*/i, '');
    const hoursMinutes = /^([+-])(\d{1,2}):?(\d{2})$/.exec(raw);
    let n = hoursMinutes ? (Number(hoursMinutes[2]) + Number(hoursMinutes[3]) / 60)
      * (hoursMinutes[1] === '-' ? -1 : 1) : Number(raw);
    return Number.isFinite(n) && Math.abs(n) <= 14 ? n : null;
  }

  function csvRows(source, delimiter) {
    const rows = [];
    let row = [], field = '', quoted = false, line = 1, startLine = 1;
    function finishRow() {
      row.push(field);
      if (row.some(value => value.trim())) rows.push({number: startLine, values: row});
      row = []; field = ''; startLine = line + 1;
    }
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === '"' && (quoted || !field)) {
        if (quoted && source[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && ch === delimiter) {
        row.push(field); field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && source[i + 1] === '\n') i++;
        if (quoted) field += '\n';
        else finishRow();
        line++;
      } else field += ch;
    }
    if (quoted) throw Error('CSV contains an unclosed quoted field near line ' + startLine + '.');
    finishRow();
    return rows;
  }

  function decodeCsv(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
    catch { return new TextDecoder('windows-1252').decode(bytes); }
  }

  function parseCsv(buffer) {
    let source = decodeCsv(buffer).replace(/^\uFEFF/, '');
    const sep = /^sep=([^\r\n])\r?\n/i.exec(source);
    if (sep) return csvRows(source.slice(sep[0].length), sep[1]);
    // Prefer the delimiter which produces a recognizable header, even after title rows.
    for (const delimiter of [',', ';', '\t']) {
      let probe;
      try { probe = csvRows(source.split(/\r?\n/).slice(0, 25).join('\n'), delimiter); }
      catch { continue; }
      if (probe.some(row => columnMap(row.values))) return csvRows(source, delimiter);
    }
    return csvRows(source, ',');
  }

  const descendants = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
  function resolvePart(base, target) {
    return new URL(target.replace(/\\/g, '/'), 'https://workbook.invalid/' + base).pathname.slice(1);
  }
  async function readWorkbook(buffer) {
    if (!window.JSZip) throw Error('Excel reader could not load. Reload the viewer and try again.');
    const zip = await window.JSZip.loadAsync(buffer);
    const xml = async path => {
      const member = zip.file(path);
      if (!member) throw Error('Workbook is missing ' + path + '.');
      const doc = new DOMParser().parseFromString(await member.async('string'), 'application/xml');
      if (descendants(doc, 'parsererror').length) throw Error('Invalid workbook XML in ' + path + '.');
      return doc;
    };
    const packageRels = descendants(await xml('_rels/.rels'), 'Relationship');
    const office = packageRels.find(rel => rel.getAttribute('Type')?.endsWith('/officeDocument'));
    if (!office) throw Error('The file does not contain an Excel workbook.');
    const bookPath = resolvePart('', office.getAttribute('Target'));
    const book = await xml(bookPath);
    const relPath = bookPath.replace(/([^/]+)$/, '_rels/$1.rels');
    const rels = descendants(await xml(relPath), 'Relationship');
    const stringsRel = rels.find(rel => rel.getAttribute('Type')?.endsWith('/sharedStrings'));
    const richText = node => descendants(node, 't')
      .filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const strings = stringsRel ? descendants(await xml(resolvePart(bookPath, stringsRel.getAttribute('Target'))), 'si').map(richText) : [];
    const use1904 = descendants(book, 'workbookPr')[0]?.getAttribute('date1904');
    const date1904 = use1904 === '1' || use1904 === 'true';
    const sheets = [];
    for (const sheet of descendants(book, 'sheet')) {
      const id = Array.from(sheet.attributes).find(attr => attr.localName === 'id')?.value;
      const link = rels.find(rel => rel.getAttribute('Id') === id);
      if (!link || !link.getAttribute('Type')?.endsWith('/worksheet')) continue;
      const doc = await xml(resolvePart(bookPath, link.getAttribute('Target')));
      const rows = descendants(doc, 'row').map((row, rowIndex) => {
        const values = [];
        for (const cell of descendants(row, 'c')) {
          const letters = cell.getAttribute('r')?.match(/^[A-Z]+/i)?.[0];
          const index = letters ? Array.from(letters.toUpperCase()).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : values.length;
          const raw = descendants(cell, 'v')[0]?.textContent ?? '';
          const type = cell.getAttribute('t');
          values[index] = type === 's' ? strings[Number(raw)] ?? '' : type === 'inlineStr' ? richText(cell) : raw;
        }
        return {number: Number(row.getAttribute('r')) || rowIndex + 1, values};
      });
      sheets.push({name: sheet.getAttribute('name'), rows, date1904});
    }
    return sheets;
  }

  function columnMap(header) {
    const names = header.map(fold);
    const index = (...aliases) => {
      for (const alias of aliases) {
        const at = names.indexOf(alias);
        if (at >= 0) return at;
      }
      return -1;
    };
    const from = index('from', 'origin', 'departurelocation', 'departureairport', 'originairport', 'fromairport', 'fromiata', 'originiata', 'departurecity', 'departingairport', 'departure', 'depart');
    const to = index('to', 'destination', 'arrivallocation', 'arrivalairport', 'destinationairport', 'toairport', 'destinationiata', 'arrivalcity', 'arrivingairport', 'arrival', 'arrive');
    if (from < 0 || to < 0) return null;
    let departure = index('departuredatetime', 'departdatetime', 'departuredate', 'departdate', 'dateofflight', 'flightdate', 'localdeparture', 'departlocal', 'departurelocal', 'departedat', 'departure', 'depart');
    let arrival = index('arrivaldatetime', 'arrivedatetime', 'arrivaldate', 'arrivedate', 'localarrival', 'arrivallocal', 'arrivedat', 'arrival', 'arrive');
    if (departure === from) departure = -1;
    if (arrival === to) arrival = -1;
    const date = index('date', 'traveldate', 'tripdate');
    if (departure < 0 && date < 0) return null;
    const tz = names.map((name, i) => name === 'timezonetogmt' || name === 'timezone' ? i : -1).filter(i => i >= 0);
    return {from, to, departure, arrival, date,
      departTime: index('departtime', 'departuretime', 'deptime', 'time'),
      arriveTime: index('arrivetime', 'arrivaltime', 'arrtime'),
      departZone: index('departoffset', 'departureoffset', 'departuretimezone', 'fromtimezone') >= 0
        ? index('departoffset', 'departureoffset', 'departuretimezone', 'fromtimezone') : tz[0] ?? -1,
      arriveZone: index('arriveoffset', 'arrivaloffset', 'arrivaltimezone', 'totimezone') >= 0
        ? index('arriveoffset', 'arrivaloffset', 'arrivaltimezone', 'totimezone') : tz[1] ?? -1,
      mode: index('mode', 'transport', 'transportmode', 'transportation', 'type'),
      flightNumber: index('flightnumber', 'flightno', 'operatingflightnumber', 'flight'),
      aircraftModel: index('aircraftmodel', 'aircrafttype', 'aircraft'),
      reason: index('reason', 'reasonfortravel', 'travelreason', 'tripreason',
        'purpose', 'travelpurpose', 'trippurpose', 'purposeoftravel', 'additionalinfo')
    };
  }

  function airportResolver() {
    const catalog = window.ATLAS_AIRPORTS;
    if (!catalog || !Object.keys(catalog).length) throw Error('Airport directory could not load. Reload the viewer and try again.');
    const names = new Map();
    for (const [code, place] of Object.entries(catalog)) {
      for (const label of [place.name, place.city]) {
        if (!label) continue;
        const key = fold(label);
        if (!names.has(key)) names.set(key, new Set());
        names.get(key).add(code);
      }
    }
    return value => {
      const raw = clean(value);
      const whole = raw.toUpperCase();
      if (Object.hasOwn(catalog, whole)) return whole;
      // A city name by itself can be ambiguous (e.g. London). Require its IATA code.
      const matchedName = names.get(fold(raw));
      if (matchedName?.size === 1) return matchedName.values().next().value;
      const trailing = /(?:^|[\s(/,–-])([a-z]{3})\)?$/i.exec(raw)?.[1].toUpperCase();
      if (trailing && Object.hasOwn(catalog, trailing)) return trailing;
      const leading = /^([A-Z]{3})\s*[-(/–]/.exec(raw)?.[1];
      if (leading && Object.hasOwn(catalog, leading)) return leading;
      if (matchedName) throw Error('Use an IATA code for "' + raw + '" (' + Array.from(matchedName).slice(0, 6).join(', ') + ').');
      throw Error('Unknown airport "' + raw + '". Use a three-letter IATA airport code.');
    };
  }

  function indexedLog(records) {
    const list = records.map(record => ({...record}));
    const exact = new Map(), byDay = new Map();
    const dayKey = item => [fold(item.from), fold(item.to), item.departure.slice(0, 10)].join('/');
    const exactKey = item => dayKey(item) + '/' + item.departure;
    function addIndex(item, index) {
      exact.set(exactKey(item), index);
      const key = dayKey(item);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(index);
    }
    list.forEach(addIndex);
    function merge(incoming) {
      let at = exact.get(exactKey(incoming));
      const onDay = byDay.get(dayKey(incoming)) || [];
      if (at === undefined && onDay.length) {
        if (incoming.departure.length === 10) {
          if (onDay.length !== 1) throw Error('Several trips match this route and date. Include a departure time.');
          at = onDay[0];
        } else if (onDay.length === 1 && list[onDay[0]].departure.length === 10) at = onDay[0];
      }
      if (at === undefined) {
        addIndex(incoming, list.length); list.push(incoming);
        return 'added';
      }
      const prior = list[at];
      const next = {...prior};
      if (incoming.departure.length > prior.departure.length) next.departure = incoming.departure;
      if (incoming.arrival && !(prior.arrival?.startsWith(incoming.arrival) && incoming.arrival.length === 10)) next.arrival = incoming.arrival;
      for (const key of ['departOffset', 'arriveOffset']) if (incoming[key] != null) next[key] = incoming[key];
      if (incoming.reason) next.reason = incoming.reason;
      if (incoming.flightNumber && prior.flightNumber && fold(incoming.flightNumber) !== fold(prior.flightNumber)) {
        delete next.aircraftModel;
      }
      for (const key of ['flightNumber', 'aircraftModel']) if (incoming[key]) next[key] = incoming[key];
      if (['departure', 'arrival', 'departOffset', 'arriveOffset', 'reason', 'flightNumber', 'aircraftModel'].every(key => (prior[key] ?? null) === (next[key] ?? null))) return 'duplicate';
      exact.delete(exactKey(prior)); exact.set(exactKey(next), at);
      list[at] = next;
      return 'updated';
    }
    return {list, merge};
  }

  async function read(file, existingFlights = [], existingGround = []) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'csv', 'tsv'].includes(ext)) throw Error('Choose a .csv or .xlsx file.');
    const buffer = await file.arrayBuffer();
    const sheets = ext === 'xlsx' ? await readWorkbook(buffer)
      : [{name: file.name, rows: parseCsv(buffer), date1904: false}];
    const flights = indexedLog(existingFlights), groundLog = indexedLog(existingGround);
    const result = {flights: flights.list, ground: groundLog.list, added: 0, updated: 0,
      groundAdded: 0, groundUpdated: 0, duplicates: 0, skipped: 0, issues: [], ignoredSheets: []};
    const resolveAirport = airportResolver();
    let found = false;
    for (const sheet of sheets) {
      let columns, start = 0;
      for (; start < sheet.rows.length; start++) {
        columns = columnMap(sheet.rows[start].values);
        if (columns) break;
      }
      if (!columns) { result.ignoredSheets.push(sheet.name); continue; }
      found = true;
      const groundSheet = /(?:peoria|charter|ground|bus(?:es)?|shuttles?|trains?)(?:\b|[ _.-])/i.test(sheet.name + ' ');
      for (const row of sheet.rows.slice(start + 1)) {
        const field = key => clean(row.values[columns[key]]);
        const from = field('from'), to = field('to');
        const depValue = field('departure') || field('date');
        if (!from && !to && !depValue && !field('arrival')) continue;
        try {
          if (!from || !to) throw Error('Both origin and destination are required.');
          const ground = field('mode') ? /^(ground|bus|coach|charter|train|rail|shuttle)$/i.test(field('mode'))
            : groundSheet || (columns.departTime >= 0 && /^(armory|o['’]hare terminal\b)/i.test(from));
          const departure = readDate(depValue, field('departTime'), sheet.date1904);
          const arrValue = field('arrival'), arrTime = field('arriveTime');
          let arrival = arrValue || arrTime ? readDate(arrValue || departure.slice(0, 10), arrTime, sheet.date1904) : null;
          if (ground && !arrValue && arrival && arrival < departure && arrTime) {
            const next = new Date(Date.parse(arrival.slice(0, 10) + 'T00:00:00Z') + dayMs);
            arrival = next.toISOString().slice(0, 10) + arrival.slice(10);
          }
          const entry = {
            from: ground ? from : resolveAirport(from),
            to: ground ? to : resolveAirport(to), departure, arrival,
            departOffset: offset(field('departZone'), depValue),
            arriveOffset: offset(field('arriveZone'), arrValue)
          };
          const reason = field('reason');
          if (reason) entry.reason = reason;
          if (!ground) for (const key of ['flightNumber', 'aircraftModel']) {
            const value = field(key);
            if (value) entry[key] = value;
          }
          const outcome = (ground ? groundLog : flights).merge(entry);
          if (outcome === 'duplicate') result.duplicates++;
          else if (outcome === 'added') result[ground ? 'groundAdded' : 'added']++;
          else result[ground ? 'groundUpdated' : 'updated']++;
        } catch (error) {
          result.skipped++;
          result.issues.push(sheet.name + ', row ' + row.number + ' — ' + error.message);
        }
      }
    }
    if (!found) throw Error('No travel table found. Include From, To and Date columns, or use the original workbook headers.');
    return result;
  }
  window.AtlasImport = Object.freeze({read});
})();
