// All money is integer BYN cents. Dates use calendar days, never elapsed local hours.
export function monthDays(year, month, mode, days, count) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (mode === 'count') {
    const n = Math.min(last, count);
    return Array.from({length:n}, (_, i) => 1 + Math.floor(i * last / n));
  }
  return [...new Set(days.map(day => Math.min(day, last)))].sort((a,b)=>a-b);
}

export function localTime(date, zone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(date);
  const {year,month,day,hour,minute} = Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return {date:`${year}-${month}-${day}`,time:`${hour}:${minute}`};
}
