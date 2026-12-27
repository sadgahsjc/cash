import {auth,slide,icon,brand,btn,esc,tabs,submit} from './ui.js';
import {cents} from './forecast.js';
import {home,history,analytics,profile,goalForm,readGoal,planText,txForm,newTicket,tickets,thread,users,adminPanel} from './views.js';

const app=document.querySelector('#app'), dialog=document.querySelector('dialog'), toast=document.querySelector('#toast');
let state={user:null}, admin=null, page='home', active, register=false, adminTab='users', query='', timer;
let reminderMode='count', pickedDays=new Set();
const goal=()=>state.goals?.find(g=>g.id===active)||state.goals?.[0];
async function api(path,data){
  let response;
  try{response=await fetch('/api/'+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}catch{throw Error('Нет соединения с sanchocash. Попробуй ещё раз.');}
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw Error(result.error||'Сервер недоступен');
  return result;
}
function message(text){clearTimeout(timer);toast.textContent=text;timer=setTimeout(()=>toast.textContent='',4500);}
function fail(error){
  if(dialog.open){
    let box=dialog.querySelector('.error');
    if(!box){box=document.createElement('p');box.className='error';box.setAttribute('role','alert');dialog.append(box);}
    box.textContent=error.message;
  }else message(error.message);
}
function sheet(title,html){
  dialog.innerHTML=`<div class="line"><h2 id="sheet-title">${title}</h2>${btn('dismiss',icon('close'),'plain','','aria-label="Закрыть"')}</div>${html}`;
  dialog.setAttribute('aria-labelledby','sheet-title');
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
const links=[['home','pig','Копилки'],['activity','chart','Статистика'],['support','support','Поддержка'],['profile','user','Профиль']];
function render(){
  const u=state.user;
  document.body.classList.toggle('guest',!u);
  document.body.dataset.theme=u?.theme||'mint';
  if(!u){app.innerHTML=auth(register);return;}
  if(page==='admin'&&(!u.admin||!admin))page='profile';
  const pages={home:()=>home(state,goal()),activity:()=>`<h1>Статистика</h1>${analytics(state)}<div class="card"><h3>Все операции</h3><div>${history(state.transactions,state.goals)}</div></div>`,support:()=>`<div class="line"><h1>Поддержка</h1>${btn('ticket',icon('plus',19)+' Новое обращение','primary')}</div>${tickets(state.tickets)}`,profile:()=>profile(u),admin:()=>adminPanel(admin,adminTab,query)};
  app.innerHTML=`<div class="shell"><header class="bar">${brand}${btn('profile',esc(u.nick[0].toUpperCase()),'avatar','','aria-label="Открыть профиль"')}</header>${pages[page]()}<nav aria-label="Навигация">${links.map(([p,i,n])=>btn(p,icon(i)+n,(page===p||(p==='profile'&&page==='admin'))?'active':'','','aria-current="'+(page===p?'page':'false')+'"')).join('')}</nav></div>`;
}
async function sync(){
  state=await api('state');
  if(page==='admin')admin=state.user?.admin?await api('admin'):null;
  if(!state.user){page='home';active=undefined;admin=null;}
  render();
}
function go(next){page=next;render();window.scrollTo(0,0);}
function reminderForm(g){
  const r=g.reminder;
  reminderMode=r?.mode||'count';pickedDays=new Set(r?.days?.length?r.days:[1,15]);
  const zone=r?.zone||Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Minsk';
  sheet('Напоминания',`<form id="reminder" class="stack"><p>${esc(g.emoji)} ${esc(g.name)}. Выбери удобные дни и время.</p>${tabs('reminderMode',[['count','Раз в месяц'],['days','По датам']],reminderMode)}
    <label id="count" ${reminderMode==='days'?'hidden':''}>Сколько раз в месяц<input type="number" name="count" min="1" max="31" value="${r?.count||2}" required></label>
    <div id="days" ${reminderMode==='count'?'hidden':''}><div class="days">${Array.from({length:31},(_,i)=>btn('day',i+1,pickedDays.has(i+1)?'active':'',i+1,`aria-pressed="${pickedDays.has(i+1)}"`)).join('')}</div><small>В коротком месяце лишние даты переносятся на последний день.</small></div>
    <label>Время<input type="time" name="time" value="${esc(r?.time||'19:00')}" required></label><small>Часовой пояс: ${esc(zone)}</small><input type="hidden" name="zone" value="${esc(zone)}">
    ${submit('Сохранить расписание')}${btn('push',icon('bell',19)+' Включить уведомления','secondary')}${r?btn('disableReminder','Удалить расписание','secondary'):''}</form>`);
}
function registration(){
  if(!window.isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)) throw Error('Уведомления на iPhone доступны из приложения на экране «Домой» (iOS 16.4+) и только по HTTPS.');
  return navigator.serviceWorker.register('/sw.js');
}
async function push(){
  const task=registration();
  task.catch(()=>{});
  if(await Notification.requestPermission()!=='granted')throw Error('Разреши уведомления для sanchocash в настройках устройства.');
  const worker=await task;
  if(!worker.active)await navigator.serviceWorker.ready;
  let subscription=await worker.pushManager.getSubscription();
  if(!subscription){
    const key=state.vapidKey.replace(/-/g,'+').replace(/_/g,'/');
    const raw=atob(key.padEnd(Math.ceil(key.length/4)*4,'='));
    subscription=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(raw,c=>c.charCodeAt(0))});
  }
  await api('subscribe',subscription.toJSON());
  return 'Уведомления включены на этом устройстве';
}
const currentTickets=()=>page==='admin'?admin.tickets:state.tickets;
function openThread(id){const t=currentTickets().find(x=>x.id===id);if(t)sheet(`Обращение №${id}`,thread(t,state.user.nick));}
function forecastUpdate(form){
  const output=form.querySelector('#forecast');
  if(!form.elements.target.value){output.textContent='Заполни суммы, чтобы увидеть расчёт.';return;}
  try{const g=readGoal(form);output.innerHTML=planText({...g,balance:g.initial});}
  catch(e){output.textContent=e.message;}
}
function switchMode(buttons,chosen){
  for(const b of buttons){b.classList.toggle('active',b.dataset.id===chosen);b.setAttribute('aria-pressed',String(b.dataset.id===chosen));}
}
const actions={
  auth:id=>{register=id==='register';render();},slide:id=>{document.querySelector('#caption').innerHTML=slide(Number(id));},
  eye:(_,b)=>{const p=document.querySelector('#password');p.type=p.type==='password'?'text':'password';b.innerHTML=icon(p.type==='text'?'hide':'eye');b.setAttribute('aria-label',p.type==='text'?'Скрыть пароль':'Показать пароль');},
  dismiss:()=>dialog.close(),home:()=>go('home'),activity:()=>go('activity'),support:async()=>{await sync();if(state.user)go('support');},profile:async()=>{await sync();if(state.user)go('profile');},
  select:id=>{active=Number(id);render();},goal:()=>sheet('Новая цель',goalForm()),
  mode:(id,b)=>{const form=b.form;switchMode(b.parentElement.children,id);for(const k of ['amount','deadline']){const input=form.elements[k];input.disabled=k!==id;input.parentElement.hidden=input.disabled;}forecastUpdate(form);},
  emoji:(id,b)=>{for(const x of b.parentElement.children)x.classList.toggle('active',x.dataset.id===id);},
  deposit:()=>sheet('Пополнить копилку',txForm(goal(),true)),withdraw:()=>sheet('Снять из копилки',txForm(goal(),false)),
  delete:()=>sheet('Удалить копилку?',`<div class="stack"><p>Цель «${esc(goal().name)}», её история и напоминания будут удалены. Это действие нельзя отменить.</p>${btn('deleteYes','Удалить','danger')}${btn('dismiss','Отмена','secondary')}</div>`),
  deleteYes:async()=>{await api('delete-goal',{id:goal().id});dialog.close();await sync();return 'Копилка удалена';},
  reminder:()=>reminderForm(goal()),reminderMode:(id,b)=>{reminderMode=id;switchMode(b.parentElement.children,id);dialog.querySelector('#days').hidden=id!=='days';dialog.querySelector('#count').hidden=id!=='count';},
  day:(id,b)=>{const n=Number(id);if(pickedDays.has(n))pickedDays.delete(n);else pickedDays.add(n);b.classList.toggle('active',pickedDays.has(n));b.setAttribute('aria-pressed',String(pickedDays.has(n)));},
  disableReminder:async()=>{await api('reminder',{goalId:goal().id,reminder:null});dialog.close();await sync();return 'Расписание удалено';},
  push,test:async()=>{await api('test-push',{});return 'Тестовое уведомление отправлено';},
  notifications:()=>sheet('Уведомления',`<div class="stack"><p>Подключи это устройство, чтобы получать напоминания, даже когда приложение закрыто. Расписание настраивается в каждой копилке.</p>${btn('push','Включить уведомления','primary')}${btn('test','Проверить доставку','secondary')}</div>`),
  install:()=>sheet('Установка на iPhone',`<div class="stack"><p>1. Открой адрес sanchocash в Safari.<br>2. Нажми «Поделиться» → «На экран Домой».<br>3. Запусти приложение с иконки и включи уведомления в профиле.</p><div class="hint">Ссылка должна быть доступна на iPhone по HTTPS. Для уведомлений нужна iOS 16.4 или новее.</div></div>`),
  logout:async()=>{await api('logout',{});register=false;await sync();},
  theme:async theme=>{await api('theme',{theme});await sync();},
  admin:async()=>{admin=await api('admin');go('admin');},adminTab:id=>{adminTab=id;render();},
  refresh:async()=>{await sync();return 'Список обновлён';},
  adminConfirm:(id)=>changeRole('admin',Number(id)),premium:id=>changeRole('premium',Number(id)),
  roleYes:async(role,b)=>{await api('role',{role,id:Number(b.dataset.user),value:b.dataset.value==='true'});dialog.close();await sync();return 'Права обновлены';},
  ticket:()=>sheet('Новое обращение',newTicket()),thread:id=>openThread(Number(id)),
  closeTicket:async id=>{await api('close',{id:Number(id)});await sync();openThread(Number(id));return 'Обращение закрыто';}
};
function changeRole(role,id){
  const u=admin.users.find(v=>v.id===id),value=!u[role];
  const label=role==='admin'?'права администратора':'Premium';
  sheet('Изменить права?',`<div class="stack"><p>${value?'Выдать':'Отозвать'} ${label} у <b>${esc(u.nick)}</b>?</p>${btn('roleYes','Подтвердить','primary',role,`data-user="${id}" data-value="${value}"`)}${btn('dismiss','Отмена','secondary')}</div>`);
}
let locked=false;
async function run(handler,button){
  if(locked)return;
  locked=true;
  if(button)button.disabled=true;
  try{
    dialog.querySelector('.error')?.remove();
    const text=await handler();
    if(text && typeof text==='string')message(text);
  }catch(e){fail(e);}
  finally{locked=false;if(button)button.disabled=false;}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b||b.disabled)return;
  const {act,id}=b.dataset;
  if(act==='admin'&&id){run(()=>actions.adminConfirm(id),b);return;}
  if(actions[act])run(()=>actions[act](id,b),b);
});
document.addEventListener('input',e=>{
  if(e.target.id==='search'){
    query=e.target.value;document.querySelector('#users').innerHTML=users(admin.users.filter(u=>u.nick.toLowerCase().includes(query.toLowerCase())));
  }
  if(e.target.form?.id==='goal')forecastUpdate(e.target.form);
});
document.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target,data=Object.fromEntries(new FormData(form));
  run(async()=>{
    switch(form.id){
      case 'register':case 'login':await api(form.id,data);await sync();return;
      case 'goal':active=(await api('goal',readGoal(form))).id;break;
      case 'deposit':case 'withdraw':{
        const amount=cents(data.amount);if(!amount)throw Error('Укажи сумму больше нуля');
        await api('transaction',{goalId:goal().id,amount:form.id==='withdraw'?-amount:amount});break;
      }
      case 'reminder':{
        if(reminderMode==='days'&&!pickedDays.size)throw Error('Выбери хотя бы один день');
        await api('reminder',{goalId:goal().id,reminder:{mode:reminderMode,days:[...pickedDays].sort((a,b)=>a-b),count:Number(data.count),time:data.time,zone:data.zone}});break;
      }
      case 'ticket':{const {id}=await api('ticket',data);await sync();openThread(id);return 'Обращение отправлено';}
      case 'reply':{const id=Number(form.dataset.id);await api('reply',{id,...data});await sync();openThread(id);return 'Ответ отправлен';}
      default:return;
    }
    dialog.close();await sync();return 'Сохранено';
  },e.submitter);
});
sync().catch(e=>{render();message(e.message);});
if(window.isSecureContext&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
