function searchField(id, label, listId) {
  return `<div class="field">
    <div class="control">
      ${id==='settlement'?'<svg class="icon" aria-hidden="true"><use href="#search"/></svg>':''}
      <input id="${id}-search" type="search" role="combobox" autocomplete="off" spellcheck="false"
        aria-label="${label}" aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}"
        aria-describedby="${id}-hint" placeholder="${label}">
      <button id="${id}-clear" class="clear" type="button" aria-label="Очистити поле «${label}»" hidden>
        <svg class="icon" aria-hidden="true"><use href="#close"/></svg>
      </button>
      <ul id="${listId}" class="options" role="listbox" aria-label="${label}" hidden></ul>
    </div>
    <p id="${id}-hint" class="message" role="status" hidden></p>
  </div>`;
}

// Echo the hour marks of the LightFlow dial without showing a sample schedule.
const ticks = Array.from({length:60},(_,i)=>{
  const major = i%5===0;
  return `<path d="M60 5v${major?10:5}" transform="rotate(${i*6} 60 60)" stroke="${major?'#86868b':'#454548'}"/>`;
}).join('');

export const locationMarkup = `
  <div class="location-content">
    <svg class="locator" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <g stroke-width="1.6" stroke-linecap="round">${ticks}</g>
      <path d="M60 5v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path fill="currentColor" fill-rule="evenodd" d="M60 31a24 24 0 0 0-24 24c0 16.8 18.7 33.4 22.5 36.4a2.4 2.4 0 0 0 3 0C65.3 88.4 84 71.8 84 55a24 24 0 0 0-24-24Zm0 9h11L61 52h11L53 69l6-13H49Z"/>
    </svg>
    <h1 id="location-title">Де ви живете?</h1>
    <p id="region">Черкаська область</p>
    ${searchField('settlement','Місто, селище чи село','settlement-select')}
  </div>`;

export const pickerMarkup = `
  <div class="pick-row">
    <button id="change-place" type="button" aria-controls="location-screen">
      <svg class="icon" aria-hidden="true"><use href="#pin"/></svg>
      <span id="place-name"></span>
      <span id="edit-place">Змінити</span>
    </button>
    <div class="queue-field">
      <label for="queue-select">Підчерга</label>
      <span id="queue-value" aria-hidden="true"></span>
      <svg class="icon" aria-hidden="true"><use href="#chevron"/></svg>
      <select id="queue-select"></select>
    </div>
  </div>
  <button id="address-toggle" type="button" aria-expanded="false" aria-controls="address-fields">
    <svg class="icon" aria-hidden="true"><use href="#search"/></svg>Знайти підчергу
  </button>
  <div class="wide">
    <div class="place-meta">
      <p id="place-info" role="status" hidden></p>
      <button id="compare-again" type="button" hidden>Порівняти</button>
      <button id="all-queues" type="button" hidden>Інша підчерга</button>
    </div>
    <div id="address-fields" hidden>
      <div class="address-fields">
        ${searchField('street','Вулиця','street-list')}
        <div class="field house-field">
          <input id="house" type="text" aria-label="Будинок" autocomplete="off" autocapitalize="characters"
            placeholder="Будинок" maxlength="16" list="house-options" disabled>
          <datalist id="house-options"></datalist>
        </div>
      </div>
      <div class="address-actions">
        <p id="address-result" role="status"></p>
        <button type="button" id="use-address" hidden>Графік <svg class="icon" aria-hidden="true"><use href="#arrow"/></svg></button>
      </div>
    </div>
  </div>`;

