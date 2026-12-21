import { kyivClock, FRESH_FOR_MS } from './kyiv-clock.mjs';

// A mirror may keep an old payload after a failed scrape or serve a cached
// response. Neither timestamp can extend the life of the other.
export function copyTime(copy,id,region,at) {
  const status=copy?.lastUpdateStatus;
  if (copy?.regionId!==id || copy.regionAffiliation!==region ||
      copy.meta?.schemaVersion!=='1.0.0' || status?.ok!==true ||
      status.status!=='parsed' || status.code!==200) return null;
  const today=kyivClock(at).date;
  for (const stamp of [status.at,copy.lastUpdated]) {
    if (typeof stamp!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp)) return null;
    const instant=new Date(stamp);
    if (!Number.isFinite(+instant) || instant.toISOString()!==stamp || instant>at ||
        at-instant>=FRESH_FOR_MS || kyivClock(instant).date!==today) return null;
  }
  return status.at<copy.lastUpdated ? status.at : copy.lastUpdated;
}
