export function classifySyncError(error) {
  const message=String(error??'').toLowerCase();
  if (error?.name==='TimeoutError' || /\b(?:etimedout|timeout|timed out)\b/.test(message)) return 'source_timeout';
  if (/http\s*(?:401|403|408|429|5\d\d)/.test(message)) return 'source_http_error';
  if (/fetch|network|connect/.test(message)) return 'source_network_error';
  if (message.includes('no timetable')) return 'source_index_unrecognized';
  return 'sync_failed';
}

export async function readText(response,limit=2*1024*1024,encoding='utf-8') {
  if (!response.ok || !response.body) throw Error('HTTP '+response.status);
  const reader=response.body.getReader(), decoder=new TextDecoder(encoding);
  let text='',size=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return text+decoder.decode();
    if ((size+=value.length)>limit) {
      await reader.cancel();
      throw Error('Unexpected response size');
    }
    text+=decoder.decode(value,{stream:true});
  }
}
