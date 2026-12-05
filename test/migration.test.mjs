import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {Game} from '../src/game.mjs';

test('failed legacy-save migration leaves the original SQLite world and player recoverable',()=>{
  const dir=mkdtempSync(join(tmpdir(),'cart-migration-failure-'));
  let store;
  try{
    const file=join(dir,'cart.sqlite'),config={cooldownMs:5000,useUserGuid:false};
    store=new Store(file);
    const prior=new Game(store,config,{now:()=>100000});
    for(let i=0;i<6;i++)prior.nextLevel();
    const legacy=structuredClone(prior.world);delete legacy.schemaVersion;
    legacy.falls=3;legacy.battery={started:true,remainingMs:123456};legacy.goose.used=true;
    const player={key:'name:keeper',name:'Keeper',mode:'name',acceptedCount:3,nextAllowedAt:1000000};
    store.save(legacy,player);
    store.saveSetting('gooseAchievement',true);
    store.db.exec("CREATE TRIGGER reject_migration AFTER UPDATE ON world BEGIN SELECT RAISE(ABORT,'isolated migration failure'); END;");
    assert.throws(()=>new Game(store,config,{now:()=>100000}),e=>e.error==='STORAGE_UNAVAILABLE');
    assert.deepEqual(store.load(),legacy);
    assert.deepEqual(store.players(),[player]);
    assert.equal(store.setting('gooseAchievement'),true);
    store.close();store=new Store(file);
    assert.deepEqual(store.load(),legacy);
    store.db.exec('DROP TRIGGER reject_migration');
    const recovered=new Game(store,config,{now:()=>100000});
    assert.equal(recovered.world.schemaVersion,2);
    assert.deepEqual(recovered.world.course,legacy.course);
    assert.deepEqual(recovered.world.battery,legacy.battery);
    assert.equal(recovered.world.goose.used,true);
    assert.equal(recovered.gooseAchievement,true);
    assert.equal(recovered.players.get(player.key).nextAllowedAt,player.nextAllowedAt);
  }finally{store?.close();rmSync(dir,{recursive:true,force:true})}
});
