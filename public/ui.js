const paths={
  pig:'M5 8 3 4q4 0 6 2a12 12 0 0 1 9 3l2 1h2v5h-2l-2 3v2h-3v-2H9v2H6v-3a7 7 0 0 1-2-8L5 8M3.5 11Q1 11 1 9m14 2h.1M9 9h3',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4.5 21v-1.5A5.5 5.5 0 0 1 10 14h4a5.5 5.5 0 0 1 5.5 5.5V21',
  lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2',
  eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hide:'M3 3l18 18M9 5.5Q17 3 22 12l-2.5 3.5M6 6.8 2 12s5 10 15 6',
  arrow:'M4 12h16m-6-6 6 6-6 6',shield:'M12 2q4 3 8 3v6q0 7-8 11-8-4-8-11V5q4 0 8-3ZM8.5 11.5l2.5 2.5 4.5-4.5',
  plus:'M12 5v14M5 12h14', close:'m6 6 12 12M6 18 18 6',next:'m10 6 6 6-6 6',
  minus:'M5 12h14',bell:'M5 16q-1 0 0-2 1-1 1-5a6 6 0 0 1 12 0q0 4 1 5 1 2 0 2H5Zm5 4q2 2 4 0',
  history:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v5l3 2',chart:'M4 20v-7m8 7V4m8 16V8',
  support:'M3 16v-5a9 9 0 0 1 18 0v5q0 5-6 5h-3M3 12h4v6H5q-2 0-2-2m18-4h-4v6h3',
  logout:'M10 3H5Q3 3 3 5v14q0 2 2 2h5m-1-9h12l-5 5m5-5-5-5',
  crown:'m3 6 5 5 4-7 4 7 5-5-2 11H5ZM6 20h12',
  download:'M12 16V3m-5 8 5 5 5-5M3 16v3q0 2 2 2h14q2 0 2-2v-3',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  check:'M4 13l5 5L20 6',calendar:'M3 6h18v15H3ZM7 3v5m10-5v5M3 11h18',
  refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6'
};
export const icon=(name,size=21)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
export const brand=`<div class="brand"><span>${icon('pig',27)}</span><div>sancho<b>cash</b></div></div>`;
export const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money=n=>(n/100).toLocaleString('ru-RU',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})+' BYN';
export const date=(n,time=false)=>new Date(n).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{timeZone:'UTC'})});
export const btn=(action,text,cls='secondary',id='',extra='')=>`<button type="button" class="${cls}" data-act="${action}" data-id="${id}" ${extra}>${text}</button>`;
export const submit=text=>`<button class="primary full" type="submit">${text}</button>`;
export const row=(action,symbol,title,sub='',id='')=>btn(action,`<i>${icon(symbol)}</i><span>${title}${sub?`<small>${sub}</small>`:''}</span>${icon('next',18)}`,'row',id);
export const field=(title,name,placeholder='',attr='',type='text')=>`<label>${title}<input type="${type}" name="${name}" placeholder="${placeholder}" ${attr}></label>`;
export const tabs=(action,items,active)=>`<div class="tabs">${items.map(([id,label])=>btn(action,label,id===active?'active':'',id,`aria-pressed="${id===active}"`)).join('')}</div>`;
const slides=[['Копи на <em>мечту</em>','Твоя личная копилка в белорусских рублях'],['Планируй <em>взносы</em>','Узнай, когда получится накопить нужную сумму'],['Помни о <em>цели</em>','Настрой напоминания на удобные дни']];
export function slide(n){return `<h2>${slides[n][0]}</h2><p>${slides[n][1]}</p><div class="dots">${slides.map((_,i)=>btn('slide','',i===n?'on':'',i,`aria-label="Подсказка ${i+1}"`)).join('')}</div>`;}
export function auth(register){
  return `<section class="auth"><div class="art">${brand}<img src="/pig.svg" alt="Мятная копилка и золотые монеты"><div id="caption">${slide(0)}</div></div>
  <div class="access"><form id="${register?'register':'login'}"><h1>${register?'Создай аккаунт':'С возвращением!'}</h1>
  ${tabs('auth',[['login','Вход'],['register','Регистрация']],register?'register':'login')}
  <label for="nick">Никнейм</label><div class="input">${icon('user')}<input id="nick" name="nick" required minlength="3" maxlength="24" placeholder="${register?'Придумай':'Введи'} никнейм" autocapitalize="none" spellcheck="false" autocorrect="off" autocomplete="username"></div>
  <label for="password">Пароль</label><div class="input">${icon('lock')}<input type="password" name="password" id="password" required minlength="8" maxlength="128" autocomplete="${register?'new':'current'}-password" placeholder="${register?'Минимум 8 символов':'Введи пароль'}">${btn('eye',icon('eye'),'plain','','aria-label="Показать пароль"')}</div>
  ${register?'<small>Запомни пароль: для восстановления нет почты или телефона.</small>':''}
  ${submit((register?'Зарегистрироваться':'Войти')+icon('arrow'))}
  <div class="trust">${icon('shield',18)} Без почты и номера телефона</div></form></div></section>`;
}
