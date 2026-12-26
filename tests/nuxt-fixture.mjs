export function payload(data) {
  const pool=[];
  function pack(value) {
    const i=pool.length;
    pool.push(null);
    pool[i]=Array.isArray(value) ? value.map(pack)
      : value && typeof value==='object' ? Object.fromEntries(Object.entries(value).map(([k,v])=>[k,pack(v)]))
      : value;
    return i;
  }
  pack({data:['ShallowReactive',{['out-'+data.slug]:data}]});
  pool[pool[0].data][0]='ShallowReactive';
  return JSON.stringify(pool);
}
