import {OFFICIAL_TELEGRAM,parseTelegramChannel,newestTelegramForDate} from './telegram.mjs';

import {
  SOURCE_BASE,
  QUEUE,
  parseMediaIndex,
  newestPublicationForDate,
  parseArticle
} from './cherkasy.mjs';

export const isCherkasyArticle=url=>/^https:\/\/(?:www\.)?cherkasyoblenergo\.com\/media\/[a-z0-9-]+$/i.test(url);

async function fetchText(fetcher,url) {
  const response=await fetcher(url,{headers:{Accept:'text/html; charset=utf-8'}});
  if (!response.ok) throw new Error('HTTP '+response.status);
  // Only small official HTML documents are needed, including when the server omits Content-Length.
  if (!response.body) return response.text();
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let size=0, text='';
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return text+decoder.decode();
    size+=value.length;
    if (size>2*1024*1024) {
      await reader.cancel();
      throw new Error('Upstream document too large');
    }
    text+=decoder.decode(value,{stream:true});
  }
}

// One index, at most two articles and one fallback for all queues and both days.
export async function collectCherkasy({at,fetcher,dates,queues}) {
  let index=[], mediaError=null;
  try{
    index=parseMediaIndex(await fetchText(fetcher,SOURCE_BASE+'/media'));
  }catch(error){
    mediaError=error;
    console.error('LightFlow media index unavailable:',String(error));
  }
  let telegramRequest=null;
  async function telegramPosts(queue){
    if(!telegramRequest){
      telegramRequest=fetchText(fetcher,OFFICIAL_TELEGRAM).catch(error=>{
        console.error('LightFlow official Telegram fallback unavailable:',String(error));
        return '';
      });
    }
    return parseTelegramChannel(await telegramRequest,{at,queue});
  }
  const records=[];
  for (const date of dates) {
    const latest=newestPublicationForDate(index,date);
    let html=null;
    if (latest && isCherkasyArticle(latest.url)) {
      try { html=await fetchText(fetcher,latest.url); }
      catch (error) { console.error('LightFlow official article unavailable:',String(error)); }
    }
    for (const queue of queues) {
      let selected;
      if (html!==null) {
        try { selected={...parseArticle(html,latest,queue),sourceKind:'official_media'}; }
        catch (error) {
          if (queue===QUEUE) console.error('LightFlow official article invalid:',latest.url,String(error));
        }
      }
      if (!selected) {
        const post=newestTelegramForDate(await telegramPosts(queue),date);
        if (post && (!latest || post.publishedAtLocal>=latest.publishedAt)) selected=post;
      }
      const base={operator:'cherkasy',date,queue};
      if (selected) records.push({...selected,...base,kind:'schedule'});
      else if (latest) records.push({...base,kind:'unknown',sourceUrl:latest.url,sourceKind:'official_media',
        publishedAtLocal:latest.publishedAt,reason:html===null?'article_unavailable':'new_revision_not_verified'});
      else if (mediaError) records.push({...base,kind:'unknown',reason:'source_unavailable',error:mediaError});
    }
  }
  return records;
}
