// This markup and script are included in the Worker's standalone homepage.
export const pickerStyles = `
  .picker {
    --line:#405572;
    --hint:#afc0d7;
    --accent:#8fd2ff;
    margin:0 0 20px;
    display:grid;
    grid-template-columns:minmax(0,1fr) 130px;
    gap:12px 16px;
  }
  .picker label { display:block; margin:0 0 7px; font-size:14px; font-weight:600 }
  .picker input,.picker select {
    width:100%; min-width:0; height:46px; font:inherit; font-size:16px;
    color:inherit; background:#16263c; border:1px solid var(--line);
    padding:0 12px; border-radius:12px;
  }
  .picker select { cursor:pointer; padding-right:4px }
  .picker select:disabled,.picker input:disabled { cursor:default; color:var(--hint); opacity:.7 }
  .picker input::placeholder { color:#9dafc6; opacity:1 }
  .picker input:focus,.picker select:focus {
    border-color:var(--accent); outline:3px solid #70c5ff20;
  }
  .field { position:relative; min-width:0 }
  .picker input[type=search] { padding-right:40px; text-overflow:ellipsis }
  .picker input::-webkit-search-cancel-button { display:none }
  .control { position:relative }
  .picker #settlement-search { padding-left:41px }
  .search-icon {
    position:absolute; left:15px; top:14px; width:14px; height:14px;
    border:2px solid var(--hint); border-radius:50%; pointer-events:none;
  }
  .search-icon:after {
    content:""; position:absolute; width:8px; height:2px; border-radius:2px;
    background:var(--hint); top:12px; left:9px; transform:rotate(45deg);
  }
  .picker .clear {
    position:absolute; right:2px; top:2px; width:40px; padding:0; font:22px system-ui;
    color:var(--hint); background:transparent; border:0;
  }
  .picker .clear:hover { color:white; background:#ffffff0d }
  .options {
    position:absolute; top:calc(100% + 6px); left:0; right:0; z-index:5;
    margin:0; padding:5px; list-style:none; background:#1b2c44; border:1px solid #486181;
    border-radius:14px; max-height:min(315px,42dvh); overflow:auto;
    overscroll-behavior:contain; box-shadow:0 14px 32px #02091288;
  }
  .options li { padding:11px 12px; cursor:pointer; border-radius:9px; font-size:15px; overflow-wrap:anywhere }
  .options li:hover,.options li[aria-selected=true] { background:#2d4667 }
  .options small { display:block; color:#bdcee3; margin-top:3px; font-size:12px; line-height:1.45 }
  .options mark { background:none; color:var(--accent); font-weight:700 }
  .picker .wide { grid-column:1/-1 }
  .picker p { margin:0; font-size:13px; color:var(--hint); line-height:1.5 }
  .picker .message { margin-top:6px }
  .picker .link-button {
    display:inline-flex; align-items:center; background:none; border:none; padding:0 2px;
    color:var(--accent); min-height:36px; border-radius:6px; text-align:left; font-size:14px;
  }
  .picker .link-button:hover { text-decoration:underline }
  #address-toggle:after {
    content:""; width:7px; height:7px; border:solid currentColor; border-width:0 1.5px 1.5px 0;
    transform:rotate(45deg); margin:-4px 4px 0 10px;
  }
  #address-toggle[aria-expanded=true]:after { transform:rotate(225deg); margin-top:4px }
  .address-fields { display:grid; grid-template-columns:minmax(0,1fr) 130px; gap:12px 16px; margin:8px 0 }
  .picker .address-actions { display:flex; align-items:center; flex-wrap:wrap; gap:10px; margin-top:10px }
  .picker .address-actions p { flex:1; min-width:160px }
  .picker .address-actions strong { color:#8aebca; font-weight:650 }
  .picker .address-actions button { padding:9px 14px; font-size:14px }
  .picker .address-actions button:disabled { opacity:.65 }
  @media(max-width:520px) {
    .picker { grid-template-columns:minmax(0,1fr) auto; gap:10px 12px }
    .location { grid-column:1/-1 }
    .queue-field { grid-column:1/-1; display:flex; align-items:center; gap:14px }
    .queue-field label { margin:0 }
    .queue-field select { flex:1; max-width:100% }
    .address-fields { grid-template-columns:minmax(0,1fr) 104px; gap:10px }
    .picker #street-list { min-width:calc(100% + 114px) }
  }
  @media(max-width:359px) {
    .address-fields { grid-template-columns:1fr }
    .picker #street-list { min-width:100% }
  }
`;

