const day = 86400000;
export function cents(input) {
  const text=String(input).trim().replace(',','.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) throw Error('Укажи сумму в BYN, например 25,50');
  const [rub,kopecks='']=text.split('.');
  return Number(rub)*100+Number(kopecks.padEnd(2,'0'));
}
export function today(date=new Date()){
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
function advance(base,frequency,n){
  if(frequency!=='month') return base+n*(frequency==='week'?7:1)*day;
  const date=new Date(base), m=date.getUTCMonth()+n, y=date.getUTCFullYear();
  return Math.min(Date.UTC(y,m,date.getUTCDate()),Date.UTC(y,m+1,0));
}
// First payment is one full period from today. A short month does not shift later payments.
export function forecast({target,balance,frequency,amount,deadline},start=today()){
  const left=target-balance;
  if(left<=0) return {done:true};
  const base=Date.parse(start), next=advance(base,frequency,1);
  if(deadline){
    const end=Date.parse(deadline);
    if(!Number.isFinite(end)||end<base) return {late:true,left};
    if(next>end) return {amount:left,end,once:true};
    let n;
    if(frequency==='month'){
      const a=new Date(base), b=new Date(end);
      n=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth();
      if(advance(base,frequency,n)>end) n--;
    }else n=Math.floor((end-base)/(frequency==='week'?7:1)/day);
    return {amount:Math.ceil(left/n),end,next,n};
  }
  if(!amount) throw Error('Взнос должен быть больше нуля');
  const n=Math.ceil(left/amount),end=advance(base,frequency,n);
  if(!Number.isFinite(end)||end>Date.UTC(9999,11,31)) throw Error('Увеличь размер взноса для расчёта срока');
  return {amount:Math.min(left,amount),end,next,n};
}
