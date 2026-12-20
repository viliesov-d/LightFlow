// Normal requests use menu selections. The separate Kyiv form requires explicit submission.
export const remoteAddressScript=String.raw`
  const lookupButton=el('lookup-house');
  const retryAddress=el('retry-address');
  let addressRequest=null;
  let remoteHouses=[];
  function cancelLookup() {
    addressRequest?.abort();
    addressRequest=null;
    lookupButton.disabled=false;
    el('backup-submit').disabled=false;
    retryAddress.hidden=true;
  }
  const remoteAddress=()=>directory?.remote && !!placeData(place);
  function matchingHouse() {
    const number=normalizeHouse(house.value);
    const matches=remoteHouses.filter(([,name])=>normalizeHouse(name)===number);
    return matches.length===1 ? matches[0][0] : null;
  }
  function updateRemoteAddress() {
    const result=el('address-result');
    const number=house.value.trim();
    lookupButton.hidden=!street || !matchingHouse();
    result.textContent=number && lookupButton.hidden
      ? 'Виберіть будинок із переліку' : 'Адресу перевіряє '+operator.name;
  }
  function addressError(text,retry=true) {
    retryAddress.hidden=!retry;
    const result=el('address-result');
    result.textContent=text;
    if (operator.id==='dtek-kyiv' && place?.id==='UA80000000000093317') {
      retryAddress.hidden=true;
      lookupButton.hidden=true;
      el('primary-address').hidden=true;
      el('kyiv-backup').hidden=false;
      el('backup-street').value=street?.name || '';
      result.textContent='Введіть повну назву вулиці й номер будинку';
      return;
    }
    if (operator.id.startsWith('dtek-')) {
      const link=makeNode('a','','Перевірити на сайті ДТЕК ↗');
      link.href=operator.source;
      link.target='_blank';
      link.rel='noopener noreferrer';
      result.append(' ',link);
    }
  }
  el('kyiv-backup').addEventListener('input',()=>{
    cancelLookup();
    el('address-result').textContent='';
  });
  el('kyiv-backup').addEventListener('submit',async event=>{
    event.preventDefault();
    if (el('kyiv-backup').hidden || operator?.id!=='dtek-kyiv' || place?.id!=='UA80000000000093317') return;
    cancelLookup();
    const request=addressRequest=new AbortController();
    const result=el('address-result');
    el('backup-submit').disabled=true;
    result.textContent='Шукаємо підчергу…';
    try {
      const response=await fetch('/ukraine/addresses/yasno-kyiv',{
        method:'POST',headers:{'Content-Type':'application/json'},signal:request.signal,
        body:JSON.stringify({id:place.id,street:el('backup-street').value,number:normalizeHouse(el('backup-number').value)})
      });
      const data=await response.json();
      if (addressRequest!==request) return;
      if (response.ok && operator.queues.includes(data.queue)) useQueue(data.queue);
      else result.textContent=response.status===503?'YASNO поки недоступний':'Уточніть назву вулиці та номер будинку';
    } catch {
      if (addressRequest===request) result.textContent='Не вдалося отримати дані. Спробуйте ще раз.';
    } finally {
      if (addressRequest===request) cancelLookup();
    }
  });
  async function requestAddress(houseId) {
    cancelLookup();
    const request=addressRequest=new AbortController();
    const result=el('address-result');
    lookupButton.disabled=true;
    result.textContent=houseId?'Шукаємо підчергу…':'Завантажуємо будинки…';
    try {
      const response=await fetch('/ukraine/addresses/'+operator.id,{
        method:'POST',headers:{'Content-Type':'application/json'},signal:request.signal,
        body:JSON.stringify({id:place.id,streetId:street.entries,houseId})
      });
      const data=await response.json();
      if (request!==addressRequest) return;
      if (!response.ok) {
        addressError(response.status===404 ? (houseId?'Підчергу не визначено':'Немає переліку будинків')
          : 'Не вдалося отримати дані. Спробуйте ще раз.',response.status===503);
        return;
      }
      if (!houseId) {
        remoteHouses=data.houses;
        el('house-options').replaceChildren(...remoteHouses.map(([,name])=>new Option(name,name)));
        house.disabled=false;
        updateRemoteAddress();
        if (!home.hidden && document.activeElement===el('street-search')) house.focus();
        return;
      }
      offerQueues(data.queues);
    } catch {
      if (request===addressRequest) addressError('Не вдалося отримати дані');
    } finally {
      if (request===addressRequest) {
        addressRequest=null;
        lookupButton.disabled=false;
        if (!retryAddress.hidden) lookupButton.hidden=true;
      }
    }
  }
  function offerQueues(queues) {
    if (!queues.length || !queues.every(q=>operator.queues.includes(q))) {
      el('address-result').textContent='Підчергу не визначено';
      return;
    }
    lookupButton.hidden=true;
    if (queues.length===1) { useQueue(queues[0]); return; }
    const result=el('address-result');
    result.replaceChildren('Можливі підчерги ');
    for (const queue of queues) {
      const option=makeNode('button','address-choice',queue);
      option.type='button';
      option.addEventListener('click',()=>useQueue(queue));
      result.append(option);
    }
  }
  lookupButton.addEventListener('click',()=>{
    const id=matchingHouse();
    if (!remoteAddress() || !id) return;
    const queues=remoteHouses.find(([key])=>key===id)?.[2];
    if (queues) offerQueues(queues);
    else requestAddress(id);
  });
`;
