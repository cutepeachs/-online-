/* Versioned local database for Earth Online. Existing localStorage is retained after migration. */
window.EarthStorage = (() => {
  const testRun = new URLSearchParams(location.search).get('earth-test');
  const DB_NAME = testRun ? `earth-online-db-test-${testRun}` : 'earth-online-db';
  const DB_VERSION = 4;
  let dbPromise;
  let lastState = null;
  let lastQuestUpdatedAt = new Map();
  let queue = Promise.resolve();
  const clone = value => JSON.parse(JSON.stringify(value));
  const request = req => new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  const done = tx => new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||new Error('IndexedDB transaction failed'));});

  function open(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise((resolve,reject)=>{
      const req=indexedDB.open(DB_NAME,DB_VERSION);
      req.onupgradeneeded=event=>{
        const db=req.result, tx=req.transaction, old=event.oldVersion;
        const ensure=(name,opts)=>db.objectStoreNames.contains(name)?tx.objectStore(name):db.createObjectStore(name,opts);
        const meta=ensure('meta',{keyPath:'key'});
        const entries=ensure('entries',{keyPath:'id'});
        const goals=ensure('goals',{keyPath:'id'});
        const quests=ensure('questStates',{keyPath:'id'});
        if(old<2){ensure('tombstones',{keyPath:'id'});ensure('backups',{keyPath:'id'});}
        if(old<3){
          if(!entries.indexNames.contains('byDate'))entries.createIndex('byDate','date',{unique:false});
          if(!entries.indexNames.contains('byType'))entries.createIndex('byType','type',{unique:false});
          if(!goals.indexNames.contains('byUpdatedAt'))goals.createIndex('byUpdatedAt','updatedAt',{unique:false});
          if(!quests.indexNames.contains('byPeriod'))quests.createIndex('byPeriod','periodId',{unique:false});
        }
        if(old<4){
          if(!entries.indexNames.contains('byUpdatedAt'))entries.createIndex('byUpdatedAt','updatedAt',{unique:false});
          if(!tx.objectStore('tombstones').indexNames.contains('byUpdatedAt'))tx.objectStore('tombstones').createIndex('byUpdatedAt','updatedAt',{unique:false});
          if(!tx.objectStore('backups').indexNames.contains('byCreatedAt'))tx.objectStore('backups').createIndex('byCreatedAt','createdAt',{unique:false});
          meta.put({key:'schemaVersion',value:DB_VERSION});
        }
      };
      req.onsuccess=()=>{dbPromise=req.result;dbPromise.onversionchange=()=>{dbPromise.close();dbPromise=null;};resolve(dbPromise);};
      req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(new Error('Database upgrade is blocked by another open tab. Close other Earth Online tabs and retry.'));
    });
    return dbPromise;
  }

  function stable(value){const v=clone(value);if(v&&typeof v==='object')delete v.updatedAt;return JSON.stringify(v);}
  function nextStamp(previous,now){return new Date(Math.max(Date.parse(now)||0,(Date.parse(previous)||0)+1)).toISOString();}
  function questRows(quests){const rows=[];for(const [periodId,items] of Object.entries(quests||{}))for(const [key,value] of Object.entries(items||{}))rows.push({id:`${periodId}::${key}`,periodId,key,value:!!value});return rows;}
  function noPhotoState(state){const out=clone(state);out.entries=(out.entries||[]).map(e=>{delete e.photo;return e;});return out;}

  async function writeState(state,extraTombstones=[]){
    const priorTombstones=await getTombstones();
    const db=await open(), snapshot=clone(state), now=new Date().toISOString();
    const tx=db.transaction(['meta','entries','goals','questStates','tombstones','backups'],'readwrite');
    const meta=tx.objectStore('meta'), entryStore=tx.objectStore('entries'), goalStore=tx.objectStore('goals'), questStore=tx.objectStore('questStates'), tombStore=tx.objectStore('tombstones'), backupStore=tx.objectStore('backups');
    const createdTombstones=[];
    const oldProfile=lastState?{player:lastState.player,createdAt:lastState.createdAt,eventHistory:lastState.eventHistory}:null;
    const newProfile={player:snapshot.player,createdAt:snapshot.createdAt,eventHistory:snapshot.eventHistory||[]};
    let profileUpdatedAt=lastState?.profileUpdatedAt||now;
    if(!oldProfile||stable(oldProfile)!==stable(newProfile))profileUpdatedAt=nextStamp(lastState?.profileUpdatedAt,now);
    snapshot.profileUpdatedAt=profileUpdatedAt;
    meta.put({key:'profile',value:newProfile,updatedAt:profileUpdatedAt});
    meta.put({key:'calendar',value:snapshot.calendar||{}});
    meta.put({key:'schemaVersion',value:DB_VERSION});

    const syncCollection=(collection,oldRows,newRows,store)=>{
      const oldMap=new Map((oldRows||[]).map(row=>[row.id,row]));
      const newMap=new Map((newRows||[]).map(row=>[row.id,row]));
      for(const [id,row] of newMap){
        const previous=oldMap.get(id), next=clone(row);
        if(previous&&stable(previous)===stable(next))next.updatedAt=previous.updatedAt;
        else next.updatedAt=nextStamp(previous?.updatedAt,now);
        store.put(next);newMap.set(id,next);
      }
      for(const [id] of oldMap)if(!newMap.has(id)){
        const marker={id:`${collection}:${id}`,collection,recordId:id,updatedAt:now,deletedAt:now};
        tombStore.put(marker);store.delete(id);createdTombstones.push(marker);
      }
      snapshot[collection==='entries'?'entries':'goals']=[...newMap.values()];
    };
    syncCollection('entries',lastState?.entries,snapshot.entries||[],entryStore);
    syncCollection('goals',lastState?.goals,snapshot.goals||[],goalStore);

    const oldQuestMap=new Map(questRows(lastState?.quests).map(row=>[row.id,{...row,updatedAt:lastQuestUpdatedAt.get(row.id)}]));
    const newQuestRows=questRows(snapshot.quests);
    const nextQuestMap=new Map();
    for(const row of newQuestRows){const previous=oldQuestMap.get(row.id),next={...row,updatedAt:previous&&stable(previous)===stable(row)?previous.updatedAt:nextStamp(previous?.updatedAt,now)};questStore.put(next);nextQuestMap.set(row.id,next);}
    for(const [id]of oldQuestMap)if(!nextQuestMap.has(id)){const marker={id:`questStates:${id}`,collection:'questStates',recordId:id,updatedAt:now,deletedAt:now};tombStore.put(marker);createdTombstones.push(marker);questStore.delete(id);}
    for(const tomb of extraTombstones||[])tombStore.put(tomb);

    const localNow=new Date(),month=`${localNow.getFullYear()}-${String(localNow.getMonth()+1).padStart(2,'0')}`;
    const checkpointId=`local:${month}`;
    const tombstoneMap=new Map([...priorTombstones,...createdTombstones,...extraTombstones].map(t=>[t.id,t]));
    const checkpoint={id:checkpointId,kind:'local-monthly-checkpoint',month,createdAt:now,updatedAt:now,questMetadata:[...nextQuestMap].map(([id,row])=>({id,updated_at:row.updatedAt})),state:noPhotoState({...snapshot,tombstones:[...tombstoneMap.values()]})};
    const checkpointRequest=backupStore.get(checkpointId);
    checkpointRequest.onsuccess=()=>{const old=checkpointRequest.result;if(old)checkpoint.createdAt=old.createdAt;const put=backupStore.put(checkpoint);put.onsuccess=()=>{const allBackups=backupStore.getAll();allBackups.onsuccess=()=>{const local=allBackups.result.filter(x=>x.kind==='local-monthly-checkpoint').sort((a,b)=>(b.month||'').localeCompare(a.month||''));for(const stale of local.slice(24))backupStore.delete(stale.id);};};};
    await done(tx);
    snapshot.tombstones=await getTombstones();
    lastState=snapshot;
    lastQuestUpdatedAt=new Map([...nextQuestMap].map(([id,row])=>[id,row.updatedAt]));
    return snapshot;
  }

  async function getTombstones(){const db=await open(),tx=db.transaction('tombstones','readonly');return request(tx.objectStore('tombstones').getAll());}
  async function load(legacyKey,fallback,legacyFallbackKeys=['earth-online-v1']){
    const db=await open(),tx=db.transaction(['meta','entries','goals','questStates'],'readonly');
    const [profileRow,calendarRow,entryRows,goalRows,questRowsAll]=await Promise.all([
      request(tx.objectStore('meta').get('profile')),request(tx.objectStore('meta').get('calendar')),request(tx.objectStore('entries').getAll()),request(tx.objectStore('goals').getAll()),request(tx.objectStore('questStates').getAll())
    ]);
    if(profileRow){
      const quests={};for(const row of questRowsAll){if(row.deletedAt)continue;quests[row.periodId]??={};quests[row.periodId][row.key]=!!row.value;}
      const tombstones=await getTombstones();
      lastState={...clone(profileRow.value),calendar:clone(calendarRow?.value||profileRow.value.calendar||{}),entries:entryRows.filter(x=>!x.deletedAt),goals:goalRows.filter(x=>!x.deletedAt),quests,tombstones,profileUpdatedAt:profileRow.updatedAt};
      lastQuestUpdatedAt=new Map(questRowsAll.filter(x=>!x.deletedAt).map(x=>[x.id,x.updatedAt]));
      return clone(lastState);
    }
    let old=null;
    for(const key of [legacyKey,...legacyFallbackKeys]){try{old=JSON.parse(localStorage.getItem(key)||'null');if(old)break;}catch{}}
    let initial;
    if(old&&Array.isArray(old.entries))initial={...clone(fallback),...old,player:{...fallback.player,...old.player},entries:old.entries||[],goals:old.goals||[],quests:old.quests||{},eventHistory:old.eventHistory||[],createdAt:old.createdAt||fallback.createdAt};
    else if(old&&('income'in old||'savings'in old)){
      const historicXP=Math.max(0,Number(old.xp)||0),oldLevel=Math.floor(historicXP/100)+1,xpInLevel=(historicXP%100)*20;
      initial={...clone(fallback),player:{...fallback.player,name:old.name||fallback.player.name,income:Number(old.income)||fallback.player.income,baseSavings:Number(old.savings)||0,expenseMin:Number(old.expenseMin)||fallback.player.expenseMin,expenseMax:Number(old.expenseMax)||fallback.player.expenseMax,monthlySave:Math.max(0,(Number(old.income)||0)-((Number(old.expenseMin)||0)+(Number(old.expenseMax)||0))/2),level:oldLevel,xp:xpInLevel,totalXP:(oldLevel-1)*2000+xpInLevel},entries:[],goals:[],quests:{},createdAt:fallback.createdAt};
    }else initial=clone(fallback);
    lastState=null;
    await save(initial);
    return clone(lastState);
  }
  function save(state){const snapshot=clone(state);queue=queue.catch(()=>{}).then(()=>writeState(snapshot));return queue;}
  async function syncBundle(){await queue;const db=await open(),tx=db.transaction(['meta','entries','goals','questStates','tombstones'],'readonly');const [profile,entries,goals,quests,tombstones]=await Promise.all([request(tx.objectStore('meta').get('profile')),request(tx.objectStore('entries').getAll()),request(tx.objectStore('goals').getAll()),request(tx.objectStore('questStates').getAll()),request(tx.objectStore('tombstones').getAll())]);return{profile:profile?{payload:profile.value,updatedAt:profile.updatedAt}:null,entries:entries.filter(x=>!x.deletedAt),goals:goals.filter(x=>!x.deletedAt),quests:quests.filter(x=>!x.deletedAt),tombstones};}
  async function applyCloudState(state,tombstones,questMetadata=[]){
    queue=queue.catch(()=>{}).then(async()=>{
      const db=await open(),snapshot=clone(state),now=new Date().toISOString(),tx=db.transaction(['meta','entries','goals','questStates','tombstones','backups'],'readwrite');
      const entries=tx.objectStore('entries'),goals=tx.objectStore('goals'),quests=tx.objectStore('questStates'),tombs=tx.objectStore('tombstones'),meta=tx.objectStore('meta');
      entries.clear();goals.clear();quests.clear();tombs.clear();
      for(const e of snapshot.entries||[])entries.put({...e,updatedAt:e.updatedAt||now});
      for(const g of snapshot.goals||[])goals.put({...g,updatedAt:g.updatedAt||now});
      const questTimes=new Map((questMetadata||[]).filter(x=>!x.deleted_at).map(x=>[x.id,x.updated_at||x.updatedAt]));
      const savedQuestRows=questRows(snapshot.quests).map(q=>({...q,updatedAt:questTimes.get(q.id)||now}));
      for(const q of savedQuestRows)quests.put(q);
      for(const t of tombstones||[])tombs.put(t);
      const profile={player:snapshot.player,createdAt:snapshot.createdAt,eventHistory:snapshot.eventHistory||[]};
      meta.put({key:'profile',value:profile,updatedAt:snapshot.profileUpdatedAt||now});
      meta.put({key:'calendar',value:snapshot.calendar||{}});
      meta.put({key:'schemaVersion',value:DB_VERSION});
      await done(tx);snapshot.tombstones=clone(tombstones||[]);lastState=snapshot;lastQuestUpdatedAt=new Map(savedQuestRows.map(q=>[q.id,q.updatedAt]));return clone(snapshot);
    });return queue;
  }
  async function exportBundle(state){await queue;const data=await syncBundle();return{application:'EARTH ONLINE',schemaVersion:DB_VERSION,exportedAt:new Date().toISOString(),state:clone(state),tombstones:data.tombstones,questMetadata:data.quests};}
  async function listBackups(){await queue;const db=await open(),tx=db.transaction('backups','readonly');return request(tx.objectStore('backups').getAll()).then(rows=>rows.filter(x=>x.kind==='local-monthly-checkpoint').sort((a,b)=>(b.month||'').localeCompare(a.month||'')));}
  async function restoreCheckpoint(id){const backups=await listBackups(),item=backups.find(x=>x.id===id);if(!item)throw new Error('Backup not found');return clone(item.state);}
  async function getMeta(key){const db=await open(),tx=db.transaction('meta','readonly'),row=await request(tx.objectStore('meta').get(key));return row?.value;}
  async function setMeta(key,value){const db=await open(),tx=db.transaction('meta','readwrite');tx.objectStore('meta').put({key,value});await done(tx);}
  async function authGet(key){return getMeta(`auth:${key}`);}
  async function authSet(key,value){return setMeta(`auth:${key}`,value);}
  async function authRemove(key){const db=await open(),tx=db.transaction('meta','readwrite');tx.objectStore('meta').delete(`auth:${key}`);await done(tx);}
  return{open,load,save,syncBundle,applyCloudState,exportBundle,listBackups,restoreCheckpoint,getMeta,setMeta,authGet,authSet,authRemove,version:DB_VERSION};
})();
