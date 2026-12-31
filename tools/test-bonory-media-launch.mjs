// Run from the repository root: node tools/test-bonory-media-launch.mjs
// Isolates the actual widget's launcher block, without Windows or a WebView.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const path = process.argv[2] || 'android/app/src/main/assets/www/widgets/basic.js';
const sourceText = readFileSync(path, 'utf8');
const start = sourceText.indexOf('    const launchIds = Array.isArray(o.launchIds)');
const stop = sourceText.indexOf('    // Several players on the computer', start);
assert.ok(start >= 0 && stop > start);
const block = sourceText.slice(start, stop);
class MockEl {
  value = ''; options = []; hidden = false; disabled = false; events = {};
  setAttribute() {}
  replaceChildren(...options) { this.options = options; }
  addEventListener(name, fn) { this.events[name] = fn; }
}
function setup({ ids = ['yamusic'], online = true, responses = [], shortcuts = [{id:'yamusic',label:'Я.Музыка'},{id:'shutdown',label:'Shutdown'}] } = {}) {
  const calls = [], notices = [], states = [], mediaBtns = [{ disabled:false }];
  const deps = {
    o:{launchIds:ids}, cfg:{shortcuts}, source:'pc', widgetKey:'home/media', online, PREVIEW:false, mediaBtns,
    h:() => new MockEl(), q:() => ({ prepend(){} }), tp:x=>x, haptic(){}, setMediaChoice(){}, 
    api:async (url,method) => { calls.push([url,method]); const next = responses.shift(); if (next instanceof Error) throw next; return next; },
    setMediaState:m=>states.push(m), invalidateDeckState(){}, emit(){}, toast:m=>notices.push(m), setTimeout:f=>f(),
  };
  const make = new Function(...Object.keys(deps), block + '\nreturn { launchPicker, refreshLauncher, destroy:()=>{mediaDestroyed=true;} };');
  return {...make(...Object.values(deps)), calls, notices, states, mediaBtns};
}
const missing = Object.assign(new Error('unavailable'),{status:400});
const linked = {ok:true,media:{app:'Yandex Music',playing:true}};
let m = setup({responses:[{},missing,linked]});
assert.deepEqual(m.launchPicker.options.map(x=>x.value),['','yamusic']);
m.launchPicker.value='yamusic';
await m.launchPicker.events.change();
assert.deepEqual(m.calls,[['/run/yamusic','POST'],['/media/select?shortcut=yamusic','POST'],['/media/select?shortcut=yamusic','POST']]);
assert.deepEqual(m.states,[linked.media]);assert.equal(m.launchPicker.disabled,false);
m = setup();
m.launchPicker.value='shutdown';
await m.launchPicker.events.change();
assert.equal(m.calls.length,0);
m = setup({online:false});
m.launchPicker.value='yamusic';
await m.launchPicker.events.change();
assert.equal(m.calls.length,0);
m = setup({responses:[Object.assign(new Error('refused'),{status:403})]});
m.launchPicker.value='yamusic';
await m.launchPicker.events.change();
assert.equal(m.calls.length,1);assert.equal(m.states.length,0);assert.equal(m.notices.length,1);
m = setup({responses:[{},Object.assign(new Error('unsupported'),{status:404})]});
m.launchPicker.value='yamusic';
await m.launchPicker.events.change();
assert.equal(m.calls.length,2);assert.equal(m.states.length,0);assert.equal(m.notices.length,1);
m = setup({ids:[]});
assert.equal(m.launchPicker.hidden,true);
console.log('PASS: selected shortcut only, bounded session retry, successful handoff, offline and failures.');
