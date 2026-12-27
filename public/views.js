import {icon,btn,row,field,submit,tabs,esc,money,date} from './ui.js';
import {cents,forecast,today} from './forecast.js';

const freq={day:'каждый день',week:'каждую неделю',month:'каждый месяц'};
const cash=(title,name,required=true)=>field(title,name,'0,00',`inputmode="decimal" maxlength="12" ${required?'required':''}`);
function targetRemainder(g,f){
  const last=g.target-g.balance-f.amount*(f.n-1);
  return last>0&&last<f.amount?`<br>Последний взнос — ${money(last)}`:'';
}
export function planText(g){
  const f=forecast(g);
  if(f.done) return '<b>Цель достигнута!</b>Можно выбрать новую мечту.';
  if(f.late) return `<b>Срок прошёл</b>Осталось ${money(f.left)}. Можно продолжать копить.`;
  if(f.once) return `<b>${money(f.amount)} до ${date(f.end)}</b>До выбранной даты осталось меньше одного периода.`;
  const last=targetRemainder(g,f);
  return `<b>${money(f.amount)} ${freq[g.frequency]}</b>Цель к ${date(f.end)} · взносов: ${f.n}${last}<small>Следующий взнос — ${date(f.next)}<br>Прогноз от сегодняшней даты.</small>`;
}
export function goalForm(){return `<form id="goal" class="stack">
  ${field('На что копишь?','name','Например, путешествие','maxlength="60" required')}
  <div class="rail">${['🎯','🏝️','📱','🚗','🏠','💻','🎁','🎧','💰'].map((v,i)=>btn('emoji',v,i?'':'active',v)).join('')}</div>
  <div class="pair">${cash('Цель, BYN','target')}${cash('Уже есть, BYN','initial',false)}</div>
  ${tabs('mode',[['amount','Задать взнос'],['deadline','Задать срок']],'amount')}
  <div class="pair">${cash('Взнос, BYN','amount')}<label hidden>К какой дате<input name="deadline" type="date" min="${today()}" disabled required></label><label>Периодичность<select name="frequency"><option value="month">Ежемесячно</option><option value="week">Еженедельно</option><option value="day">Ежедневно</option></select></label></div>
  <div id="forecast" class="hint" aria-live="polite">Заполни суммы, чтобы увидеть расчёт.</div>${submit('Создать копилку')}</form>`;}
export function readGoal(form){
  const data=Object.fromEntries(new FormData(form));
  const g={name:data.name,emoji:form.querySelector('.rail .active').dataset.id,target:cents(data.target),initial:cents(data.initial||0),amount:cents(data.amount||0),frequency:data.frequency,deadline:data.deadline||''};
  if(!g.target) throw Error('Цель должна быть больше нуля');
  if(!g.deadline&&!g.amount) throw Error('Укажи размер взноса или дату');
  forecast({...g,balance:g.initial});
  return g;
}
export const txForm=(g,add)=>`<form class="stack" id="${add?'deposit':'withdraw'}"><div class="hint"><b>${esc(g.name)}</b>В копилке ${money(g.balance)}</div>${cash('Сумма, BYN','amount')}<small>Запись в копилке не переводит деньги со счёта.</small>${submit(add?'Пополнить':'Снять')}</form>`;
export function home(s,g){
  const add=btn('goal',icon('plus',19)+' Новая цель','primary');
  if(!g)return `<h1>Мои копилки</h1><div class="empty"><img src="/pig.svg" alt=""><h2>На что будем копить?</h2><p>Назови цель и сумму, а мы рассчитаем, сколько откладывать и когда получится её достичь.</p>${btn('goal',icon('plus')+'Создать копилку','primary')}</div>`;
  const pct=Math.min(100,Math.floor(100*g.balance/g.target)),done=g.balance>=g.target;
  const r=g.reminder;
  let plan;
  try{plan=planText(g);}catch(e){plan=esc(e.message);}
  return `<div class="line"><h1>Мои копилки</h1>${add}</div>
  ${s.goals.length>1?`<div class="rail">${s.goals.map(x=>btn('select',`${esc(x.emoji)} ${esc(x.name)}`,x.id===g.id?'active':'',x.id)).join('')}</div>`:''}
  <section class="hero"><img src="/pig.svg" alt=""><h3>${esc(g.emoji)} ${esc(g.name)}</h3><div class="sum">${money(g.balance)}</div><p>из ${money(g.target)}</p>
  <div class="line"><strong>${done?'Цель достигнута!':'Осталось '+money(g.target-g.balance)}</strong><b>${pct}%</b></div><div class="track"><div style="width:${pct}%"></div></div>
  <div class="actions">${btn('deposit',icon('plus',19)+'Пополнить','primary')}${btn('withdraw',icon('minus',19)+'Снять','secondary','',g.balance?'':'disabled')}</div></section>
  <div class="pair info"><div class="card"><h3>План накоплений</h3><div>${plan}</div></div><div class="card">${row('reminder','bell','Напоминания',done?'На паузе: цель достигнута':r?`${r.mode==='count'?r.count+' раз в месяц':'Числа: '+r.days.join(', ')} · ${esc(r.time)}<br>${esc(r.zone)}`:'Настроить дни и время')}</div></div>
  <section class="card"><h3>История операций</h3><div>${history(s.transactions.filter(t=>t.goalId===g.id),s.goals,false,g.initial)}</div></section><div class="line">${btn('delete',icon('trash',16)+'Удалить копилку','muted')}</div>`;
}
export function history(list,goals,all=true,initial=0){
  const items=list.map(t=>`<div class="entry"><i>${icon(t.amount>0?'plus':'minus')}</i><span>${all?esc(goals.find(g=>g.id===t.goalId)?.name):t.amount>0?'Пополнение':'Снятие'}<small>${date(t.createdAt,true)}</small></span><strong class="${t.amount>0?'positive':''}">${t.amount>0?'+':''}${money(t.amount)}</strong></div>`).join('');
  return (items+(initial?`<div class="entry"><i>${icon('pig')}</i><span>Начальная сумма</span><strong>${money(initial)}</strong></div>`:''))||'<p>Здесь появятся пополнения и снятия.</p>';
}
export function analytics(s){
  if(!s.user.premium)return '<div class="card"><h3>Аналитика <span class="tag">Premium</span></h3><p>График и сводка по месяцам доступны с Premium. Его можно запросить в поддержке.</p></div>';
  const now=new Date(), months=Array.from({length:6},(_,i)=>{
    const d=new Date(now.getFullYear(),now.getMonth()-5+i,1);
    const list=s.transactions.filter(t=>today(new Date(t.createdAt)).slice(0,7)===today(d).slice(0,7));
    return {name:d.toLocaleString('ru',{month:'short'}),total:list.filter(t=>t.amount>0).reduce((a,b)=>a+b.amount,0),net:list.reduce((a,b)=>a+b.amount,0)};
  });
  const max=Math.max(...months.map(m=>m.total),1);
  return `<section class="card"><h3>Пополнения за полгода · BYN</h3><div class="chart">${months.map(m=>`<div><b>${money(m.total).split(' BYN')[0]}</b><span style="height:${m.total/max*67}%"></span><small>${m.name}</small></div>`).join('')}</div><div class="hint">За этот месяц с учётом снятий: <b>${money(months[5].net)}</b></div></section>`;
}
export function profile(u){return `<h1>Профиль</h1><div class="card profile"><span class="avatar">${esc(u.nick[0].toUpperCase())}</span><div><strong>${esc(u.nick)}</strong><small>${u.nick==='sanya'?'Владелец':u.admin?'Администратор':'Пользователь'}</small></div>${u.premium?'<span class="tag">Premium</span>':''}</div>
 <div class="card"><h3>Оформление</h3>${u.premium?tabs('theme',[['mint','Мята'],['lavender','Лаванда'],['peach','Персик']],u.theme):'<p>С Premium доступны дополнительные темы и аналитика накоплений. Статус выдаёт администратор.</p>'}</div>
 <div class="card">${u.admin?row('admin','shield','Админ-панель','Пользователи и обращения'):''}${row('notifications','bell','Уведомления','Подключить устройство и проверить доставку')}${row('install','download','Установить на iPhone')}${row('support','support','Поддержка')}${row('logout','logout','Выйти')}</div>`;}
