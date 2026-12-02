(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const catalog = window.ATLAS_AIRPORTS;
  const seedFlights = window.ATLAS_SEED, seedGround = window.ATLAS_GROUND;
  const storageKey = 'flight-atlas.journeys.v1';
  const themeKey = 'flight-atlas.theme';
  const city = code => catalog[code]?.city || code;
  const cityPair = f => city(f.from) + ' to ' + city(f.to);
  const dayFormat = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});
  const fullFormat = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const number = new Intl.NumberFormat('en-US');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const shortDay = value => value ? new Date(value.slice(0, 10) + 'T12:00:00Z') : null;
  const dateText = (value, full = false) => value ? (full ? fullFormat : dayFormat).format(shortDay(value)) : '—';
  const timeText = value => {
    if (!value || value.length < 16) return '';
    const h = Number(value.slice(11, 13));
    return (h % 12 || 12) + ':' + value.slice(14, 16) + (h < 12 ? ' AM' : ' PM');
  };
  const stamp = value => !value ? '—' : escape(dateText(value, true)) + (timeText(value) ? '<small class="route-sub">' + timeText(value) + '</small>' : '');
  const flightKey = f => [f.from,f.to,f.departure].join('|');
  const seedReasons = new Map(seedFlights.filter(f => f.reason).map(f => [flightKey(f),f.reason]));
  const byYear = row => !$('year').value || row.departure?.slice(0,4) === $('year').value;
  const aircraftLabel = value => {
    const label = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    return /^(unknown|n\/a|[-—])$/i.test(label) ? '' : label;
  };
  const airportLabel = code => catalog[code]?.name ? code+' · '+catalog[code].name : code;
  const greatCircleMiles = f => {
    const a = catalog[f.from], b = catalog[f.to];
    if (!a || !b) return null;
    const r = Math.PI / 180, dlat = (b.lat-a.lat)*r, dlon = (b.lon-a.lon)*r;
    const h = Math.sin(dlat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;
    return 3958.7613 * 2 * Math.asin(Math.sqrt(Math.min(1,h)));
  };

  let flights = seedFlights, ground = seedGround, filtered = [], selected = 0;
  let progress = .42, playing = false, speed = 1, frame = 0, lastTick = 0, hold = 0;
  let logMode = 'flight', map, toastTimer, savedText = null, storageAvailable = true;
  let pending, reviewFile, reviewId = 0;
  function notify(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }
  function restore(raw) {
    const data = raw ? JSON.parse(raw) : {flights:seedFlights,ground:seedGround};
    const valid = rows => Array.isArray(rows) && rows.every(f => typeof f?.from === 'string' && typeof f?.to === 'string' && typeof f?.departure === 'string' && /^\d{4}-\d\d-\d\d/.test(f.departure));
    if (!valid(data.flights) || !valid(data.ground)) throw Error('Invalid saved travel log');
    // Older saved logs contain copies of the original flights without their reasons.
    flights = data.flights.map(f => {
      const reason = seedReasons.get(flightKey(f));
      return f.reason || !reason ? f : {...f,reason};
    });
    ground = data.ground; savedText = raw;
  }
  try { restore(localStorage.getItem(storageKey)); }
  catch { storageAvailable = false; notify('Your saved browser log is unavailable. Showing the original workbook.'); }

  function buildYears() {
    const prev = $('year').value;
    const years = [...new Set([...flights,...ground].map(r => r.departure.slice(0,4)))].sort().reverse();
    $('year').replaceChildren(new Option('All years',''), ...years.map(y => new Option(y,y)));
    if (years.includes(prev)) $('year').value = prev;
    buildLogFilterOptions();
  }
  function buildLogFilterOptions() {
    const airports = new Set(), aircraft = new Map();
    for (const flight of flights) {
      airports.add(flight.from);
      airports.add(flight.to);
      const label = aircraftLabel(flight.aircraftModel), key = label.toLowerCase();
      if (label && !aircraft.has(key)) aircraft.set(key,label);
    }
    $('log-airport').replaceChildren(new Option('All airports',''),
      ...[...airports].sort().map(code => new Option(airportLabel(code),code)));
    $('log-aircraft').replaceChildren(new Option('All aircraft models',''),
      ...[...aircraft].sort(([a],[b]) => a.localeCompare(b)).map(([key,label]) => new Option(label,key)));
  }
  function updateMetrics() {
    const airports = new Set(filtered.flatMap(f => [f.from,f.to]));
    const routes = new Set(filtered.map(f => [f.from,f.to].sort().join('-')));
    const mileage = filtered.reduce((sum,f) => sum + (greatCircleMiles(f) || 0),0);
    const values = [
      ['plane','Flights',number.format(filtered.length),'Flight legs in the selected period'],
      ['pin','Airports',number.format(airports.size),'Distinct departure and arrival airports'],
      ['route','Unique routes',number.format(routes.size),'Airport pairs, counting both directions together'],
      ['globe','Route distance',number.format(Math.round(mileage))+'<small>mi</small>','Estimated great-circle miles across all selected flights']
    ];
    $('metrics').innerHTML = values.map(([i,name,value,tip]) => '<div class="metric" title="'+tip+'"><div class="metric-title"><span class="metric-icon">'+icon(i)+'</span>'+name+'</div><strong class="metric-value">'+value+'</strong></div>').join('');
    const years = filtered.map(f => f.departure.slice(0,4)).sort();
    $('overview-period').textContent = $('year').value || (years.length && years[0] !== years.at(-1) ? years[0]+' – '+years.at(-1) : years[0] || 'All years');
  }
  function drawSequence() {
    $('seq-count').textContent = filtered.length + (filtered.length === 1 ? ' flight' : ' flights');
    const markup = filtered.map((f,i) => {
      const active = i === selected, pos = String(i+1).padStart(2,'0');
      const label = 'Flight '+(i+1)+', '+cityPair(f)+', '+dateText(f.departure,true)+(f.reason?', '+f.reason:'');
      const reason = f.reason?'<span class="row-reason" title="'+escape(f.reason)+'">'+escape(f.reason)+'</span>':'';
      return '<button class="seq-row'+(active?' active':'')+'" data-index="'+i+'" aria-pressed="'+active+'" aria-label="'+escape(label)+'">'+
        (active?'<span class="row-plane">'+icon('plane')+'</span>':'<span class="row-number">'+pos+'</span>')+
        '<span class="row-main"><span class="row-route">'+escape(f.from)+icon('arrow')+escape(f.to)+'</span><span class="row-city">'+escape(cityPair(f))+'</span>'+reason+'</span>'+
        '<span class="row-date">'+escape(dateText(f.departure))+'<small>'+escape(f.departure.slice(0,4))+'</small></span></button>';
    }).join('');
    $('sequence').innerHTML = markup || '<p class="empty">No flights in this year.</p>';
  }
  function focusSequence() {
    const list = $('sequence'), el = list.children[selected];
    if (!el || !filtered.length) return;
    const part = el.getBoundingClientRect(), bounds = list.getBoundingClientRect();
    if (part.top < bounds.top) list.scrollTop += part.top-bounds.top;
    else if (part.bottom > bounds.bottom) list.scrollTop += part.bottom-bounds.bottom;
  }
  function progressUI({seek = false} = {}) {
    map.setProgress(progress, {seek});
    $('scrub').value = Math.round(progress*1000);
    $('scrub').style.setProperty('--p',progress*100+'%');
  }
  function drawSelection({scroll = false, duration = 0} = {}) {
    const f = filtered[selected], hasFlights = !!f;
    $('play-count').textContent = hasFlights ? String(selected+1).padStart(2,'0')+' / '+String(filtered.length).padStart(2,'0') : '0 / 0';
    $('play').disabled = $('scrub').disabled = $('speed').disabled = !hasFlights;
    $('previous').disabled = $('next').disabled = filtered.length < 2;
    const distance = f && greatCircleMiles(f);
    const distanceText = distance != null ? number.format(Math.round(distance))+' mi direct' : '';
    $('map-distance').textContent = distanceText;
    const reason = typeof f?.reason === 'string' ? f.reason.trim() : '';
    $('map-reason-text').textContent = reason;
    $('map-reason').hidden = !reason;
    const flightDetails = [f?.flightNumber, f?.aircraftModel]
      .filter(value => typeof value === 'string' && value.trim())
      .map(value => value.trim()).join(' · ');
    $('map-flight-text').textContent = flightDetails;
    $('map-flight').hidden = !flightDetails;
    $('map-details').hidden = !flightDetails && !reason && !distanceText;
    map.setFlights(filtered,selected,{position:progress,duration}); progressUI(); drawSequence();
    if (scroll) focusSequence();
  }
  function stop() {
    cancelAnimationFrame(frame); playing = false; lastTick = hold = 0;
    $('play').innerHTML = icon('play'); $('play').setAttribute('aria-label','Play flights'); $('play').title = 'Play flights';
  }
  function choose(index, position = 0, scroll = true, duration = 0) {
    if (!filtered.length) return;
    selected = (index+filtered.length) % filtered.length;
    progress = position; hold = 0; lastTick = 0;
    drawSelection({scroll,duration});
  }
  function tick(now) {
    if (!playing) return;
    const delta = lastTick ? Math.min(now-lastTick,150) : 0;
    lastTick = now;
    if (!map.advanceTransition(delta)) {
      const lastFlight = selected === filtered.length-1;
      const holdTime = lastFlight || reduceMotion.matches ? 850 : 500;
      if (progress < 1) {
        progress = Math.min(1,progress+delta*speed/5250); progressUI();
      } else if ((hold += delta*speed) >= holdTime) {
        if (lastFlight) { stop(); return; }
        const duration = reduceMotion.matches ? 0 : 900/Math.sqrt(speed);
        choose(selected+1,0,true,duration);
      }
    }
    frame = requestAnimationFrame(tick);
  }
  function play() {
    if (playing) { stop(); return; }
    if (!filtered.length) return;
    if (selected === filtered.length-1 && progress >= 1) choose(0);
    playing = true; lastTick = hold = 0; $('play').innerHTML = icon('pause');
    $('play').setAttribute('aria-label','Pause flights'); $('play').title = 'Pause flights';
    frame = requestAnimationFrame(tick);
  }
  function updateFilter(focusFlight) {
    stop();
    filtered = flights.filter(byYear); selected = Math.max(0,filtered.findIndex(f => f === focusFlight));
    progress = filtered.length ? .42 : 0;
    drawSelection({scroll:!!focusFlight});
    updateMetrics();
    if (!$('log-view').hidden) drawLog();
    if (!$('statistics-view').hidden) drawStatistics();
  }
  function drawStatistics() {
    const airports = new Map(), aircraft = new Map();
    let recorded = 0;
    for (const flight of filtered) {
      for (const code of [flight.from, flight.to]) {
        airports.set(code, (airports.get(code) || 0) + 1);
      }
      const model = aircraftLabel(flight.aircraftModel);
      if (!model) continue;
      const key = model.toLowerCase();
      const entry = aircraft.get(key) || {label:model, count:0};
      entry.count++;
      aircraft.set(key, entry);
      recorded++;
    }
    $('stats-flight-count').textContent = number.format(filtered.length);
    $('stats-airport-count').textContent = number.format(airports.size);
    $('stats-aircraft-count').textContent = number.format(aircraft.size);
    $('stats-coverage').textContent = 'Model recorded for '+number.format(recorded)+' of '+number.format(filtered.length)+' flight legs.';
    drawRanking('stats-airports', [...airports].map(([code,count]) => ({
      code, label:catalog[code]?.name || city(code), count
    })), 'airport', 'movement', 'movements');
    drawRanking('stats-aircraft', [...aircraft.values()], 'aircraft', 'flight', 'flights');
  }
  function drawRanking(id, entries, field, singular, plural) {
    entries.sort((a,b) => b.count-a.count || a.label.localeCompare(b.label));
    const maximum = entries[0]?.count;
    $(id+'-empty').hidden = entries.length > 0;
    $(id).innerHTML = entries.map(({code,label,count}) => {
      const query = new URLSearchParams({[field]:code || label});
      return '<li class="stats-row"><a class="stats-link" href="#logbook?'+escape(query)+'"><span class="stats-item">'+
        (code ? '<span class="stats-airport-code">'+escape(code)+'</span>' : '')+
        '<span>'+escape(label)+'</span></span>'+
        '<span class="stats-count">'+number.format(count)+' <small>'+(count === 1 ? singular : plural)+'</small></span>'+
        '<span class="stats-track" aria-hidden="true"><span style="width:'+Math.round(100*count/maximum)+'%"></span></span></a></li>';
    }).join('');
  }
  function readLogFilters() {
    const [view,query] = location.hash.slice(1).split('?');
    const params = new URLSearchParams(view === 'logbook' ? query : '');
    return {airport:params.get('airport')?.trim().toUpperCase() || '', aircraft:aircraftLabel(params.get('aircraft'))};
  }
  function setLogFilters(airport, aircraft) {
    const query = new URLSearchParams();
    if (airport) query.set('airport',airport);
    if (aircraft) query.set('aircraft',aircraft);
    const suffix = query.toString();
    history.replaceState(history.state,'','#logbook'+(suffix ? '?'+suffix : ''));
    drawLog();
  }
  function syncLogFilter(id, value, label) {
    const select = $(id);
    select.value = value;
    if (select.value !== value) select.add(new Option(label,value,true,true));
  }
  function matchingLogRows(byAir, airport, modelKey) {
    const terms = $('search').value.toLocaleLowerCase().match(/\S+/g) || [];
    const matches = [];

    // Keep the source index so each filtered row can open its original flight on the map.
    (byAir ? flights : ground).forEach((row,index) => {
      if (!byYear(row)) return;
      if (byAir && airport && row.from !== airport && row.to !== airport) return;
      if (byAir && modelKey && aircraftLabel(row.aircraftModel).toLowerCase() !== modelKey) return;
      if (terms.length) {
        const fields = [
          row.from, row.to, row.reason, row.departure, row.arrival, dateText(row.departure,true)
        ];
        if (byAir) fields.push(cityPair(row), row.flightNumber, row.aircraftModel);
        const text = fields.join(' ').toLocaleLowerCase();
        if (!terms.every(term => text.includes(term))) return;
      }
      matches.push({row,index});
    });
    return matches;
  }
  function drawLog() {
    const byAir = logMode === 'flight';
    $('mode-flight').setAttribute('aria-pressed',byAir); $('mode-ground').setAttribute('aria-pressed',!byAir);
    const {airport,aircraft} = readLogFilters();
    const modelKey = aircraft.toLowerCase();
    $('log-filters').hidden = !byAir;
    $('clear-log-filters').disabled = !airport && !aircraft;
    $('log-statistics-link').hidden = !airport && !aircraft;
    syncLogFilter('log-airport',airport,airportLabel(airport));
    syncLogFilter('log-aircraft',modelKey,aircraft);
    const rows = matchingLogRows(byAir,airport,modelKey);
    $('log-head').innerHTML = byAir ? '<tr><th>#</th><th>Route</th><th>Flight number</th><th>Aircraft model</th><th>Travel reason</th><th>Departure</th><th>Arrival</th><th><span class="sr-only">Map</span></th></tr>' : '<tr><th>Trip</th><th>From</th><th>To</th><th>Travel reason</th><th>Departure</th><th>Arrival</th></tr>';
    $('log-body').innerHTML = rows.map(({row:f,index}) => {
      const route = byAir ? '<td><div class="inline-route">'+escape(f.from)+icon('arrow')+escape(f.to)+'</div><span class="route-sub">'+escape(cityPair(f))+'</span></td>' : '<td>'+escape(f.from)+'</td><td>'+escape(f.to)+'</td>';
      const reason = f.reason ? escape(f.reason) : '<span class="missing-reason" aria-label="No reason recorded">—</span>';
      const flightDetails = byAir ? '<td>'+escape(f.flightNumber || '—')+'</td><td>'+escape(f.aircraftModel || '—')+'</td>' : '';
      return '<tr><td class="seq-index">'+String(index+1).padStart(2,'0')+'</td>'+route+flightDetails+'<td class="reason-cell">'+reason+'</td><td class="date-cell">'+stamp(f.departure)+'</td><td class="date-cell">'+stamp(f.arrival)+'</td>'+
        (byAir?'<td><button class="route-jump" data-flight="'+index+'" aria-label="'+escape('Show flight '+(index+1)+' on map')+'">'+icon('map')+'Map</button></td>':'')+'</tr>';
    }).join('') || '<tr><td colspan="'+(byAir?8:6)+'" class="empty">No trips match this selection.</td></tr>';
    $('log-count').textContent = number.format(rows.length)+(byAir ? (rows.length===1?' flight':' flights') : (rows.length===1?' ground trip':' ground trips'))+' · Local departure and arrival times';
  }
  function navigate() {
    const view = location.hash.split('?')[0];
    const page = view === '#logbook' ? 'log' : view === '#statistics' ? 'statistics' : 'map';
    const titles = {map:'Flight map', log:'Logbook', statistics:'Statistics'};
    for (const name of Object.keys(titles)) {
      $(name+'-view').hidden = page !== name;
      const link = $('nav-'+name);
      if (page === name) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    $('page-title').textContent = titles[page];
    if (page === 'map') {
      requestAnimationFrame(() => { map.fit(); progressUI(); focusSequence(); });
    } else {
      stop();
      if (page === 'log') {
        const {airport,aircraft} = readLogFilters();
        if (airport || aircraft) {
          logMode = 'flight';
          $('search').value = '';
        }
        drawLog();
        if (airport || aircraft) {
          $(airport ? 'log-airport' : 'log-aircraft').focus({preventScroll:true});
          window.scrollTo(0,0);
        }
      } else drawStatistics();
    }
  }
  $('year').onchange = () => { updateFilter(); $('sequence').scrollTop = 0; };
  $('sequence').onclick = event => {
    const button = event.target.closest('button[data-index]');
    if (!button) return;
    const active = playing;
    choose(Number(button.dataset.index),active ? 0 : .42);
    $('sequence').children[selected]?.focus({preventScroll:true});
  };
  $('previous').onclick = () => choose(selected-1,playing?0:.42);
  $('next').onclick = () => choose(selected+1,playing?0:.42);
  $('play').onclick = play;
  $('scrub').oninput = () => {progress = Number($('scrub').value)/1000; hold = 0; progressUI({seek:true});};
  $('speed').onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    $('speed').textContent = speed+'×'; $('speed').setAttribute('aria-label','Playback speed '+speed+' times');
  };
  $('zoom-in').onclick = () => map.zoom(1.4);
  $('zoom-out').onclick = () => map.zoom(1/1.4);
  $('fit').onclick = () => map.fit();
  $('mode-flight').onclick = () => {logMode='flight';drawLog();};
  $('mode-ground').onclick = () => {logMode='ground';drawLog();};
  $('search').oninput = drawLog;
  $('log-airport').onchange = $('log-aircraft').onchange = () => {
    const model = $('log-aircraft');
    setLogFilters($('log-airport').value,model.value ? model.selectedOptions[0].text : '');
  };
  $('clear-log-filters').onclick = () => {
    setLogFilters('','');
    $('log-airport').focus();
  };
  $('log-body').onclick = event => {
    const target = event.target.closest('[data-flight]'); if (!target) return;
    const f = flights[Number(target.dataset.flight)];
    location.hash = 'map'; updateFilter(f);
  };
  window.addEventListener('hashchange',navigate);
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });

  const dialog = $('import-dialog');
  function resetReview() {
    reviewId++; pending = reviewFile = null; $('confirm-import').disabled = true;
    $('import-result').replaceChildren(); $('file').value = ''; $('dropzone').classList.remove('drag');
  }
  $('import-open').onclick = () => {stop(); resetReview(); dialog.showModal();};
  $('import-close').onclick = () => dialog.close();
  dialog.addEventListener('close',resetReview);
  dialog.addEventListener('click',e => { if(e.target===dialog){ const rect=dialog.getBoundingClientRect(); if(e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) dialog.close(); } });
  $('choose').onclick = () => $('file').click();
  $('file').onchange = () => {if($('file').files[0]) review($('file').files[0]);};
  for (const name of ['dragover','dragleave','drop']) $('dropzone').addEventListener(name,e => {
    e.preventDefault(); $('dropzone').classList.toggle('drag',name==='dragover');
    if (name==='drop' && e.dataTransfer.files[0]) review(e.dataTransfer.files[0]);
  });
  const noun = (n,s) => n+' '+s+(n===1?'':'s');
  async function review(file, changed = false) {
    const id = ++reviewId; pending = null; reviewFile = file; $('confirm-import').disabled = true;
    $('import-result').textContent = 'Reading '+file.name+'…';
    try {
      const base = savedText;
      const result = await window.AtlasImport.read(file,flights,ground);
      if (id !== reviewId || !dialog.open) return;
      pending = {result,base};
      const changes = result.added+result.updated+result.groundAdded+result.groundUpdated;
      const summary = [result.added && noun(result.added,'new flight'),result.groundAdded && noun(result.groundAdded,'new ground trip'),(result.updated+result.groundUpdated) && noun(result.updated+result.groundUpdated,'updated trip'),result.duplicates && result.duplicates+' already in the log',result.skipped && noun(result.skipped,'skipped row')].filter(Boolean);
      const details = [...result.issues,...result.ignoredSheets.map(s => 'Skipped sheet: '+s)];
      $('import-result').innerHTML = '<strong>'+escape(file.name)+'</strong>'+(changed?'Your log changed in another tab. Review the updated counts.<br>':'')+escape(summary.join(' · ') || 'No new trips found.')+
        (details.length?'<details><summary>Import details</summary><ul>'+details.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ul></details>':'')+
        (!storageAvailable?'<p>Enable browser storage to save an import.</p>':'');
      $('confirm-import').disabled = !changes || !storageAvailable;
    } catch(e) {
      if (id === reviewId) $('import-result').textContent = e.message || 'This file could not be read.';
    }
  }
  async function commitImport() {
    if (!pending) return;
    const latest = localStorage.getItem(storageKey);
    if (latest !== pending.base) {
      restore(latest); buildYears(); updateFilter();
      await review(reviewFile,true); return;
    }
    const r = pending.result, prevKey = filtered[selected] && flightKey(filtered[selected]);
    const raw = JSON.stringify({flights:r.flights,ground:r.ground});
    localStorage.setItem(storageKey,raw); restore(raw);
    buildYears(); updateFilter(flights.find(f => flightKey(f) === prevKey));
    dialog.close(); notify('Travel log saved · '+noun(r.added+r.groundAdded,'trip')+' added, '+(r.updated+r.groundUpdated)+' updated.');
  }
  $('confirm-import').onclick = async () => {
    $('confirm-import').disabled = true;
    try {
      if (navigator.locks) await navigator.locks.request(storageKey,commitImport);
      else await commitImport();
    } catch { $('import-result').textContent = 'This browser could not save the import. Check available browser storage and try again.'; $('confirm-import').disabled = false; }
  };
  window.addEventListener('storage', e => {
    if (e.key !== storageKey && e.key !== null) return;
    try { restore(localStorage.getItem(storageKey)); buildYears(); updateFilter(); if (dialog.open && reviewFile) review(reviewFile,true); }
    catch { notify('A saved copy could not be read. Your current view is still available.'); }
  });
  const themeButton = $('theme-toggle');
  const root = document.documentElement;
  function applyTheme(theme) {
    const dark = theme === 'dark';
    root.dataset.theme = theme;
    themeButton.setAttribute('aria-pressed',String(dark));
    themeButton.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    $('theme-icon').setAttribute('href',dark ? '#i-sun' : '#i-moon');
    $('theme-color').setAttribute('content',dark ? '#131c1a' : '#f8f9f5');
    map?.setTheme(theme);
  }
  let theme = 'light';
  try { if (localStorage.getItem(themeKey) === 'dark') theme = 'dark'; } catch {}
  applyTheme(theme);
  themeButton.onclick = () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem(themeKey,next); } catch {}
  };
  map = window.AtlasMap.create($('map-canvas'),catalog,theme);
  buildYears(); updateFilter(); navigate();
})();
