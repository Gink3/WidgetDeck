export function checkpoint(state,message) {
  const text = message || ({pending:'Syncing changes…',saved:'Synced at '+new Date().toLocaleTimeString(),
    error:'Sync failed. Keep this tab open.'})[state];
  document.dispatchEvent(new CustomEvent('rogue-sync',{detail:{state,message:text}}));
}

// Read the active engine's revision at click time, including after a sync.
export function bindRecovery(revision) {
  const menu=document.querySelector('[data-saves]');
  const restore=menu.querySelector('[data-restore]');
  const notice=menu.querySelector('[data-recovery]');
  let generation=0;
  const ready=()=>!['pending','error'].includes(menu.dataset.rgSync);
  async function refresh() {
    const request=++generation;
    restore.hidden=true;
    notice.textContent='';
    if(!menu.open || !ready() || !revision())return;
    try {
      const response=await fetch(restore.dataset.url,{cache:'no-store',redirect:'error'});
      if(!response.ok)throw Error();
      const value=await response.json();
      if(request!==generation || !ready() || !value.revision)return;
      if(value.revision!==Number(revision())) {
        notice.textContent='The save changed. Reload to review it.';
        return;
      }
      notice.textContent='Previous checkpoint retained '+new Date(value.captured).toLocaleString();
      restore.hidden=false;
      restore.onclick=async()=>{
        if(!ready() || value.revision!==Number(revision()))return refresh();
        if(!confirm('Restore the previous account checkpoint and reload? Unsynced play will be lost. Your current account checkpoint will become the previous one.'))return;
        restore.disabled=true;
        try {
          const body=new FormData();
          body.set('revision',value.revision);
          body.set('csrf_token',restore.dataset.token);
          const result=await fetch(restore.dataset.url,{method:'POST',body,redirect:'error'});
          if(!result.ok)throw Error();
          document.dispatchEvent(new Event('rogue-restored'));
          location.reload();
        } catch {
          notice.textContent='Could not confirm the restore. Reload to check your account save.';
        }
      };
    } catch {
      if(request===generation)notice.textContent='Previous checkpoint unavailable.';
    }
  }
  menu.addEventListener('toggle',refresh);
  document.addEventListener('rogue-sync',()=>{if(menu.open)refresh();});
}
