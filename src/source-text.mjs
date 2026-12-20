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
