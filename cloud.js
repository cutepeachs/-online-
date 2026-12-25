/* Optional Supabase Auth + per-record sync. The app remains usable without this module online. */
(() => {
  const SDK_URL='https://esm.sh/@supabase/supabase-js@2';
  const PHOTO_BUCKET='life-photos';
  let client=null, clientKey='', config=null, activeSync=null, syncAgain=false, timer=null;
  function status(message,kind='info',email=''){window.dispatchEvent(new CustomEvent('earth-cloud-status',{detail:{message,kind,email}}));}
  async function loadConfig(){config=await EarthStorage.getMeta('supabase-config')||null;return config;}
  async function getClient(){
    if(!config)await loadConfig();if(!config?.url||!config?.anonKey)throw new Error('先填写 Supabase 项目地址和 publishable / anon key。');
    const key=`${config.url}|${config.anonKey}`;if(client&&clientKey===key)return client;
    const mod=await import(SDK_URL);client=mod.createClient(config.url,config.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:{getItem:k=>EarthStorage.authGet(k),setItem:(k,v)=>EarthStorage.authSet(k,v),removeItem:k=>EarthStorage.authRemove(k)}}});clientKey=key;return client;
  }
  function isPrivilegedKey(key){if(/^sb_secret_/i.test(key))return true;const segment=key.split('.')[1];if(!segment)return false;try{const normalized=segment.replace(/-/g,'+').replace(/_/g,'/'),claims=JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length/4)*4,'=')));return claims.role==='service_role';}catch{return false;}}
  async function configure(next){const candidate={url:String(next.url||'').trim().replace(/\/$/,''),anonKey:String(next.anonKey||'').trim()};if(!/^https:\/\//.test(candidate.url))throw new Error('Supabase 项目地址需要以 https:// 开头。');if(!candidate.anonKey)throw new Error('请填写 Supabase publishable key / anon key。');if(isPrivilegedKey(candidate.anonKey))throw new Error('检测到 service_role / secret key。它可以绕过数据库权限，不能放在网页里；请换成 publishable key 或 anon key。');await EarthStorage.setMeta('supabase-config',candidate);config=candidate;client=null;clientKey='';return config;}
  async function signUp(email,password){const c=await getClient(),{data,error}=await c.auth.signUp({email,password});if(error)throw error;return{user:data.user,confirmationRequired:!data.session};}
  async function signIn(email,password){const c=await getClient(),{data,error}=await c.auth.signInWithPassword({email,password});if(error)throw error;return data.user;}
  async function signOut(){const c=await getClient(),{error}=await c.auth.signOut();if(error)throw error;status('已退出云端账号','info');}
  async function currentUser(){try{const c=await getClient(),{data,error}=await c.auth.getUser();if(error)throw error;return data.user||null;}catch{return null;}}
  async function assertBoundAccount(user){const owner=await EarthStorage.getMeta('cloud-owner');if(owner&&(owner.project!==config.url||owner.userId!==user.id))throw new Error('这台设备的本机档案已绑定另一个云端账号。请先导出 JSON，再用独立浏览器资料或清空此站点本机数据后登录新账号。');}
  async function fetchAll(table,columns){const c=await getClient(),out=[];for(let start=0;;start+=1000){const{data,error}=await c.from(table).select(columns).range(start,start+999);if(error)throw error;out.push(...(data||[]));if(!data||data.length<1000)break;}return out;}
  const stamp=x=>new Date(x||0).getTime()||0;
  function entryKey(collection,id){return`${collection}:${id}`;}
  function localCandidates(collection,rows,tombstones){const byId=new Map();for(const row of rows||[])byId.set(String(row.id),{id:String(row.id),collection,payload:row,updated_at:row.updatedAt||new Date(0).toISOString(),deleted_at:null,source:'local'});for(const t of tombstones||[])if(t.collection===collection){const old=byId.get(String(t.recordId));if(!old||stamp(t.updatedAt)>=stamp(old.updated_at))byId.set(String(t.recordId),{id:String(t.recordId),collection,payload:null,updated_at:t.updatedAt,deleted_at:t.deletedAt||t.updatedAt,source:'local'});}return byId;}
  function serverCandidates(collection,rows){return new Map((rows||[]).map(row=>[String(row.record_id),{id:String(row.record_id),collection,payload:row.payload,updated_at:row.updated_at,deleted_at:row.deleted_at,source:'remote',kind:row.kind}]));}
  function mergeRows(local,remote){const merged=new Map();for(const id of new Set([...local.keys(),...remote.keys()])){const l=local.get(id),r=remote.get(id);merged.set(id,!r?l:!l?r:stamp(l.updated_at)>stamp(r.updated_at)?l:r);}return[...merged.values()];}
  function mergeSnapshots(localRows,remoteRows){return mergeRows(new Map((localRows||[]).map(row=>[String(row.id),row])),new Map((remoteRows||[]).map(row=>[String(row.id),row])));}
  async function hydratePhoto(row,c,userId){if(!row?.photoPath||row.photo)return row;try{const{data,error}=await c.storage.from(PHOTO_BUCKET).download(row.photoPath);if(error)throw error;row.photo=await blobToDataUrl(data);return row;}catch(e){console.warn('Photo restore skipped',e);return row;}}
  function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
  function dataUrlToBlob(dataUrl){const[head,b64]=dataUrl.split(',');const mime=(head.match(/data:(.*?);base64/)||[])[1]||'image/jpeg',bin=atob(b64),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new Blob([bytes],{type:mime});}
  async function cloudPayload(row,c,userId){const payload={...row};delete payload.updatedAt;delete payload.deletedAt;if(payload.photo){const path=`${userId}/${encodeURIComponent(row.id)}.jpg`,blob=dataUrlToBlob(payload.photo),{error}=await c.storage.from(PHOTO_BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:true,cacheControl:'3600'});if(error)throw error;payload.photoPath=path;delete payload.photo;}return payload;}
  async function upsertCollection(c,userId,table,rows,collection){if(!rows.length)return;const data=[];for(const row of rows){const deleted=!!row.deleted_at,payload=deleted?{}:await cloudPayload(row.payload,c,userId);data.push({user_id:userId,record_id:row.id,...(collection==='entries'?{kind:row.payload?.type||row.kind||'other'}:{}),payload,updated_at:row.updated_at,deleted_at:row.deleted_at||null});}const{error}=await c.from(table).upsert(data,{onConflict:'user_id,record_id'});if(error)throw error;}
  async function sync(state){
    state=state||window.earthOnlineState?.();
    if(activeSync){syncAgain=true;return activeSync;}
    activeSync=(async()=>{
      const c=await getClient(),{data:userData,error:userError}=await c.auth.getUser();if(userError)throw userError;const user=userData.user;if(!user)throw new Error('请先登录 Supabase 账号。');
      const ownerKey='cloud-owner',ownerValue={project:config.url,userId:user.id};
      await assertBoundAccount(user);
      status('正在读取云端与本机记录…','busy',user.email||'');
      const [bundle,remoteProfile,remoteEntries,remoteGoals,remoteQuests]=await Promise.all([
        EarthStorage.syncBundle(),c.from('life_profiles').select('payload,updated_at').eq('user_id',user.id).maybeSingle(),fetchAll('life_records','record_id,kind,payload,updated_at,deleted_at'),fetchAll('life_goals','record_id,payload,updated_at,deleted_at'),fetchAll('life_quests','record_id,payload,updated_at')
      ]);
      if(remoteProfile.error)throw remoteProfile.error;
      const profileLocal=bundle.profile||{payload:{player:state.player,createdAt:state.createdAt,eventHistory:[]},updatedAt:new Date(0).toISOString()};
      const profileRow=remoteProfile.data;
      const useRemoteProfile=profileRow&&stamp(profileRow.updated_at)>=stamp(profileLocal.updatedAt);
      const profile=useRemoteProfile?{payload:profileRow.payload,updatedAt:profileRow.updated_at}:profileLocal;
      const profilePayload={...profile.payload};delete profilePayload.calendar;
      if(!profileRow||(!useRemoteProfile&&stamp(profileLocal.updatedAt)>stamp(profileRow.updated_at))){const{error}=await c.from('life_profiles').upsert({user_id:user.id,payload:profilePayload,updated_at:profile.updatedAt},{onConflict:'user_id'});if(error)throw error;}
      const localEntry=localCandidates('entries',bundle.entries,bundle.tombstones),remoteEntry=serverCandidates('entries',remoteEntries),entryRows=mergeRows(localEntry,remoteEntry);
      const localGoal=localCandidates('goals',bundle.goals,bundle.tombstones),remoteGoal=serverCandidates('goals',remoteGoals),goalRows=mergeRows(localGoal,remoteGoal);
      const localQuest=new Map(bundle.quests.map(row=>[row.id,{id:row.id,collection:'questStates',payload:row,updated_at:row.updatedAt||new Date(0).toISOString(),deleted_at:null,source:'local'}]));
      const remoteQuest=new Map(remoteQuests.map(row=>[String(row.record_id),{id:String(row.record_id),collection:'questStates',payload:row.payload,updated_at:row.updated_at,deleted_at:null,source:'remote'}]));
      const questRows=mergeRows(localQuest,remoteQuest);
      const unionTombs=new Map();for(const t of bundle.tombstones||[])unionTombs.set(t.id,t);
      for(const row of [...entryRows,...goalRows])if(row.deleted_at){const t={id:entryKey(row.collection,row.id),collection:row.collection,recordId:row.id,updatedAt:row.updated_at,deletedAt:row.deleted_at};unionTombs.set(t.id,t);}
      const localPushEntries=entryRows.filter(row=>row.source==='local'&&(!remoteEntry.has(row.id)||stamp(row.updated_at)>stamp(remoteEntry.get(row.id).updated_at)));
      const localPushGoals=goalRows.filter(row=>row.source==='local'&&(!remoteGoal.has(row.id)||stamp(row.updated_at)>stamp(remoteGoal.get(row.id).updated_at)));
      const localPushQuests=questRows.filter(row=>row.source==='local'&&(!remoteQuest.has(row.id)||stamp(row.updated_at)>stamp(remoteQuest.get(row.id).updated_at)));
      await Promise.all([upsertCollection(c,user.id,'life_records',localPushEntries,'entries'),upsertCollection(c,user.id,'life_goals',localPushGoals,'goals')]);
      if(localPushQuests.length){const{error}=await c.from('life_quests').upsert(localPushQuests.map(row=>({user_id:user.id,record_id:row.id,payload:row.payload,updated_at:row.updated_at})),{onConflict:'user_id,record_id'});if(error)throw error;}
      const liveEntries=[];for(const row of entryRows)if(!row.deleted_at){let payload=row.payload||{};if(row.source==='remote')payload=await hydratePhoto({...payload},c,user.id);liveEntries.push({...payload,id:row.id,updatedAt:row.updated_at});}
      const liveGoals=goalRows.filter(row=>!row.deleted_at).map(row=>({...row.payload,id:row.id,updatedAt:row.updated_at}));
      const questState={};for(const row of questRows)if(!row.deleted_at){const p=row.payload;questState[p.periodId]??={};questState[p.periodId][p.key]=!!p.value;}
      const nextState={...state,...profilePayload,player:profilePayload.player||state.player,calendar:state.calendar||{},entries:liveEntries,goals:liveGoals,quests:questState,profileUpdatedAt:profile.updatedAt};
      // Keep a rolling monthly cloud checkpoint; photo bytes live in the private Storage bucket.
      const period=EarthCalendar.keys(new Date()).month,backupPayload={profile:profilePayload,entries:liveEntries.map(e=>{const p={...e};if(p.photo){delete p.photo;p.photoPath=`${user.id}/${encodeURIComponent(e.id)}.jpg`;}return p;}),goals:liveGoals,quests:questState,questMetadata:questRows.filter(row=>!row.deleted_at).map(row=>({id:row.id,updated_at:row.updated_at})),tombstones:[...unionTombs.values()],createdAt:nextState.createdAt,schemaVersion:EarthStorage.version};
      const{error:backupError}=await c.from('life_backups').upsert({user_id:user.id,period,payload:backupPayload,created_at:new Date().toISOString()},{onConflict:'user_id,period'});if(backupError)throw backupError;
      const allTombs=[...unionTombs.values()];await EarthStorage.applyCloudState(nextState,allTombs,questRows);
      await EarthStorage.setMeta(ownerKey,ownerValue);
      window.dispatchEvent(new CustomEvent('earth-cloud-merged',{detail:{state:nextState}}));
      status('已同步，月度云备份已更新','success',user.email||'');return{state:nextState,tombstones:allTombs,user};
    })().catch(error=>{status(error.message||'同步失败，离线记录仍保存在本机','error');throw error;}).finally(()=>{activeSync=null;if(syncAgain){syncAgain=false;sync(state).catch(()=>{});}});
    return activeSync;
  }
  function schedule(state){clearTimeout(timer);timer=setTimeout(()=>sync(state).catch(()=>{}),1800);}
  async function listBackups(){const c=await getClient(),{data:userData,error:userError}=await c.auth.getUser();if(userError)throw userError;if(!userData.user)throw new Error('请先登录 Supabase 账号。');await assertBoundAccount(userData.user);const{data,error}=await c.from('life_backups').select('period,created_at').order('period',{ascending:false});if(error)throw error;return data||[];}
  async function restoreLatest(){const c=await getClient(),{data:userData,error:userError}=await c.auth.getUser();if(userError)throw userError;if(!userData.user)throw new Error('请先登录 Supabase 账号。');await assertBoundAccount(userData.user);const{data,error}=await c.from('life_backups').select('payload,period').eq('user_id',userData.user.id).order('period',{ascending:false}).limit(1).maybeSingle();if(error)throw error;if(!data)throw new Error('云端还没有可恢复的月度备份。');const p=data.payload,entries=[];for(const row of p.entries||[])entries.push(await hydratePhoto({...row},c,userData.user.id));return{...p.profile,entries,goals:p.goals||[],quests:p.quests||{},questMetadata:p.questMetadata||[],tombstones:p.tombstones||[],createdAt:p.createdAt||p.profile?.createdAt};}
  async function ping(){const c=await getClient(),{data,error}=await c.auth.getUser();if(error)throw error;return data.user||null;}
  window.addEventListener('online',()=>{if(config)sync(window.earthOnlineState?.()).catch(()=>{});});
  window.EarthCloud={loadConfig,configure,signUp,signIn,signOut,currentUser,sync,schedule,listBackups,restoreLatest,ping,mergeSnapshots};
})();
