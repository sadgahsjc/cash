import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forecast,cents} from '../public/forecast.js';
import {monthDays,localTime} from '../src/savings.js';
import {planText,home,profile,adminPanel,thread,analytics} from '../public/views.js';

const g={id:1,name:'Цель',emoji:'🎯',target:250000,initial:9000,balance:9000,frequency:'month',amount:14000,deadline:''};
test('Копейки: без дробных ошибок, поддержка запятой и точки',()=>{
  assert.equal(cents('59,09'),5909);assert.equal(cents('1.1'),110);assert.equal(cents('0,01'),1);
  for(const invalid of ['1.569','-1','00a','1e6',''])assert.throws(()=>cents(invalid));
});
test('Прогноз и пересчёт при взносе и снятии',()=>{
  const initial=forecast(g,'2026-12-27');
  assert.equal(initial.n,18);assert.equal(initial.end,Date.parse('2028-06-27'));
  assert.match(planText(g),/Последний взнос — 30 BYN/);
  assert.equal(forecast({...g,balance:23000}).n,17);
  assert.equal(forecast({...g,balance:0}).n,18);
  assert.ok(forecast({...g,balance:250000}).done);
});
test('План по дате, округление вверх и пограничная дата',()=>{
  const byDate={...g,target:10000,balance:0,amount:0,deadline:'2028-03-31'};
  assert.equal(forecast(byDate,'2027-12-31').amount,3334);
  assert.equal(forecast(byDate,'2028-03-25').once,true);
  assert.equal(forecast(byDate,'2028-04-01').late,true);
  assert.equal(forecast({...byDate,frequency:'week'},'2028-03-17').n,2);
  assert.equal(forecast({...byDate,frequency:'day'},'2028-03-17').n,14);
});
test('Переход с 31 января через високосный февраль',()=>{
  const f=forecast({...g,target:200,amount:100,balance:0},'2028-01-31');
  assert.equal(f.next,Date.parse('2028-02-29'));assert.equal(f.end,Date.parse('2028-03-31'));
});
test('Расписание, короткие месяцы и время Минска',()=>{
  assert.deepEqual(monthDays(2027,2,'days',[15,30,31],1),[15,28]);
  assert.deepEqual(monthDays(2028,2,'count',[],2),[1,15]);
  assert.equal(monthDays(2028,2,'count',[],31).length,29);
  assert.deepEqual(localTime(new Date('2026-12-31T21:00Z'),'Europe/Minsk'),{date:'2027-01-01',time:'00:00'});
});
test('Экраны ролей, копилок и переписки',()=>{
  const user={nick:'sanya',admin:true,premium:true,theme:'mint'};
  const state={user,goals:[g],transactions:[]};
  assert.match(home(state,g),/Осталось/);assert.match(profile(user),/Админ-панель/);
  assert.match(adminPanel({users:[user,{nick:'Alex',id:2}]},'users','Alex'),/Premium/);
  assert.match(analytics(state),/Пополнения за полгода/);
  assert.match(thread({subject:'Тема',messages:[{body:'<тест>',nick:'Alex',createdAt:new Date()}]},'Alex'),/&lt;тест&gt;/);
});
