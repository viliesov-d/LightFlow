// The six standard groups each have two subqueues. Other networks define their own lists.
export const QUEUES=Object.freeze(Array.from({length:12},(_,i)=>Math.floor(i/2)+1+'.'+(i%2+1)));
