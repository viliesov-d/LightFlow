import { remoteAddressScript } from './remote-address.mjs';

function searchField(id, label, listId, filter='') {
  const options = `<ul id="${listId}" class="options" role="listbox" aria-label="${label}" hidden></ul>`;
  return `<div class="field">
    <div class="control">
      ${id==='settlement'?'<svg class="icon" aria-hidden="true"><use href="#search"/></svg>':''}
      <input id="${id}-search" type="search" role="combobox" autocomplete="off" spellcheck="false"
        aria-label="${label}" aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}"
        aria-describedby="${id}-hint" placeholder="${label}">
      <button id="${id}-clear" class="clear" type="button" aria-label="Очистити поле «${label}»" hidden>
        <svg class="icon" aria-hidden="true"><use href="#close"/></svg>
      </button>
      ${filter ? '' : options}
    </div>
    ${filter ? filter+options : ''}
    <p id="${id}-hint" class="message" role="status" hidden></p>
  </div>`;
}

// Echo the hour marks of the LightFlow dial without showing a sample schedule.
const ticks = Array.from({length:60},(_,i)=>{
  const major = i%5===0;
  return `<path d="M60 5v${major?10:5}" transform="rotate(${i*6} 60 60)" stroke="${major?'#86868b':'#454548'}"/>`;
}).join('');

const regionPicker = `<div id="region">
  <button id="region-select" type="button" aria-expanded="false" aria-controls="region-list">
    <span id="region-label">Усі області</span>
    <svg class="icon" aria-hidden="true"><use href="#chevron"/></svg>
  </button>
  <div id="region-list" class="options" role="group" aria-label="Область" hidden></div>
</div>`;

export const locationMarkup = `
  <div class="location-content">
    <svg class="locator" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <g stroke-width="1.6" stroke-linecap="round">${ticks}</g>
      <path d="M60 5v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path fill="currentColor" fill-rule="evenodd" d="M60 31a24 24 0 0 0-24 24c0 16.8 18.7 33.4 22.5 36.4a2.4 2.4 0 0 0 3 0C65.3 88.4 84 71.8 84 55a24 24 0 0 0-24-24Zm0 9h11L61 52h11L53 69l6-13H49Z"/>
    </svg>
    <h1 id="location-title">Де ви живете?</h1>
    ${searchField('settlement','Місто, селище чи село','settlement-select',regionPicker)}
    <details id="other-networks">
      <summary>Інші оператори</summary>
      <div id="other-links"></div>
    </details>
  </div>`;

