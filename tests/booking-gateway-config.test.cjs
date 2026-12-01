const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function config(path) {
  const sandbox={window:{}};
  vm.runInNewContext(fs.readFileSync(path,'utf8'),sandbox);
  return sandbox.window.HADER_SUPABASE_CONFIG;
}
test('Django is configured only on the staging development build',()=>{
  const staging=config('balsam-demo/assets/js/supabase-config.js');
  const production=config('assets/js/supabase-config.js');
  assert.equal(staging.url,'https://sfaatbfiwwbvobpvhwxo.supabase.co');
  assert.equal(staging.bookingApiUrl,'https://iivestro.pythonanywhere.com/');
  assert.equal(production.url,'https://oejkeqlqkwdfropylxsv.supabase.co');
  assert.equal(production.bookingApiUrl,undefined);
});