const textArea=`<label>Сообщение<textarea placeholder="Напиши сообщение…" name="body" maxlength="4000" required></textarea></label>`;
export const newTicket=()=>`<form class="stack" id="ticket">${field('Тема','subject','Чем помочь?','required maxlength="150"')}${textArea}${submit('Отправить')}</form>`;
export const tickets=list=>`<div class="card">${list.map(t=>row('thread','support',`#${t.id} · ${esc(t.subject)}`,`${esc(t.nick)} · ${t.closed?'Закрыто':'Открыто'} · сообщений: ${t.messages.length}`,t.id)).join('')||'<p>Обращений пока нет.</p>'}</div>`;
export function thread(t,nick){return `<div class="stack"><h3>${esc(t.subject)}</h3>${t.messages.map(m=>`<div class="message ${m.nick===nick?'mine':''}"><small>${esc(m.nick)}${m.admin?' · Поддержка':''} · ${date(m.createdAt,true)}</small>${esc(m.body)}</div>`).join('')}${t.closed?'<p>Обращение закрыто</p>':`<form id="reply" data-id="${t.id}" class="stack">${textArea}${submit('Ответить')}${btn('closeTicket','Закрыть обращение','secondary',t.id)}</form>`}</div>`;}
export const users=list=>list.map(u=>`<div class="entry manage"><span>${esc(u.nick)}<small>${u.nick==='sanya'?'Владелец':u.admin?'Администратор':'Пользователь'}${u.premium?' · Premium':''}</small></span>${u.nick==='sanya'?'':`<div class="actions">${['premium','admin'].map(role=>btn(role,(u[role]?'− ':'+ ')+(role==='admin'?'Админ':'Premium'),u[role]?'active':'secondary',u.id)).join('')}</div>`}</div>`).join('')||'<p>Никого не нашли</p>';
export function adminPanel(a,tab,query){return `<div class="line"><h1>Админ-панель</h1>${btn('refresh',icon('refresh'),'plain','','aria-label="Обновить"')}</div>${tabs('adminTab',[['users','Пользователи'],['tickets','Обращения']],tab)}${tab==='tickets'?tickets(a.tickets):`<div class="card stack"><input id="search" placeholder="Поиск по никнейму" aria-label="Поиск по никнейму" value="${esc(query)}"><div id="users">${users(a.users.filter(u=>u.nick.toLowerCase().includes(query.toLowerCase())))}</div></div>`}`;}