export const pickerMarkup = `
  <div class="pick-row">
    <button id="change-place" type="button" aria-controls="location-screen">
      <svg class="icon" aria-hidden="true"><use href="#pin"/></svg>
      <span id="place-name"></span>
      <span id="edit-place">Змінити</span>
    </button>
    <div class="queue-field" id="queue-field">
      <label id="queue-label" for="queue-select">Підчерга</label>
      <span id="queue-value" aria-hidden="true"></span>
      <svg class="icon" aria-hidden="true"><use href="#chevron"/></svg>
      <select id="queue-select"></select>
    </div>
  </div>
  <a class="address-source" id="address-source" target="_blank" rel="noopener noreferrer" hidden>
    Пошук за адресою <svg class="icon" aria-hidden="true"><use href="#external"/></svg>
  </a>
  <button id="address-toggle" type="button" aria-expanded="false" aria-controls="address-fields">
    <svg class="icon" aria-hidden="true"><use href="#search"/></svg>Знайти підчергу
  </button>
  <div class="wide" id="networks" hidden>
    <p id="network-title"></p>
    <div id="network-options" role="group" aria-labelledby="network-title"></div>
  </div>
  <div class="wide" id="address-panel">
    <div class="place-meta">
      <p id="place-info" role="status" hidden></p>
      <button id="compare-again" type="button" hidden>Порівняти</button>
      <button id="all-queues" type="button" hidden>Інша підчерга</button>
    </div>
    <div id="address-fields" hidden>
      <div id="primary-address" class="address-fields">
        ${searchField('street','Вулиця','street-list')}
        <div class="field house-field">
          <input id="house" type="text" aria-label="Будинок" autocomplete="off" autocapitalize="characters"
            placeholder="Будинок" maxlength="16" list="house-options" disabled>
          <datalist id="house-options"></datalist>
        </div>
      </div>
      <form id="kyiv-backup" autocomplete="off" hidden>
        <div class="address-fields">
          <input id="backup-street" type="text" placeholder="Вулиця" aria-label="Вулиця в Києві" maxlength="100" required>
          <div class="field house-field">
            <input id="backup-number" type="text" placeholder="Будинок" aria-label="Номер будинку в Києві" maxlength="16" required>
          </div>
        </div>
        <div class="address-actions">
          <span>Адресу отримає YASNO</span>
          <button id="backup-submit" type="submit">Знайти</button>
        </div>
      </form>
      <div class="address-actions">
        <p id="address-result" role="status"></p>
        <button type="button" id="retry-address" hidden>Повторити</button>
        <button type="button" id="lookup-house" hidden>Знайти</button>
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
    if (!entry.includes('-')) return normalizeHouse(entry)===number;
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

  function markUpcoming(row,code) {
    row.className='upcoming';
    row.append(makeNode('span','soon',noDataRegions.includes(code)?'Немає даних':'Скоро буде доступно'));
  }

  function combobox(id, listId, minimum, getItems, onChoose) {
    const input = el(id+'-search');
    const clear = el(id+'-clear');
    const hint = el(id+'-hint');
    const list = el(listId);
    let items = [];
    let active = -1;
    let committed = '';
    const countrySearch = id==='settlement';
    let query = '';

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
      if (countrySearch && !networks(item).length) return;
      setValue(item.name);
      onChoose(item);
    }
    function suggest() {
      close();
      query = id==='street' ? streetKey(input.value) : searchKey(input.value);
      clear.hidden = !input.value;
      message(hint,'');
      const letters = (query.match(/\p{L}/gu)||[]).length;
      if (letters < (countrySearch ? 2 : minimum)) return;
      items = countrySearch ? national.find(input.value,filter.value)
        : getItems().filter(item=>searchKey(item.name).includes(query) || (id==='street' && streetKey(item.name).includes(query)));
      if (!items.length) {
        if (letters<minimum) return;
        message(hint, 'Збігів немає');
        return;
      }
      const rank = item => {
        const key = searchKey(item.name);
        if (key===query) return 0;
        if (key.startsWith(query)) return item.city ? 1 : 2;
        return 3;
      };
      if (!countrySearch) items.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'uk'));
      list.replaceChildren();
      appendOptions();
      list.hidden = false;
      list.scrollTop = 0;
      input.setAttribute('aria-expanded','true');
    }
    // Large settlement and street lists grow as the user scrolls or navigates with arrows.
    function appendOptions(target=0) {
      const startIndex = list.children.length;
      if (startIndex>=items.length) return;
      const limit = Math.min(items.length,Math.max(startIndex+180,target+1));
      const fragment = document.createDocumentFragment();
      for(let index=startIndex; index<limit; index++) {
        const item = items[index];
        const option = document.createElement('li');
        option.id = id+'-choice-'+index;
        option.setAttribute('role','option');
        option.setAttribute('aria-setsize',String(items.length));
        option.setAttribute('aria-posinset',String(index+1));
        option.setAttribute('aria-selected','false');
        const start = item.name.toLocaleLowerCase('uk').indexOf(query);
        if (query && start>=0) {
          option.append(item.name.slice(0,start),makeNode('mark','',item.name.slice(start,start+query.length)),
            item.name.slice(start+query.length));
        } else option.textContent = item.name;
        if (item.caption) option.append(makeNode('small','',item.caption));
        const matches=countrySearch?networks(item):null;
        if (matches?.length===1 && matches[0].external)
          option.append(makeNode('small','operator-only','Лише в оператора ↗'));
        if (countrySearch && !matches.length) {
          option.setAttribute('aria-disabled','true');
          markUpcoming(option,item.region);
        } else option.addEventListener('click',()=>pick(item));
        fragment.append(option);
      }
      list.append(fragment);
    }
    list.addEventListener('scroll',()=>{
      if (!list.hidden && list.scrollHeight-list.scrollTop < list.clientHeight*2) appendOptions();
    });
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
      if (event.isComposing) return;
      if (event.key==='Escape' && !list.hidden) {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key==='Enter' && !list.hidden) {
        event.preventDefault();
        if (active<0 && id==='settlement' && items.length>1) {
          const key = countrySearch ? placeKey(input.value) : searchKey(input.value);
          const exact = items.filter(item=>countrySearch
            ? item.key===key || item.former.includes(key) : searchKey(item.name)===key);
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
      if (active>=list.children.length) appendOptions(active);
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
    return {setValue,suggest};
  }

  const home = el('home');
  const locationScreen = el('location-screen');
  const cancelLocation = el('cancel-location');
  const queueSelect = el('queue-select');
  const house = el('house');
  const addressToggle = el('address-toggle');
  const places = national.places;
  const calendar = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kyiv'});
  const kyivDate = () => calendar.format(new Date());
  let place = null;
  let selectedQueue = '';
  let operator = null;
  let directory;
  let manual = false;
  let mappingDay = kyivDate();
  const hasCoverage = () => !!operator && !operator.external;
  const inSeason = () => directory && (!directory.start || (mappingDay>=directory.start && mappingDay<directory.end));
  const placeData = item => inSeason() && item ? directory.places[item.id] : null;
  const queuesFor = item => !operator ? [] : manual ? operator.queues : placeData(item)?.queues || operator.queues;
  const suggestionsFor = item => (inSeason() && item && directory.suggestions?.[item.id]) || [];
  const mappingVersion = () => (operator?.id||'')+'/'+(inSeason()?directory.asOf:'manual');

  function networks(item) {
    if (!item) return [];
    return providers.filter(op=>op.placeIds ? op.placeIds.includes(item.id)
      : op.regions.some(code=>item.id.startsWith(code)) && !op.excludedPlaces?.includes(item.id)
        && (!op.directory?.localOnly || !!op.directory.places[item.id]));
  }
  function resolveOperator(item,preferred) {
    const matches=networks(item);
    return matches.length===1 ? matches[0] : matches.find(op=>op.id===preferred) || null;
  }
  function directoryLink(op) {
    const link=makeNode('a','',op.name+' ↗');
    link.href=op.url;
    link.target='_blank';
    link.rel='noopener noreferrer';
    return link;
  }
  for (const op of otherNetworks) {
    const link=directoryLink(op);
    link.append(makeNode('small','',op.regions.length?op.territory:'Перевірити відключення за адресою'));
    el('other-links').append(link);
  }
  function renderExternal() {
    el('external-schedule').hidden=!operator?.external;
    if (!operator?.external) return;
    const channel=operator.channels?.[place.id];
    const kherson=operator.id==='kherson';
    const action=el('external-bot'),site=el('external-site');
    el('external-info').textContent=kherson
      ? 'Перевірте години відключень за своєю адресою в Telegram-боті Херсонобленерго.'
      : channel ? 'Перевірте графік для міста '+place.name+' у каналі місцевої філії «Нафтогаз Тепло».'
      : 'Уточніть відключення за адресою на сайті ДТЕК Донецькі електромережі або в чат-боті.';
    action.href=channel || operator.botUrl;
    action.textContent=(channel?'Відкрити канал філії':'Відкрити бот у Telegram')+' ↗';
    site.href=operator.source;
    site.textContent='Сайт '+operator.name+' ↗';
    const more=el('external-more');
    more.replaceChildren();
    const others=otherNetworks.filter(op=>op.regions.includes(place.region));
    if (others.length) more.append(makeNode('small','','Інші мережі області'),...others.map(directoryLink));
  }
  function renderNetworks(matches) {
    el('networks').hidden=matches.length<2;
    const options=el('network-options');
    options.replaceChildren();
    if (matches.length<2) return;
    el('network-title').textContent=operator ? 'Мережа' : 'Оберіть оператора';
    for (const op of matches) {
      const button=makeNode('button','',op.id==='dtek-dnipro'?'ДТЕК':op.name);
      button.type='button';
      button.title=op.name;
      button.setAttribute('aria-label',op.name);
      button.setAttribute('aria-pressed',String(op===operator));
      button.addEventListener('click',()=>{
        if (op===operator) return;
        choosePlace(place,false,op.id);
        options.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      });
      options.append(button);
    }
  }
  function setOperator(next) {
    operator=next;
    directory=operator?.directory;
    mappingDay=kyivDate();
  }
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

  const filter = el('region-select');
  const regionList = el('region-list');
  // Keep the controls in place between pointerdown and click when focus changes.
  el('settlement-search').addEventListener('focus',()=>locationScreen.classList.toggle('searching',true));
  const coveredRegions = new Set();
  for (const item of places) {
    if (!coveredRegions.has(item.region) && networks(item).length) coveredRegions.add(item.region);
  }
  const regions = Object.entries(national.regions).sort(([a,nameA],[b,nameB])=>
    coveredRegions.has(b)-coveredRegions.has(a) || nameA.localeCompare(nameB,'uk'));
  regions.unshift(['','Усі області']);
  for (const [code,name] of regions) {
    const label = code==='UA80'||code==='UA85' ? 'м. '+name : name;
    const button = makeNode('button','',label);
    button.type='button';
    button.value=code;
    if (code && !coveredRegions.has(code)) markUpcoming(button,code);
    else if (providers.some(op=>op.external && !op.placeIds && op.regions.includes(code)))
      button.append(makeNode('span','operator-only','Лише в оператора ↗'));
    button.addEventListener('click',()=>{
      filter.value=code;
      el('region-label').textContent=label;
      toggleRegions(false);
      el('settlement-search').focus();
    });
    regionList.append(button);
  }
  function toggleRegions(open) {
    filter.setAttribute('aria-expanded',String(open));
    regionList.hidden=!open;
    if (!open) return;
    locationScreen.classList.toggle('searching',true);
    for (const button of regionList.children) {
      button.setAttribute('aria-pressed',String(button.value===filter.value));
    }
    const selected=regionList.querySelector('[aria-pressed="true"]');
    selected.focus({preventScroll:true});
    regionList.scrollTop=selected.offsetTop-regionList.clientHeight/2;
  }
  filter.addEventListener('click',()=>toggleRegions(regionList.hidden));
  const region = el('region');
  region.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !regionList.hidden) {
      event.stopPropagation();
      toggleRegions(false);
      filter.focus();
      return;
    }
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    event.preventDefault();
    if (regionList.hidden) return toggleRegions(true);
    const rows=Array.from(regionList.children);
    const index=rows.indexOf(event.target);
    const next=event.key==='Home'?0:event.key==='End'?rows.length-1:
      (index+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
    rows[next].focus();
  });
  region.addEventListener('focusout',event=>{
    if (event.relatedTarget && !region.contains(event.relatedTarget)) toggleRegions(false);
  });
  document.addEventListener('click',event=>{
    if (!regionList.hidden && !region.contains(event.target)) toggleRegions(false);
  });

  ${remoteAddressScript}
  let streetRequest;
  async function setExpanded(open) {
    el('kyiv-backup').hidden=true;
    el('primary-address').hidden=false;
    el('backup-street').value='';
    el('backup-number').value='';
    el('address-fields').hidden = !open;
    addressToggle.setAttribute('aria-expanded',String(open));
    streetRequest?.abort();
    cancelLookup();
    if (!open && directory?.remote) {
      streetBox.setValue('');
      selectStreet(null);
    }
    streetRequest = null;
    const data = placeData(place);
    if (!open || !data?.hasStreets || data.streets) return;
    const request = new AbortController();
    streetRequest = request;
    const input = el('street-search');
    input.disabled = true;
    input.placeholder = 'Завантажуємо вулиці…';
    el('address-result').replaceChildren();
    try {
      const suffix=operator.id==='cherkasy'?'':'?operator='+encodeURIComponent(operator.id);
      const response = await fetch('/ukraine/addresses/'+place.id+suffix,{signal:request.signal});
      if (!response.ok) throw Error('No addresses');
      const result = await response.json();
      if (streetRequest!==request) return;
      if (result.operator!==operator.id || result.id!==place.id || result.asOf!==directory.asOf || !result.streets) throw Error('Address mismatch');
      data.streets = result.streets;
      if (remoteAddress()) updateRemoteAddress();
      input.disabled = false;
      if (!home.hidden && document.activeElement===addressToggle) input.focus();
    } catch {
      if (streetRequest!==request) return;
      addressError('Вулиці поки недоступні');
    } finally {
      if (streetRequest===request) {
        input.placeholder = 'Вулиця';
        streetRequest = null;
      }
    }
  }

  retryAddress.addEventListener('click',()=>{
    if (street && remoteAddress()) requestAddress(matchingHouse()||undefined);
    else setExpanded(true);
  });

  function selectStreet(item) {
    cancelLookup();
    lookupButton.hidden=true;
    remoteHouses=[];
    street = item;
    house.value = '';
    if (remoteAddress()) {
      house.disabled=true;
      addressQueue='';
      el('house-options').replaceChildren();
      el('use-address').hidden=true;
      if (item) requestAddress();
      else updateRemoteAddress();
      return;
    }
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
    if (remoteAddress()) {
      cancelLookup();
      updateRemoteAddress();
      return;
    }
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
      if (number) { offerQueues(candidates); return; }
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
    if (event.key!=='Enter' || event.isComposing) return;
    if (!lookupButton.hidden) lookupButton.click();
    else if (addressQueue) el('use-address').click();
  });
  el('use-address').addEventListener('click',()=>{ if(addressQueue) useQueue(addressQueue); });
  function useQueue(queue) {
    if (!queuesFor(place).includes(queue) && operator.queues.includes(queue)) {
      // A current household result can supersede the imported list.
      manual=true;
      renderPlace();
    }
    changeQueue(queue);
    setExpanded(false);
    addressToggle.focus({preventScroll:true});
    el('schedule').scrollIntoView({block:'nearest'});
  }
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
    const hasStreets = data && (data.hasStreets || Object.keys(data.streets || {}).length>0);
    const matches=networks(place);
    renderNetworks(matches);
    const unavailable = !hasCoverage();
    home.classList.toggle('without-schedule',unavailable);
    for (const id of ['queue-field','address-panel','schedule','site-footer']) el(id).hidden = unavailable;
    el('no-coverage').hidden = !unavailable || matches.length>1 || !!operator?.external;
    renderExternal();
    message(el('coverage-place'),unavailable && place && !place.capital ? place.caption : '');
    el('street-search').disabled = false;
    el('street-search').placeholder = 'Вулиця';
    const options = queues.map(q=>new Option(q,q));
    const label = operator?.id==='chernivtsi' ? 'Група' : 'Підчерга';
    el('queue-label').textContent = label;
    el('dial-label').textContent = label;
    if (place && (queues.length>1 || data?.note)) {
      const prompt = new Option(label,'');
      prompt.disabled = true;
      options.unshift(prompt);
    }
    queueSelect.replaceChildren(...options);
    el('all-queues').hidden = !data?.queues;
    el('all-queues').textContent = manual ? 'Місцеві підчерги' : 'Інша підчерга';
    addressToggle.hidden = !!place && !hasStreets;
    const addressSource=el('address-source');
    addressSource.hidden=!operator?.addressUrl;
    if (operator?.addressUrl) addressSource.href=operator.addressUrl;
    else addressSource.removeAttribute('href');
    streetBox.setValue('');
    selectStreet(null);
    setExpanded(hasStreets && addressRequested);
    if (place) addressRequested = false;
    let info = '';
    if (place && operator) {
      const suggestions = suggestionsFor(place);
      if (directory && !inSeason()) info = 'Термін дії переліку минув';
      else if (manual) info = 'Ручний вибір';
      else if (data?.note) info = data.note;
      else if (suggestions.length) info = 'За попередніми графіками — '+suggestions.join(', ')+'. Лише підказка.';
      else if (operator.addressUrl || operator.id==='kharkiv') info = operator.name;
      else if (!data) info = 'Підчергу не визначено';
      else if (places.some(p=>p.id!==place.id && p.name===place.name)) info = place.caption;
    }
    message(el('place-info'),[info,operator?.notice].filter(Boolean).join(' · '));
  }

  function missingCopyMessage() {
    return 'У копіях ще немає графіка на '+(tomorrow?'завтра':'сьогодні');
  }
  function bukovynaPending(data) {
    const day=tomorrow?'завтра':'сьогодні';
    return data.sourceUrl===operator.links[2]?'У ГПВ-UA ще немає графіка на '+day:
      'Графік на '+day+' ще не опубліковано';
  }
  function showOverview(data) {
    const rows = el('queue-rows');
    rows.replaceChildren();
    const date = scheduleDate();
    if (!sameResponse(data,date) || !data.queues) {
      message(el('overview-info'),'Графіки поки недоступні');
      return;
    }
    const queues = queuesFor(place);
    if (queues.length && queues.every(q=>!Array.isArray(data.queues[q]))) {
      const all=reason=>queues.every(q=>data.reasons?.[q]===reason);
      const status=all('suspended') && operator.id==='dtek-kyiv' ? 'За даними YASNO, графік призупинено через екстрені відключення'
        : all('suspended') ? 'Дію графіка призупинено'
        : all('source_unavailable') ? 'Не вдалося оновити графік. Спробуйте пізніше.'
        : operator.id==='chernivtsi' && all('not_published') ? bukovynaPending(data)
        : operator.copySources && all('not_published') ? missingCopyMessage()
        : tomorrow && all('not_published') ? 'Графік на завтра ще не опубліковано'
        : all('not_published') && ['volyn','zakarpattia','prykarpattia','rivne'].includes(operator.id) ? 'Оператор ще не опублікував графік на сьогодні'
        : 'Не вдалося підтвердити графік. Спробуйте оновити пізніше.';
      message(el('overview-info'),status);
      return;
    }
    const possible=['mykolaiv','chernivtsi','atomservice'].includes(operator.id);
    message(el('overview-info'),operator.id==='chernivtsi'
      ? 'Оберіть групу, щоб побачити також час можливого відключення (МЗ у графіку оператора).'
      : operator.id==='poltava' ? 'Блакитним позначено час перемикань.'
      : operator.id==='atomservice'
      ? 'Фіолетовим позначено можливі відключення, блакитним — перемикання.'
      : possible
      ? 'Тут показано прогнозовані й додаткові відключення. Оберіть підчергу, щоб побачити можливі відключення та перемикання.' : '');
    const suggested = suggestionsFor(place);
    for (const q of [...suggested,...queues.filter(x=>!suggested.includes(x))]) {
      const row = makeNode('button','queue-row'+(suggested.includes(q)?' suggested':''));
      row.type = 'button';
      const times = makeNode('span','');
      const outages = data.queues[q];
      const gaps = data.unconfirmed?.[q] ?? [];
      const alerts = data.alerts?.[q] ?? [];
      if (!Array.isArray(outages)) times.textContent = data.reasons?.[q]==='suspended'?'Дію графіка призупинено':'Графік не підтверджено';
      else if (data.trust?.[q]==='conflict') times.textContent='Вибрати джерело →';
      else if (!outages.length && !gaps.length && !alerts.length) times.textContent = data.trust?.[q]?'Відключень не вказано':possible?'Без планових відключень':'Без відключень';
      else {
        const spans = [...outages,...gaps,...alerts].sort((a,b)=>minute(a.start)-minute(b.start));
        for (const span of spans) {
          const gap = gaps.includes(span);
          const note=gap?' · немає даних':span.state==='possible_off'?' · можливе':span.state==='switching'?' · перемикання':'';
          times.append(makeNode('span',gap?'unconfirmed':span.state||'',span.start+'–'+span.end+note));
        }
      }
      if (!data.sharedSource && data.trust?.[q]) times.append(makeNode('small','trust-caption',trustNames[data.trust[q]]));
      row.append(makeNode('strong','',q),times);
      row.addEventListener('click',()=>{
        chooseQueue(q);
        const schedule=el('schedule');
        schedule.focus({preventScroll:true});
        schedule.scrollIntoView({block:'nearest'});
      });
      rows.append(row);
    }
  }
  el('compare-again').addEventListener('click',()=>changeQueue(''));
  el('all-queues').addEventListener('click',()=>choosePlace(place,!manual,operator.id));

  function autoQueue(item) {
    const data = placeData(item);
    return data?.queues?.length===1 && !data.note ? data.queues[0] : '';
  }

  function choosePlace(item, useManual=false, preferred) {
    pending?.abort();
    pending=null;
    place = item;
    setOperator(resolveOperator(place,preferred));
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
    el('overview-title').textContent = operator?.id==='chernivtsi' ? 'Групи оператора'
      : placeData(place)?.queues && !manual ? 'Відключення' : 'Підчерги оператора';
    message(el('overview-info'),'Оновлюємо…');
    el('dial-queue').textContent = selectedQueue;
  }

  const settlementKey = storagePrefix+'settlement';
  const queueKey = storagePrefix+'queue';
  function changeQueue(queue) {
    if (queue && !queuesFor(place).includes(queue)) return;
    selectedQueue = queue;
    if (place) {
      try {
        localStorage.setItem(settlementKey,place.id);
        localStorage.setItem(queueKey,selectedQueue);
        localStorage.setItem(storagePrefix+'operator',operator?.id||'');
        localStorage.setItem(storagePrefix+'mapping',mappingVersion());
      } catch {}
    }
    const url = new URL(location.href);
    if (url.hash==='#settlement-search') url.hash='';
    if (selectedQueue) url.searchParams.set('queue',selectedQueue);
    else url.searchParams.delete('queue');
    if (selectedQueue && operator.id!=='cherkasy') url.searchParams.set('operator',operator.id);
    else url.searchParams.delete('operator');
    try { history.replaceState(null,'',url); } catch {}
    updateQueueLabel();
    displayAddress();
    resetDisplay();
    load();
  }
  function chooseQueue(queue) {
    if (street && addressQueue!==queue) {
      streetBox.setValue('');
      selectStreet(null);
    }
    changeQueue(queue);
  }
  queueSelect.addEventListener('change',()=>chooseQueue(queueSelect.value));

  function showPicker(changing) {
    el('other-networks').open=false;
    locationScreen.classList.toggle('searching',false);
    toggleRegions(false);
    filter.value = '';
    el('region-label').textContent = 'Усі області';
    pending?.abort();
    pending = null;
    if (directory?.remote) setExpanded(false);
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
    else if (!operator && !el('networks').hidden) el('network-options').firstChild.focus({preventScroll:true});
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

  const params = new URLSearchParams(location.search);
  const requestedQueue=params.get('queue');
  // Legacy links and profiles without an operator belong only to Cherkasy.
  const linked=providers.find(op=>op.id===(params.get('operator')??'cherkasy'));
  let savedQueue,savedOperator,savedMapping;
  try {
    const id = localStorage.getItem(settlementKey);
    place = places.find(item=>item.id===id) || null;
    savedQueue = localStorage.getItem(queueKey);
    savedOperator = localStorage.getItem(storagePrefix+'operator')??'cherkasy';
    savedMapping = localStorage.getItem(storagePrefix+'mapping');
  } catch {}
  setOperator(resolveOperator(place,savedOperator));
  const matchesProfile=operator && savedOperator===operator.id &&
    (!savedMapping || savedMapping===mappingVersion()) && operator.queues.includes(savedQueue);
  if (linked?.queues.includes(requestedQueue) && params.getAll('operator').length<=1 && params.getAll('queue').length===1) {
    if (!matchesProfile || linked!==operator || requestedQueue!==savedQueue) place=null;
    setOperator(linked);
    selectedQueue=requestedQueue;
  } else if (params.has('operator') || params.getAll('queue').length>1) {
    place=null;
    setOperator(null);
  } else if (place) {
    selectedQueue=matchesProfile ? savedQueue : autoQueue(place);
  }
  if (place || selectedQueue) {
    manual = !!(placeData(place)?.queues && selectedQueue && !placeData(place).queues.includes(selectedQueue));
    renderPlace();
    updateQueueLabel();
    if (history.state?.lightflowPicker) showPicker(true);
    else home.hidden = false;
  } else showPicker(false);
`;
