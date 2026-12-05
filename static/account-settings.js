/* Settings tabs preserve existing forms and widget settings contracts. */
(() => {
  const tabs=[...document.querySelectorAll('[data-settings-tab]')],panels=[...document.querySelectorAll('[data-settings-panel]')];
  if(!tabs.length)return;
  tabs[0].parentElement.setAttribute('role','tablist');
  for(const tab of tabs){tab.id='settings-tab-'+tab.dataset.settingsTab;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','settings-'+tab.dataset.settingsTab);}
  for(const panel of panels){panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','settings-tab-'+panel.dataset.settingsPanel);}
  const select=(id,focus=false)=>{
    const section=document.getElementById(id)?.closest('[data-settings-panel]')?.dataset.settingsPanel||id;
    const active=tabs.find(tab=>tab.dataset.settingsTab===section)||tabs[0];
    for(const tab of tabs){const selected=tab===active;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;}
    for(const panel of panels){panel.hidden=panel.dataset.settingsPanel!==active.dataset.settingsTab;panel.dataset.saveFeedback=!panel.hidden&&panel.dataset.settingsPanel==='users'?'inline':'';}
    if(focus)active.focus();
  };
  for(const tab of tabs){
    tab.addEventListener('click',event=>{event.preventDefault();history.replaceState(null,'',tab.hash);select(tab.dataset.settingsTab);});
    tab.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();const i=tabs.indexOf(tab),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      tabs[next].click();tabs[next].focus();
    });
  }
  select(location.hash.slice(1));window.addEventListener('hashchange',()=>select(location.hash.slice(1)));
  const host=document.querySelector('[data-user-admin]');if(!host)return;
  const status=host.querySelector('[data-users-status]'),list=host.querySelector('[data-users-list]'),reload=host.querySelector('[data-users-reload]');
  const dialog=host.querySelector('dialog'),form=dialog.querySelector('form'),formStatus=form.querySelector('[data-user-form-status]');
  let busy=false;
  const message=(node,text,error=false)=>{node.textContent=text;node.classList.toggle('settings-error',error);};
  const api=async(path='',options={})=>{
    const response=await fetch('/api/admin/users'+path,{cache:'no-store',...options,headers:{'Content-Type':'application/json','X-CSRF-Token':host.dataset.csrf}});
    if(response.redirected)throw Error('Sign in again before managing users.');
    const data=await response.json();if(!response.ok)throw Error(data.error||'Could not manage users.');return data;
  };
  const lock=value=>{busy=value;host.querySelectorAll('button,input,select').forEach(control=>{if(value){control.dataset.wasDisabled=String(control.disabled);control.disabled=true;}else if(control.dataset.wasDisabled!==undefined){control.disabled=control.dataset.wasDisabled==='true';delete control.dataset.wasDisabled;}});};
  async function load(){
    try{
      const data=await api();list.replaceChildren();reload.hidden=true;
      for(const user of data.users){
        const row=document.createElement('form');row.className='settings-user-row';
        const identity=document.createElement('div'),name=document.createElement('h3'),detail=document.createElement('p');
        name.textContent=user.username+(user.id===data.current_user_id?' (you)':'');detail.textContent=(user.role_managed?'Role managed by deployment · ':'')+'Created '+new Date(user.created_at).toLocaleDateString();identity.append(name,detail);
        const label=document.createElement('label');label.textContent='Role';
        const role=document.createElement('select');role.setAttribute('aria-label','Role for '+user.username);
        role.add(new Option('Normal user','user'));role.add(new Option('Admin','admin'));role.value=user.role;role.disabled=user.id===data.current_user_id||user.role_managed;
        label.append(role);const save=document.createElement('button');save.type='submit';save.textContent='Save role';save.disabled=true;
        role.onchange=()=>save.disabled=role.value===user.role;
        row.append(identity,label,save);list.append(row);
        row.onsubmit=async event=>{
          event.preventDefault();if(busy)return;lock(true);message(status,'Saving role…');
          try{await api('/'+user.id+'/role',{method:'PUT',body:JSON.stringify({role:role.value,expected_role:user.role})});message(status,'Role updated for '+user.username+'.');await load();}
          catch(error){message(status,error.message,true);reload.hidden=false;}
          finally{lock(false);}
        };
      }
    }catch(error){message(status,error.message,true);reload.hidden=false;throw error;}
  }
  host.querySelector('[data-new-user]').onclick=()=>{form.reset();message(formStatus,'');dialog.showModal();form.elements.username.focus();};
  form.querySelector('[data-user-cancel]').onclick=()=>dialog.close();
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{form.reset();message(formStatus,'');host.querySelector('[data-new-user]').focus();});
  form.onsubmit=async event=>{
    event.preventDefault();if(busy||!form.reportValidity())return;
    const body={username:form.elements.username.value,password:form.elements.password.value,role:form.elements.role.value};
    lock(true);message(formStatus,'Creating user…');
    try{const data=await api('',{method:'POST',body:JSON.stringify(body)});form.elements.password.value='';message(status,'Created '+data.user.username+'.');dialog.close();await load();}
    catch(error){message(formStatus,error.message,true);}
    finally{body.password='';lock(false);}
  };
  reload.onclick=()=>{if(!busy){message(status,'Loading users…');load().then(()=>message(status,'User list updated.')).catch(()=>{});}};
  load().then(()=>message(status,'')).catch(()=>{});
})();
