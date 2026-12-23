const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {monitorDrivers,scanCommand,installCommand}=require('./windows-driver.cjs');
test('only hardware keys are accepted as PowerShell inputs',()=>{
  for(const key of ["a';exit",'COM1','1234:12345','1234:abcd;','USB\\VID_1234']){
    assert.throws(()=>scanCommand([key]));
    assert.throws(()=>installCommand(key));
  }
  const command=installCommand('2dae:1058');
  const encoded=command.match(/EncodedCommand ([a-zA-Z0-9+/=]+)/)[1];
  assert.match(Buffer.from(encoded,'base64').toString('utf16le'),/Install-ControllerDriver '2dae:1058'/);
  assert.ok(command.length<32000);
});
for (const approved of [true,false]){
 test('USB arrival, approval '+approved+', reconnect and close',async t=>{
  const win=new EventEmitter();
  let hook;
  win.hookWindowMessage=(id,cb)=>{assert.equal(id,0x219);hook=cb};
  t.after(()=>win.emit('closed'));
  let result='unknown', prompts=0, installs=0;
  const dialog={showMessageBox:async(w,options)=>{
    if(options.buttons)prompts++;
    return {response:approved?1:0};
  }};
  const check=monitorDrivers(win,dialog,['2dae:1058'],async command=>{
    if(command.includes('-Verb RunAs')){installs++;return '0'}
    return result;
  });
  await check();
  assert.equal(prompts,0);
  hook();
  result='2dae:1058';
  await check();
  await check();
  assert.equal(prompts,1);
  assert.equal(installs,Number(approved));
  result='';
  await check();
  result='2dae:1058';
  await check();
  assert.equal(prompts,2);
  assert.equal(installs,2*Number(approved));
  win.emit('closed');
  await check();
  assert.equal(prompts,2);
 });
}