function searchField(id, label, placeholder, listId) {
  return `<div class="field ${id==='settlement'?'location':''}">
    <label for="${id}-search">${label}</label>
    <div class="control">
      ${id==='settlement'?'<span class="search-icon" aria-hidden="true"></span>':''}
      <input id="${id}-search" type="search" role="combobox" autocomplete="off" spellcheck="false"
        aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}" aria-describedby="${id}-hint"
        placeholder="${placeholder}">
      <button id="${id}-clear" class="clear" type="button" aria-label="Очистити поле «${label}»" hidden>×</button>
      <ul id="${listId}" class="options" role="listbox" aria-label="${label}" hidden></ul>
    </div>
    <p id="${id}-hint" class="message" role="status" hidden></p>
  </div>`;
}

export const pickerMarkup = `
  <section class="picker" aria-label="Вибір підчерги">
    ${searchField('settlement','Населений пункт','Введіть від 3 літер','settlement-select')}
    <div class="queue-field">
      <label for="queue-select">Підчерга</label>
      <select id="queue-select"></select>
    </div>
    <div class="wide">
      <p id="place-info" role="status" hidden></p>
      <button class="link-button" id="address-toggle" type="button" aria-expanded="false"
        aria-controls="address-fields">Знайти підчергу за адресою</button>
      <div id="address-fields" hidden>
        <div class="address-fields">
          ${searchField('street','Вулиця','Назва вулиці','street-list')}
          <div class="field">
            <label for="house">Будинок</label>
            <input id="house" type="text" autocomplete="off" autocapitalize="characters"
              placeholder="№" maxlength="16" list="house-options" disabled>
            <datalist id="house-options"></datalist>
          </div>
        </div>
        <div class="address-actions">
          <p id="address-result" role="status"></p>
          <button type="button" id="use-address" hidden>Показати графік</button>
        </div>
      </div>
    </div>
  </section>`;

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
        if (input.value) message(hint,'Введіть щонайменше три літери.');
        return;
      }
      items = getItems().filter(item=>searchKey(item.name).includes(query));
      if (!items.length) {
        message(hint, 'Збігів немає. Перевірте назву або спробуйте її частину.');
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
      if (event.key==='Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key==='Enter' && !list.hidden) {
        event.preventDefault();
        pick(items[Math.max(0,active)]);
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
    input.addEventListener('blur',close);
    clear.addEventListener('click',()=>{
      setValue('');
      onChoose(null);
      input.focus();
    });
    return {setValue};
  }

  const queueSelect = el('queue-select');
  const house = el('house');
  const addressToggle = el('address-toggle');
  const validQueues = Array.from({length:12},(_,i)=>String(Math.floor(i/2)+1)+'.'+String(i%2+1));
  const places = settlements.map(s=>({
    id:s.id, name:s.name, city:s.type==='місто',
    caption:s.type+' · '+s.community+' громада · '+s.district+' район'
  }));
  const currentDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kyiv'}).format(new Date());
  const inSeason = currentDate>=directory.start && currentDate<directory.end;
  const placeData = place => inSeason && place ? directory.places[place.id] : null;
  const queuesFor = place => place ? (placeData(place)?.queues || []) : validQueues;
  let place = null;
  let selectedQueue = '';
  let street = null;
  let addressQueue = '';
  let addressRequested = location.hash==='#settlement-search';
  const streetBox = combobox('street','street-list',0,()=>{
    const streets = placeData(place)?.streets || {};
    return Object.keys(streets).map(name=>({name,entries:streets[name]}));
  },selectStreet);
  const placeBox = combobox('settlement','settlement-select',3,()=>places,choosePlace);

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
      result.textContent = 'Будинку немає в переліку. Для цієї вулиці вказано '+keys.join(', ')+'.';
      return;
    }
    if (!number && !house.disabled) {
      result.textContent = 'Для вулиці вказано '+keys.join(', ')+'. Введіть номер будинку.';
      return;
    }
    if (candidates.length>1) {
      result.textContent = 'У переліку кілька підчерг: '+candidates.join(', ')+'. Виберіть свою вручну.';
      return;
    }
    addressQueue = candidates[0];
    const label = number ? 'Підчерга за адресою — ' : 'За вулицею вказана підчерга ';
    result.append(makeNode('strong','',label+addressQueue));
    if (!number) result.append('. Номерів будинків у переліку немає.');
    else if (keys.some(q=>!street.entries[q])) result.append('. Для інших підчерг на цій вулиці номери вказано не всюди.');
    apply.hidden = selectedQueue===addressQueue;
  }

  house.addEventListener('input',displayAddress);
  house.addEventListener('keydown',event=>{
    if (event.key==='Enter' && addressQueue) el('use-address').click();
  });
  el('use-address').addEventListener('click',()=>{
    if (addressQueue) changeQueue(addressQueue);
    el('status-card').scrollIntoView({block:'nearest'});
  });
  addressToggle.addEventListener('click',()=>{
    if (!place) {
      addressRequested = true;
      el('settlement-search').focus();
      message(el('settlement-hint'),'Спочатку виберіть населений пункт зі списку.');
      return;
    }
    setExpanded(el('address-fields').hidden);
    if (!el('address-fields').hidden) el('street-search').focus();
  });

  function renderPlace() {
    const queues = queuesFor(place);
    const data = placeData(place);
    const hasStreets = data && Object.keys(data.streets).length>0;
    const options = queues.map(q=>new Option(q,q));
    if (!selectedQueue) {
      const prompt = new Option(queues.length?'Оберіть':'Немає даних','');
      prompt.disabled = true;
      options.unshift(prompt);
    }
    queueSelect.replaceChildren(...options);
    queueSelect.disabled = !queues.length;
    addressToggle.hidden = !!place && !hasStreets;
    streetBox.setValue('');
    selectStreet(null);
    setExpanded(hasStreets && addressRequested);
    if (place) addressRequested = false;
    let info = '';
    if (place) {
      info = place.caption+'. ';
      if (!inSeason) info += 'Термін дії адресного переліку завершився.';
      else if (!data) info += 'Немає перевіреної прив’язки до підчерг.';
      else if (queues.length===1) info += 'У переліку одна підчерга — '+queues[0]+'.';
      if (data && !hasStreets) info += ' У джерелі немає переліку вулиць і будинків.';
      if (!queues.length) info += ' Очистіть населений пункт, щоб обрати підчергу вручну.';
    }
    message(el('place-info'),info.trim());
  }

  function choosePlace(item) {
    place = item;
    const queues = queuesFor(place);
    const queue = place ? (queues.length===1 ? queues[0] : '') : selectedQueue || '1.1';
    selectedQueue = queue;
    renderPlace();
    changeQueue(queue);
  }

  function updateQueueLabel() {
    queueSelect.value = selectedQueue;
    el('schedule').hidden = !selectedQueue;
    el('queue-subtitle').textContent = (place?.name || 'Черкаська область') +
      (selectedQueue ? ' · підчерга '+selectedQueue : '');
    el('dial-queue').textContent = selectedQueue;
    el('api-link').hidden = !selectedQueue;
    el('api-link').href = '/api/v1/schedule?queue='+selectedQueue;
  }

  function changeQueue(queue) {
    if (queue && !queuesFor(place).includes(queue)) return;
    selectedQueue = queue;
    try {
      localStorage.setItem('lightflow.settlement',place?.id || '');
      localStorage.setItem('lightflow.queue',selectedQueue);
    } catch {}
    const url = new URL(location.href);
    if (selectedQueue) url.searchParams.set('queue',selectedQueue);
    else url.searchParams.delete('queue');
    try { history.replaceState(null,'',url); } catch {}
    updateQueueLabel();
    displayAddress();
    clearUnknown('Завантажуємо графік вибраної підчерги.');
    load();
  }
  queueSelect.addEventListener('change',()=>{
    if (street && addressQueue!==queueSelect.value) {
      streetBox.setValue('');
      selectStreet(null);
    }
    changeQueue(queueSelect.value);
  });
  const requestedQueue = new URLSearchParams(location.search).get('queue');
  let savedQueue;
  try {
    const id = localStorage.getItem('lightflow.settlement');
    place = places.find(item=>item.id===id) || null;
    savedQueue = localStorage.getItem('lightflow.queue');
  } catch {}
  if (validQueues.includes(requestedQueue)) {
    if (!queuesFor(place).includes(requestedQueue)) place = null;
    selectedQueue = requestedQueue;
  } else {
    const choices = queuesFor(place);
    if (choices.includes(savedQueue)) selectedQueue = savedQueue;
    else if (!place || choices.length===1) selectedQueue = choices[0];
  }
  placeBox.setValue(place?.name || '');
  renderPlace();
  updateQueueLabel();
`;