export const houseLookupScript = String.raw`
  function normalizeHouse(text) {
    const letters = {A:'А',B:'В',C:'С',E:'Е',H:'Н',I:'І',K:'К',M:'М',O:'О',P:'Р',T:'Т',X:'Х'};
    return text.toLocaleUpperCase('uk').replace(/^\s*№/,'').replace(/\s+/g,'')
      .replace(/[ABCEHIKMOPTX]/g,letter=>letters[letter])
      .replace(/(\d)-([А-ЯІЇЄҐ])$/u,'$1$2');
  }

  function matchesHouse(entry, number) {
    if (!entry.includes('-')) return entry===number;
    const [first,last] = entry.split('-').map(Number);
    return /^[1-9]\d*$/.test(number) && Number(number)>=first && Number(number)<=last;
  }

  function houseQueues(entries, number) {
    return Object.keys(entries).filter(queue=>
      entries[queue].split(',').some(entry=>matchesHouse(entry,number))
    );
  }
`;

// The picker runs locally so street names and house numbers stay in the browser.
export const pickerScript = String.raw`
  ${houseLookupScript}
  const searchKey = value => value.toLocaleLowerCase('uk')
    .replace(/['’ʼ\x60]/g, '').replace(/[.\s-]+/g, ' ').trim();

  function streetKey(text) {
    return searchKey(text)
      .replace(/^вулиця /,'вул ').replace(/^провулок /,'пров ')
      .replace(/^проспект /,'просп ').replace(/^(бульвар|б р) /,'бул ')
      .replace(/^(бул )?(тараса|т) шевченка$/,'$1шевченка');
  }

  function message(node, text) {
    node.textContent = text;
    node.hidden = !text;
  }

  function combobox(id, listId, minimum, getItems, onChoose) {
    const input = el(id+'-search');
    const clear = el(id+'-clear');
    const hint = el(id+'-hint');
    const list = el(listId);
    let items = [];
    let active = -1;
    let committed = '';

    function close() {
      active = -1;
      input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-expanded','false');
      list.hidden = true;
    }
    function setValue(value) {
      committed = input.value = value;
      clear.hidden = !value;
      message(hint,'');
      close();
    }
    function pick(item) {
      setValue(item.name);
      onChoose(item);
    }
    function suggest() {
      close();
      const query = id==='street' ? streetKey(input.value) : searchKey(input.value);
      clear.hidden = !input.value;
      message(hint,'');
      if (minimum && (query.match(/\p{L}/gu)||[]).length < minimum) {
        return;
      }
      items = getItems().filter(item=>searchKey(item.name).includes(query));
      if (!items.length) {
        message(hint, 'Збігів немає');
        return;
      }
      const rank = item => {
        const key = searchKey(item.name);
        if (key===query) return 0;
        if (key.startsWith(query)) return item.city ? 1 : 2;
        return 3;
      };
      items.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'uk'));
      const fragment = document.createDocumentFragment();
      items.forEach((item,index)=>{
        const option = document.createElement('li');
        option.id = id+'-choice-'+index;
        option.setAttribute('role','option');
        option.setAttribute('aria-selected','false');
        const start = item.name.toLocaleLowerCase('uk').indexOf(query);
        if (query && start>=0) {
          option.append(item.name.slice(0,start),makeNode('mark','',item.name.slice(start,start+query.length)),
            item.name.slice(start+query.length));
        } else option.textContent = item.name;
        if (item.caption) option.append(makeNode('small','',item.caption));
        option.addEventListener('click',()=>pick(item));
        fragment.append(option);
      });
      list.replaceChildren(fragment);
      list.hidden = false;
      list.scrollTop = 0;
      input.setAttribute('aria-expanded','true');
    }
    input.addEventListener('input',()=>{
      if (committed) {
        committed = '';
        onChoose(null);
      }
      suggest();
    });
    input.addEventListener('focus',()=>{
      if (committed) input.select();
      else suggest();
    });
    input.addEventListener('keydown',event=>{
      if (event.key==='Escape' && !list.hidden) {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key==='Enter' && !list.hidden) {
        event.preventDefault();
        if (active<0 && id==='settlement' && items.length>1) {
          const exact = items.filter(item=>searchKey(item.name)===searchKey(input.value));
          if (exact.length!==1) return;
          pick(exact[0]);
        } else pick(items[Math.max(0,active)]);
        return;
      }
      if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (list.hidden) suggest();
      if (list.hidden) return;
      if (active>=0) list.children[active].setAttribute('aria-selected','false');
      active = event.key==='ArrowDown' ? (active+1)%items.length : (active<=0 ? items.length-1 : active-1);
      const option = list.children[active];
      option.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',option.id);
      option.scrollIntoView({block:'nearest'});
    });
    list.addEventListener('mousedown',event=>event.preventDefault());
    input.addEventListener('blur',()=>{
      close();
      message(hint,'');
    });
    clear.addEventListener('click',()=>{
      setValue('');
      onChoose(null);
      input.focus();
    });
    return {setValue};
  }

  const home = el('home');
  const locationScreen = el('location-screen');
  const cancelLocation = el('cancel-location');
  const queueSelect = el('queue-select');
  const house = el('house');
  const addressToggle = el('address-toggle');
  const validQueues = Array.from({length:12},(_,i)=>String(Math.floor(i/2)+1)+'.'+String(i%2+1));
  const places = settlements.map(s=>({
    id:s.id, name:s.name, city:s.type==='місто',
    caption:s.type+' · '+s.community+' громада · '+s.district+' район'
  }));
  const calendar = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kyiv'});
  const kyivDate = () => calendar.format(new Date());
  const currentDate = kyivDate();
  const inSeason = currentDate>=directory.start && currentDate<directory.end;
  const placeData = place => inSeason && place ? directory.places[place.id] : null;
  let manual = false;
  const queuesFor = place => manual ? validQueues : placeData(place)?.queues || validQueues;
  const suggestionsFor = place => (inSeason && place && directory.suggestions[place.id]) || [];
  let place = null;
  let selectedQueue = '';
  let street = null;
  let addressQueue = '';
  let addressRequested = location.hash==='#settlement-search';
  const streetBox = combobox('street','street-list',0,()=>{
    const streets = placeData(place)?.streets || {};
    return Object.keys(streets).map(name=>({name,entries:streets[name]}));
  },selectStreet);
  const placeBox = combobox('settlement','settlement-select',3,()=>places,item=>{
    if (item) leavePicker(item);
  });

  function setExpanded(open) {
    el('address-fields').hidden = !open;
    addressToggle.setAttribute('aria-expanded',String(open));
  }

  function selectStreet(item) {
    street = item;
    house.value = '';
    const houses = new Set();
    for (const numbers of Object.values(item?.entries || {})) {
      for (const n of numbers.split(',')) if (n && !n.includes('-')) houses.add(n);
    }
    const sorted = [...houses].sort((a,b)=>a.localeCompare(b,'uk',{numeric:true}));
    el('house-options').replaceChildren(...sorted.map(n=>new Option(n,n)));
    house.disabled = !item || !Object.values(item.entries).some(Boolean);
    displayAddress();
  }

  function displayAddress() {
    const result = el('address-result');
    const apply = el('use-address');
    apply.hidden = true;
    addressQueue = '';
    result.replaceChildren();
    if (!street) return;
    const keys = Object.keys(street.entries);
    const number = normalizeHouse(house.value);
    const candidates = number ? houseQueues(street.entries, number) : keys;
    if (!candidates.length) {
      result.textContent = 'Будинку немає в переліку. Вулиця — '+keys.join(', ');
      return;
    }
    if (!number && !house.disabled) {
      result.textContent = 'Вулиця — '+keys.join(', ');
      return;
    }
    if (candidates.length>1) {
      result.textContent = 'Можливі підчерги — '+candidates.join(', ');
      return;
    }
    addressQueue = candidates[0];
    const label = number ? 'Підчерга ' : 'За вулицею — ';
    result.append(makeNode('strong','',label+addressQueue));
    if (!number) result.append(' · без номерів будинків');
    else if (keys.some(q=>!street.entries[q])) result.append(' · неповний перелік будинків');
    apply.hidden = selectedQueue===addressQueue;
  }

  house.addEventListener('input',displayAddress);
  house.addEventListener('keydown',event=>{
    if (event.key==='Enter' && addressQueue) el('use-address').click();
  });
  el('use-address').addEventListener('click',()=>{
    if (!addressQueue)return;
    changeQueue(addressQueue);
    setExpanded(false);
    addressToggle.focus({preventScroll:true});
    el('schedule').scrollIntoView({block:'nearest'});
  });
  addressToggle.addEventListener('click',()=>{
    if (!place) {
      startChange(true);
      return;
    }
    setExpanded(el('address-fields').hidden);
    if (!el('address-fields').hidden) el('street-search').focus();
  });

  function renderPlace() {
    el('place-name').textContent = place?.name || 'Обрати місце';
    el('edit-place').hidden = !place;
    const queues = queuesFor(place);
    const data = placeData(place);
    const hasStreets = data && Object.keys(data.streets).length>0;
    const options = queues.map(q=>new Option(q,q));
    if (place && (queues.length>1 || data?.note)) {
      const prompt = new Option('Підчерга','');
      prompt.disabled = true;
      options.unshift(prompt);
    }
    queueSelect.replaceChildren(...options);
    el('all-queues').hidden = !data;
    el('all-queues').textContent = manual ? 'Місцеві підчерги' : 'Інша підчерга';
    addressToggle.hidden = !!place && !hasStreets;
    streetBox.setValue('');
    selectStreet(null);
    setExpanded(hasStreets && addressRequested);
    if (place) addressRequested = false;
    let info = '';
    if (place) {
      const suggestions = suggestionsFor(place);
      if (!inSeason) info = 'Термін дії переліку минув';
      else if (manual) info = 'Ручний вибір';
      else if (data?.note) info = data.note;
      else if (suggestions.length) info = 'За попередніми графіками — '+suggestions.join(', ')+'. Лише підказка.';
      else if (!data) info = 'Підчергу не визначено';
      else if (places.some(p=>p.id!==place.id && p.name===place.name)) info = place.caption;
    }
    message(el('place-info'),info);
  }

  function showOverview(data) {
    const rows = el('queue-rows');
    rows.replaceChildren();
    const date = scheduleDate();
    if (data?.date!==date || !data.queues) {
      message(el('overview-info'),'Графіки поки недоступні');
      return;
    }
    message(el('overview-info'),'');
    const suggested = suggestionsFor(place);
    const queues = queuesFor(place);
    for (const q of [...suggested,...queues.filter(x=>!suggested.includes(x))]) {
      const row = makeNode('button','queue-row'+(suggested.includes(q)?' suggested':''));
      row.type = 'button';
      const times = makeNode('span','');
      const outages = data.queues[q];
      if (!Array.isArray(outages)) times.textContent = 'Графік не підтверджено';
      else if (!outages.length) times.textContent = 'Без відключень';
      else for (const span of outages) times.append(makeNode('span','',span.start+'–'+span.end));
      row.append(makeNode('strong','',q),times);
      row.addEventListener('click',()=>{
        queueSelect.value = q;
        queueSelect.dispatchEvent(new Event('change'));
        queueSelect.focus({preventScroll:true});
        el('schedule').scrollIntoView({block:'nearest'});
      });
      rows.append(row);
    }
  }
  el('compare-again').addEventListener('click',()=>changeQueue(''));
  el('all-queues').addEventListener('click',()=>choosePlace(place,!manual));

  function autoQueue(item) {
    const data = placeData(item);
    return data?.queues.length===1 && !data.note ? data.queues[0] : '';
  }

  function choosePlace(item, useManual=false) {
    place = item;
    manual = useManual;
    renderPlace();
    changeQueue(manual ? '' : autoQueue(place));
  }

  function updateQueueLabel() {
    queueSelect.value = selectedQueue;
    el('queue-value').textContent = selectedQueue || '—';
    el('compare-again').hidden = !place || !selectedQueue || queuesFor(place).length===1;
    el('queue-overview').hidden = !!selectedQueue;
    el('queue-rows').replaceChildren();
    el('overview-title').textContent = placeData(place) && !manual ? 'Відключення' : 'Підчерги області';
    message(el('overview-info'),'Оновлюємо…');
    el('dial-queue').textContent = selectedQueue;
  }

  function changeQueue(queue) {
    if (queue && !queuesFor(place).includes(queue)) return;
    selectedQueue = queue;
    if (place) {
      try {
        localStorage.setItem('lightflow.settlement',place.id);
        localStorage.setItem('lightflow.queue',selectedQueue);
      } catch {}
    }
    const url = new URL(location.href);
    if (url.hash==='#settlement-search') url.hash='';
    if (selectedQueue) url.searchParams.set('queue',selectedQueue);
    else url.searchParams.delete('queue');
    try { history.replaceState(null,'',url); } catch {}
    updateQueueLabel();
    displayAddress();
    resetDisplay();
    load();
  }
  queueSelect.addEventListener('change',()=>{
    if (street && addressQueue!==queueSelect.value) {
      streetBox.setValue('');
      selectStreet(null);
    }
    changeQueue(queueSelect.value);
  });

  function showPicker(changing) {
    pending?.abort();
    pending = null;
    home.hidden = true;
    locationScreen.hidden = false;
    cancelLocation.hidden = !changing;
    placeBox.setValue('');
  }

  function startChange(findAddress=false) {
    addressRequested = findAddress;
    // One temporary history entry lets the phone's Back gesture cancel the search.
    try { history.pushState({lightflowPicker:true},''); } catch {}
    showPicker(true);
    window.scrollTo(0,0);
    el('settlement-search').focus();
  }

  function finishPicker(item) {
    locationScreen.hidden = true;
    home.hidden = false;
    window.scrollTo(0,0);
    if (item && item.id!==place?.id) {
      tomorrow = false;
      choosePlace(item);
    } else {
      addressRequested = false;
      load();
    }
    if (!item) el('change-place').focus({preventScroll:true});
    else if (!el('address-fields').hidden) el('street-search').focus();
    else home.focus({preventScroll:true});
  }

  let chosenPlace = null;
  function leavePicker(item) {
    if (!cancelLocation.hidden && history.state?.lightflowPicker) {
      chosenPlace = item;
      history.back();
    } else finishPicker(item);
  }
  el('change-place').addEventListener('click',()=>startChange());
  cancelLocation.addEventListener('click',()=>leavePicker(null));
  locationScreen.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !cancelLocation.hidden) leavePicker(null);
  });
  window.addEventListener('popstate',event=>{
    if (event.state?.lightflowPicker) {
      showPicker(true);
      el('settlement-search').focus();
    } else if (!locationScreen.hidden && !cancelLocation.hidden) {
      finishPicker(chosenPlace);
      chosenPlace = null;
    }
  });

  const requestedQueue = new URLSearchParams(location.search).get('queue');
  let savedQueue;
  try {
    const id = localStorage.getItem('lightflow.settlement');
    place = places.find(item=>item.id===id) || null;
    savedQueue = localStorage.getItem('lightflow.queue');
  } catch {}

  // A shared schedule can be viewed without a profile. A stored queue alone is not a location.
  if (validQueues.includes(requestedQueue)) {
    if (requestedQueue!==savedQueue) place = null;
    selectedQueue = requestedQueue;
  } else if (place) {
    selectedQueue = validQueues.includes(savedQueue) ? savedQueue : autoQueue(place);
  }
  if (place || selectedQueue) {
    manual = !!(placeData(place) && selectedQueue && !placeData(place).queues.includes(selectedQueue));
    renderPlace();
    updateQueueLabel();
    if (history.state?.lightflowPicker) showPicker(true);
    else home.hidden = false;
  } else showPicker(false);
`;
